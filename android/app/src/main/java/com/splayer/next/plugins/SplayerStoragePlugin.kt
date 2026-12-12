package com.splayer.next.plugins

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentResolver
import android.content.Intent
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.io.File

/** 旧系统公共目录权限的别名，与 @CapacitorPlugin 里的 alias 一致 */
private const val STORAGE_PERMISSION_ALIAS = "legacyStorage"

/**
 * 存储目录插件
 *
 * 同时支持两类存储根：用户通过系统文件选择器授权的 SAF 目录树（content:// 且带树标识），
 * 以及共享存储里的公共目录（mediastore: 伪根，如 mediastore:Music）。所有方法都以
 * 相对路径定位条目，路径分隔统一用 /
 */
@CapacitorPlugin(
    name = "SplayerStorage",
    permissions = [
        Permission(
            alias = "legacyStorage",
            strings = [Manifest.permission.WRITE_EXTERNAL_STORAGE],
        ),
    ],
)
class SplayerStoragePlugin : Plugin() {

    /** 目录树选择请求里申请的可读写授权 */
    private val directoryFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION

    /** 内容解析器 */
    private val resolver: ContentResolver get() = context.contentResolver

    /** FileProvider 的 authority，与 AndroidManifest 里的 provider 保持一致 */
    private val fileProviderAuthority: String get() = "${context.packageName}.fileprovider"

    /** 应用数据根目录，与 SplayerStorePlugin 的收敛根一致 */
    private val dataRoot: File by lazy { context.getExternalFilesDir(null) ?: context.filesDir }

    /** 缓存根目录，与 SplayerStorePlugin 的收敛根一致 */
    private val cacheRoot: File by lazy { context.cacheDir }

    /**
     * 拉起系统目录选择器，结果持久化为可读写授权
     * @param call - 当前调用
     */
    @PluginMethod
    fun pickDirectory(call: PluginCall) {
        // 不带 PERSISTABLE 与 PREFIX 时，DocumentsUI 不会返回可持久化的目录树授权
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(
                directoryFlags or
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or
                    Intent.FLAG_GRANT_PREFIX_URI_PERMISSION,
            )
        }
        startActivityForResult(call, intent, "directoryPicked")
    }

    /**
     * 目录选择结果
     * @param call - 当前调用
     * @param result - 系统返回的活动结果
     */
    @ActivityCallback
    private fun directoryPicked(call: PluginCall, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            call.resolve(JSObject().put("canceled", true))
            return
        }
        val uri = result.data?.data
        if (uri == null) {
            call.reject("未能读取所选目录")
            return
        }
        bridge.execute {
            try {
                resolver.takePersistableUriPermission(uri, directoryFlags)
                val info = StorageTree(resolver, uri).describe()
                call.resolve(
                    JSObject()
                        .put("canceled", false)
                        .put("uri", uri.toString())
                        .put("name", info.name)
                        .put("path", info.path),
                )
            } catch (error: Exception) {
                call.reject("目录授权失败：${error.message ?: "未知原因"}", error)
            }
        }
    }

    /**
     * 申请旧系统访问共享存储所需的权限
     *
     * API 29 起写公共目录走 MediaStore 不需要权限，这里只处理更早的系统，
     * 调用方在写 public 目录前先调用一次即可
     * @param call - 当前调用
     */
    @PluginMethod
    fun ensureStorageAccess(call: PluginCall) {
        if (StorageMediaRoot.accessible(context)) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias(STORAGE_PERMISSION_ALIAS, call, "storageAccessResult")
    }

    /**
     * 权限申请结果
     * @param call - 当前调用
     */
    @PermissionCallback
    private fun storageAccessResult(call: PluginCall) {
        call.resolve(JSObject().put("granted", StorageMediaRoot.accessible(context)))
    }

    /**
     * 读取存储根信息
     * @param call - 当前调用
     */
    @PluginMethod
    fun describe(call: PluginCall) {
        val root = requireRoot(call) ?: return
        val uri = call.getString("uri") ?: ""
        storageCall(call, "读取目录信息失败") {
            val info = root.describe()
            JSObject()
                .put("uri", uri)
                .put("name", info.name)
                .put("path", info.path)
                .put("writable", info.writable)
                .put("exists", info.exists)
        }
    }

    /**
     * 列出目录的一层子项
     * @param call - 当前调用
     */
    @PluginMethod
    fun list(call: PluginCall) {
        val root = requireRoot(call) ?: return
        val relative = relativeOf(call)
        storageCall(call, "读取目录失败") {
            val entries = JSArray()
            for (entry in root.list(relative)) entries.put(entry.toJson())
            JSObject().put("entries", entries)
        }
    }

    /**
     * 判断条目是否存在
     * @param call - 当前调用
     */
    @PluginMethod
    fun exists(call: PluginCall) {
        val root = requireRoot(call) ?: return
        val relative = relativeOf(call)
        storageCall(call, "读取条目失败") {
            val node = root.resolve(relative)
            JSObject().put("exists", node != null).put("isDirectory", node?.isDirectory == true)
        }
    }

    /**
     * 解析相对路径指向的条目
     *
     * 条目不存在时返回空对象，渲染层凭 uri 字段判断是否存在
     * @param call - 当前调用
     */
    @PluginMethod
    fun resolve(call: PluginCall) {
        val root = requireRoot(call) ?: return
        val relative = relativeOf(call)
        storageCall(call, "读取条目失败") { root.resolve(relative)?.toJson() ?: JSObject() }
    }

    /**
     * 创建目录，已存在时按已有目录返回
     * @param call - 当前调用
     */
    @PluginMethod
    fun mkdir(call: PluginCall) {
        val root = requireRoot(call) ?: return
        val relative = relativeOf(call)
        if (relative.isEmpty()) {
            call.reject("缺少参数：relativePath")
            return
        }
        storageCall(call, "创建目录失败") {
            val (entry, created) = root.mkdir(relative)
            JSObject().put("uri", entry.uri).put("created", created)
        }
    }

    /**
     * 写入文本文件，同名项先删后建
     * @param call - 当前调用
     */
    @PluginMethod
    fun writeText(call: PluginCall) {
        val root = requireRoot(call) ?: return
        val relative = relativeOf(call)
        if (relative.isEmpty()) {
            call.reject("缺少参数：relativePath")
            return
        }
        val text = call.getString("text") ?: ""
        val mime = call.getString("mime") ?: "text/plain"
        storageCall(call, "写入文件失败") {
            val entry = root.writeText(relative, text, mime)
            JSObject().put("uri", entry.uri).put("size", entry.size)
        }
    }

    /**
     * 读取文本文件
     * @param call - 当前调用
     */
    @PluginMethod
    fun readText(call: PluginCall) {
        val root = requireRoot(call) ?: return
        val relative = relativeOf(call)
        if (relative.isEmpty()) {
            call.reject("缺少参数：relativePath")
            return
        }
        storageCall(call, "读取文件失败") { JSObject().put("text", root.readText(relative)) }
    }

    /**
     * 把应用目录内的文件复制到存储根
     * @param call - 当前调用
     */
    @PluginMethod
    fun copyFromPath(call: PluginCall) {
        val root = requireRoot(call) ?: return
        val relative = relativeOf(call)
        if (relative.isEmpty()) {
            call.reject("缺少参数：relativePath")
            return
        }
        val source = localFileParam(call, "sourcePath") ?: return
        val mime = call.getString("mime") ?: "application/octet-stream"
        storageCall(call, "复制到目录失败") {
            val entry = root.copyIn(relative, source, mime)
            JSObject().put("uri", entry.uri).put("size", entry.size)
        }
    }

    /**
     * 把存储根内的文件复制到应用目录
     * @param call - 当前调用
     */
    @PluginMethod
    fun copyToPath(call: PluginCall) {
        val root = requireRoot(call) ?: return
        val relative = relativeOf(call)
        if (relative.isEmpty()) {
            call.reject("缺少参数：relativePath")
            return
        }
        val dest = localFileParam(call, "destPath") ?: return
        storageCall(call, "从目录复制失败") {
            val size = root.copyOut(relative, dest)
            JSObject().put("path", dest.absolutePath).put("size", size)
        }
    }

    /**
     * 删除条目，目录递归删除
     * @param call - 当前调用
     */
    @PluginMethod
    fun remove(call: PluginCall) {
        val root = requireRoot(call) ?: return
        val relative = relativeOf(call)
        if (relative.isEmpty()) {
            call.reject("缺少参数：relativePath")
            return
        }
        storageCall(call, "删除条目失败") { JSObject().put("removed", root.remove(relative)) }
    }

    /**
     * 统计目录占用
     * @param call - 当前调用
     */
    @PluginMethod
    fun statDir(call: PluginCall) {
        val root = requireRoot(call) ?: return
        val relative = relativeOf(call)
        storageCall(call, "统计目录失败") {
            val (bytes, files) = root.stat(relative)
            JSObject().put("bytes", bytes).put("files", files)
        }
    }

    /**
     * 清空目录下的子项，保留目录本身
     * @param call - 当前调用
     */
    @PluginMethod
    fun clearDir(call: PluginCall) {
        val root = requireRoot(call) ?: return
        val relative = relativeOf(call)
        storageCall(call, "清空目录失败") { JSObject().put("removed", root.clear(relative)) }
    }

    /**
     * 读取音频标签与参数
     *
     * 解码器或容器不支持时保持空串与 0，不向渲染层抛错，调用方仍能凭文件名与大小展示
     * @param call - 当前调用
     */
    @PluginMethod
    fun probeAudio(call: PluginCall) {
        val uriText = call.getString("uri")
        if (uriText.isNullOrBlank()) {
            call.reject("缺少参数：uri")
            return
        }
        val uri = Uri.parse(uriText)
        storageCall(call, "读取音频信息失败") { audioDetails(uri) }
    }

    /**
     * 用系统应用打开目录或文件
     *
     * 纯展示性操作，参数不可用或系统无对应应用时返回 opened=false，不向渲染层抛错
     * @param call - 当前调用
     */
    @PluginMethod
    fun openPath(call: PluginCall) {
        val uriText = call.getString("uri")
        val pathText = call.getString("path")
        bridge.execute {
            val opened = if (!uriText.isNullOrBlank()) {
                val uri = Uri.parse(uriText)
                uri.scheme == "content" && launchView(uri, mimeOf(uri))
            } else {
                openLocalFile(pathText)
            }
            call.resolve(JSObject().put("opened", opened))
        }
    }

    /**
     * 解析存储根参数
     *
     * 只接受 mediastore: 伪根与 content:// 目录树，其他形态直接拒绝，
     * 避免渲染层拿着半可用的路径继续往下走
     * @param call - 当前调用
     * @returns 存储根，参数缺失或形态不支持时为 null
     */
    private fun requireRoot(call: PluginCall): StorageRoot? {
        val raw = call.getString("uri")
        if (raw.isNullOrBlank()) {
            call.reject("缺少参数：uri")
            return null
        }
        val base = StorageMediaRoot.baseOf(raw)
        if (base != null) {
            if (!StorageMediaRoot.accessible(context)) {
                call.reject("没有访问公共目录的权限", "PERMISSION_DENIED")
                return null
            }
            return StorageMediaRoot(context, base)
        }
        val uri = Uri.parse(raw)
        if (uri.scheme != "content" || !DocumentsContract.isTreeUri(uri)) {
            call.reject("目录地址无效：$raw")
            return null
        }
        return StorageTree(resolver, uri)
    }

    /**
     * 在后台线程执行存储操作并回传结果
     * @param call - 当前调用
     * @param failure - 失败时给渲染层的中文提示前缀
     * @param block - 构造返回载荷
     */
    private inline fun storageCall(
        call: PluginCall,
        failure: String,
        crossinline block: () -> JSObject,
    ) {
        bridge.execute {
            try {
                call.resolve(block())
            } catch (error: Exception) {
                call.reject("$failure：${error.message ?: "未知原因"}", error)
            }
        }
    }

    /**
     * 读取并规范化相对路径参数
     * @param call - 当前调用
     * @returns 不含首尾斜杠的相对路径
     */
    private fun relativeOf(call: PluginCall): String = normalizeRelative(call.getString("relativePath"))

    /**
     * 校验本地路径参数
     * @param call - 当前调用
     * @param name - 参数名
     * @returns 应用目录内的文件，参数缺失或越界时为 null
     */
    private fun localFileParam(call: PluginCall, name: String): File? {
        val file = localFile(call.getString(name))
        if (file == null) call.reject("路径无效：$name 必须是应用数据目录或缓存目录内的绝对路径")
        return file
    }

    /**
     * 把路径收敛到应用目录内
     * @param raw - 调用方传入的绝对路径
     * @returns 应用目录内的文件，越界或不是绝对路径时为 null
     */
    private fun localFile(raw: String?): File? {
        if (raw.isNullOrBlank() || !File(raw).isAbsolute) return null
        val target = File(raw).canonicalFile
        return if (isInside(target, dataRoot) || isInside(target, cacheRoot)) target else null
    }

    /**
     * 判断文件是否位于根目录内
     * @param file - 待判断的文件
     * @param root - 收敛根目录
     * @returns 位于根内时为 true
     */
    private fun isInside(file: File, root: File): Boolean {
        val targetPath = file.canonicalPath
        val rootPath = root.canonicalPath
        return targetPath == rootPath || targetPath.startsWith(rootPath + File.separator)
    }

    /**
     * 用系统应用打开应用目录内的文件
     * @param pathText - 应用目录内的绝对路径
     * @returns 成功拉起系统应用时为 true
     */
    private fun openLocalFile(pathText: String?): Boolean {
        val file = localFile(pathText) ?: return false
        if (!file.exists()) return false
        val uri = FileProvider.getUriForFile(context, fileProviderAuthority, file)
        return launchView(uri, mimeOf(uri))
    }

    /**
     * 用 ACTION_VIEW 拉起系统应用
     * @param uri - 目标地址
     * @param mime - 目标类型
     * @returns 成功拉起系统应用时为 true
     */
    private fun launchView(uri: Uri, mime: String): Boolean {
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, mime)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(intent)
            true
        } catch (error: ActivityNotFoundException) {
            false
        }
    }

    /**
     * 读取地址的类型，目录按文档目录类型返回
     * @param uri - 目标地址
     * @returns MIME，provider 未声明时为任意类型
     */
    private fun mimeOf(uri: Uri): String = resolver.getType(uri) ?: "*/*"

    /**
     * 读取音频标签与音频参数
     * @param uri - 音频地址
     * @returns 标签、时长与音频参数，读不到的字段为空串或 0
     */
    private fun audioDetails(uri: Uri): JSObject {
        var details = AudioDetails()
        val retriever = MediaMetadataRetriever()
        try {
            retriever.setDataSource(context, uri)
            details = AudioDetails(
                title = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE) ?: "",
                artist = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST) ?: "",
                album = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM) ?: "",
                duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
                    ?.toLongOrNull() ?: 0L,
                sampleRate = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_SAMPLERATE)
                        ?.toIntOrNull() ?: 0
                } else {
                    0
                },
                bitrate = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)
                    ?.toIntOrNull() ?: 0,
            )
        } catch (error: Exception) {
            // 容器损坏或缺少解码器时保留未知字段，探测本身仍算成功
        } finally {
            retriever.release()
        }
        val document = documentDetails(uri)
        return JSObject()
            .put("uri", uri.toString())
            .put("title", details.title)
            .put("artist", details.artist)
            .put("album", details.album)
            .put("duration", details.duration)
            .put("size", document.size)
            .put("modifiedAt", document.modifiedAt)
            .put("displayName", document.displayName)
            .put("sampleRate", details.sampleRate)
            .put("channels", readChannels(uri))
            .put("bitrate", details.bitrate)
            .put("mime", mimeOf(uri))
    }

    /**
     * 读取文档的基本属性
     * @param uri - 文档地址
     * @returns 显示名、字节大小与修改时间毫秒
     */
    private fun documentDetails(uri: Uri): DocumentDetails {
        var details = DocumentDetails(uri.lastPathSegment ?: "", 0L, 0L)
        val projection = arrayOf(
            OpenableColumns.DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED,
        )
        resolver.query(uri, projection, null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                details = DocumentDetails(
                    displayName = cursor.getString(0) ?: details.displayName,
                    size = if (cursor.isNull(1)) 0L else cursor.getLong(1),
                    modifiedAt = if (cursor.isNull(2)) 0L else cursor.getLong(2),
                )
            }
        }
        return details
    }

    /**
     * 读取声道数
     *
     * MediaMetadataRetriever 没有声道键，只能从 MediaExtractor 的轨道格式里取
     * @param uri - 音频地址
     * @returns 声道数，读不到时为 0
     */
    private fun readChannels(uri: Uri): Int {
        val extractor = MediaExtractor()
        return try {
            extractor.setDataSource(context, uri, null)
            if (extractor.trackCount == 0) {
                0
            } else {
                val format = extractor.getTrackFormat(0)
                if (format.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                    format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                } else {
                    0
                }
            }
        } catch (error: Exception) {
            0
        } finally {
            extractor.release()
        }
    }

    /**
     * 转成渲染层契约结构
     * @returns 条目 JSON
     */
    private fun StorageNode.toJson(): JSObject = JSObject()
        .put("uri", uri)
        .put("name", name)
        .put("relativePath", relativePath)
        .put("isDirectory", isDirectory)
        .put("size", size)
        .put("modifiedAt", modifiedAt)
}

/** 音频标签与音频参数的中间载体 */
private data class AudioDetails(
    val title: String = "",
    val artist: String = "",
    val album: String = "",
    val duration: Long = 0L,
    val sampleRate: Int = 0,
    val bitrate: Int = 0,
)

/** 文档基本属性的中间载体 */
private data class DocumentDetails(
    val displayName: String,
    val size: Long,
    val modifiedAt: Long,
)
