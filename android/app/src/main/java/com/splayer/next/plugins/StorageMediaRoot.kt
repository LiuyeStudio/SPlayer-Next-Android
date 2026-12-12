package com.splayer.next.plugins

import android.Manifest
import android.content.ContentResolver
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import java.io.File
import java.io.IOException
import java.io.OutputStream

/**
 * 公共目录访问器
 *
 * 以共享存储内的相对目录（如 Music、Music/SPlayer）为根：API 29 起全部走 MediaStore，
 * 目录由行的 RELATIVE_PATH 归并而来；更早的系统没有 RELATIVE_PATH，直接读写共享存储上的普通文件
 * @param context - 应用上下文
 * @param base - 相对共享存储根的目录，如 Music
 */
internal class StorageMediaRoot(private val context: Context, private val base: String) : StorageRoot {

    /** MediaStore 查询出的一行，目录不是数据行，因此只出现在文件统计里 */
    private data class MediaRow(
        val id: Long,
        val name: String,
        val relativePath: String,
        val size: Long,
        val modifiedAt: Long,
    )

    private val resolver: ContentResolver get() = context.contentResolver

    /** MediaProvider 的通用文件集合，音频与文本都能在这里按同一套列查询 */
    private val filesUri: Uri get() = MediaStore.Files.getContentUri(VOLUME_EXTERNAL)

    /** 是否有 RELATIVE_PATH 列可用 */
    private val modern: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q

    /**
     * 读取根信息
     * @returns 显示名、友好路径与可写标志
     */
    override fun describe(): StorageRootInfo = StorageRootInfo(
        name = name(),
        path = friendlyPath(),
        writable = accessible(context),
        exists = true,
    )

    /**
     * 列出目录的直接子项
     * @param relativePath - 相对根的路径
     * @returns 子项列表
     */
    override fun list(relativePath: String): List<StorageNode> =
        if (modern) modernList(relativePath) else legacyList(relativePath)

    /**
     * 解析相对路径指向的条目
     * @param relativePath - 相对根的路径
     * @returns 条目，不存在时为 null
     */
    override fun resolve(relativePath: String): StorageNode? =
        if (modern) modernResolve(relativePath) else legacyResolve(relativePath)

    /**
     * 创建目录，MediaStore 没有目录对象，这里只是占位
     * @param relativePath - 相对根的路径
     * @returns 目录条目与是否为本次新建
     */
    override fun mkdir(relativePath: String): Pair<StorageNode, Boolean> {
        resolve(relativePath)?.let { return it to false }
        if (!modern) {
            val dir = legacyFile(relativePath)
            if (!dir.mkdirs() && !dir.isDirectory) throw IOException("无法创建目录：$relativePath")
        }
        val node = StorageNode(
            uri = pseudoUri(relativePath),
            name = relativePath.substringAfterLast('/'),
            relativePath = relativePath,
            isDirectory = true,
            size = 0L,
            modifiedAt = 0L,
        )
        return node to true
    }

    /**
     * 读取文本文件
     * @param relativePath - 相对根的路径
     * @returns 文本内容
     */
    override fun readText(relativePath: String): String {
        if (!modern) {
            val file = legacyFile(relativePath)
            if (!file.isFile) throw IOException("路径不存在：$relativePath")
            return file.readText()
        }
        val uri = mediaFileUri(relativePath) ?: throw IOException("路径不存在：$relativePath")
        return resolver.openInputStream(uri)?.use { String(it.readBytes(), Charsets.UTF_8) }
            ?: throw IOException("无法读取：$relativePath")
    }

    /**
     * 写入文本文件，同名项先删后建
     * @param relativePath - 相对根的路径
     * @param text - 文本内容
     * @param mime - 文件类型
     * @returns 落盘后的条目
     */
    override fun writeText(relativePath: String, text: String, mime: String): StorageNode {
        val bytes = text.toByteArray(Charsets.UTF_8)
        return write(relativePath, mime) { output ->
            output.write(bytes)
            bytes.size.toLong()
        }
    }

    /**
     * 把应用目录内的文件复制到存储根
     * @param relativePath - 相对根的路径
     * @param source - 应用目录内的源文件
     * @param mime - 文件类型
     * @returns 落盘后的条目
     */
    override fun copyIn(relativePath: String, source: File, mime: String): StorageNode {
        if (!source.isFile) throw IOException("源文件不存在：${source.name}")
        return write(relativePath, mime) { output ->
            source.inputStream().use { input -> input.copyTo(output) }
        }
    }

    /**
     * 把存储根内的文件复制到应用目录
     * @param relativePath - 相对根的路径
     * @param dest - 应用目录内的目标文件
     * @returns 复制的字节数
     */
    override fun copyOut(relativePath: String, dest: File): Long {
        dest.parentFile?.mkdirs()
        if (!modern) {
            val file = legacyFile(relativePath)
            if (!file.isFile) throw IOException("路径不存在：$relativePath")
            return file.inputStream().use { input ->
                dest.outputStream().use { output -> input.copyTo(output) }
            }
        }
        val uri = mediaFileUri(relativePath) ?: throw IOException("路径不存在：$relativePath")
        return resolver.openInputStream(uri)?.use { input ->
            dest.outputStream().use { output -> input.copyTo(output) }
        } ?: throw IOException("无法读取：$relativePath")
    }

    /**
     * 删除文件或目录，目录递归删除
     * @param relativePath - 相对根的路径
     * @returns 实际删除时为 true，目标不存在为 false
     */
    override fun remove(relativePath: String): Boolean {
        if (!modern) {
            val file = legacyFile(relativePath)
            return file.exists() && file.deleteRecursively()
        }
        val node = modernResolve(relativePath) ?: return false
        if (!node.isDirectory) return resolver.delete(Uri.parse(node.uri), null, null) > 0
        val args = arrayOf("${fullPath(relativePath)}/%")
        return resolver.delete(filesUri, "$COLUMN_RELATIVE_PATH LIKE ?", args) > 0
    }

    /**
     * 统计目录占用
     * @param relativePath - 相对根的路径
     * @returns 文件总字节数与文件个数
     */
    override fun stat(relativePath: String): Pair<Long, Int> {
        if (!modern) return sumDirectory(legacyFile(relativePath))
        val rows = queryRows(
            "$COLUMN_RELATIVE_PATH LIKE ? AND $COLUMN_IS_PENDING = 0",
            arrayOf("${fullPath(relativePath)}/%"),
        )
        return rows.sumOf { it.size } to rows.size
    }

    /**
     * 清空目录下的子项，保留目录本身
     * @param relativePath - 相对根的路径
     * @returns 删除的顶层子项个数
     */
    override fun clear(relativePath: String): Int {
        if (!modern) {
            val dir = legacyFile(relativePath)
            if (!dir.isDirectory) throw IOException("路径不存在：$relativePath")
            var removed = 0
            for (child in dir.listFiles().orEmpty()) {
                if (!child.deleteRecursively()) throw IOException("删除失败：${child.name}")
                removed += 1
            }
            return removed
        }
        val children = modernList(relativePath)
        if (children.isEmpty()) return 0
        resolver.delete(filesUri, "$COLUMN_RELATIVE_PATH LIKE ?", arrayOf("${fullPath(relativePath)}/%"))
        return children.size
    }

    /**
     * MediaStore 下列出一层子项
     *
     * MediaProvider 里目录不是数据行，目录项由子树行 RELATIVE_PATH 去掉根前缀后的首段归并而来
     * @param relativePath - 相对根的路径
     * @returns 直接子项，目录在前
     */
    private fun modernList(relativePath: String): List<StorageNode> {
        val prefix = "${fullPath(relativePath)}/"
        val directories = LinkedHashMap<String, Long>()
        val files = mutableListOf<StorageNode>()
        for (row in queryRows(
            "$COLUMN_RELATIVE_PATH LIKE ? AND $COLUMN_IS_PENDING = 0",
            arrayOf("$prefix%"),
        )) {
            val rest = row.relativePath.removePrefix(prefix).trimEnd('/')
            if (rest.isEmpty()) {
                files.add(
                    StorageNode(
                        uri = ContentUris.withAppendedId(filesUri, row.id).toString(),
                        name = row.name,
                        relativePath = joinRelative(relativePath, row.name),
                        isDirectory = false,
                        size = row.size,
                        modifiedAt = row.modifiedAt,
                    ),
                )
            } else {
                val dirName = rest.substringBefore('/')
                directories[dirName] = maxOf(directories[dirName] ?: 0L, row.modifiedAt)
            }
        }
        val nodes = directories.map { (dirName, modifiedAt) ->
            val childPath = joinRelative(relativePath, dirName)
            StorageNode(
                uri = pseudoUri(childPath),
                name = dirName,
                relativePath = childPath,
                isDirectory = true,
                size = 0L,
                modifiedAt = modifiedAt,
            )
        }
        return nodes + files
    }

    /**
     * MediaStore 下解析条目
     * @param relativePath - 相对根的路径
     * @returns 条目，不存在时为 null
     */
    private fun modernResolve(relativePath: String): StorageNode? {
        if (relativePath.isEmpty()) return pseudoDirectory("", name(), 0L)
        val full = fullPath(relativePath)
        val name = full.substringAfterLast('/')
        val row = queryRows(
            "$COLUMN_RELATIVE_PATH = ? AND ${MediaStore.MediaColumns.DISPLAY_NAME} = ? " +
                "AND $COLUMN_IS_PENDING = 0",
            arrayOf("${full.substringBeforeLast('/')}/", name),
        ).firstOrNull()
        if (row != null) {
            return StorageNode(
                uri = ContentUris.withAppendedId(filesUri, row.id).toString(),
                name = name,
                relativePath = relativePath,
                isDirectory = false,
                size = row.size,
                modifiedAt = row.modifiedAt,
            )
        }
        val children = queryRows(
            "$COLUMN_RELATIVE_PATH LIKE ? AND $COLUMN_IS_PENDING = 0",
            arrayOf("$full/%"),
        )
        if (children.isEmpty()) return null
        return pseudoDirectory(relativePath, name, children.maxOf { it.modifiedAt })
    }

    /**
     * 写入文件，同名项先删后建
     * @param relativePath - 目标文件路径
     * @param mime - 文件类型
     * @param write - 输出流回调，返回写入的字节数
     * @returns 落盘后的条目
     */
    private fun write(relativePath: String, mime: String, write: (OutputStream) -> Long): StorageNode {
        if (relativePath.isEmpty()) throw IOException("缺少文件路径")
        if (!modern) {
            val target = legacyFile(relativePath)
            target.parentFile?.mkdirs()
            val size = target.outputStream().use(write)
            return StorageNode(
                uri = target.absolutePath,
                name = target.name,
                relativePath = relativePath,
                isDirectory = false,
                size = size,
                modifiedAt = target.lastModified(),
            )
        }
        val full = fullPath(relativePath)
        val name = full.substringAfterLast('/')
        val parent = "${full.substringBeforeLast('/')}/"
        deleteExisting(parent, name)
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            put(COLUMN_RELATIVE_PATH, parent)
            put(COLUMN_IS_PENDING, 1)
        }
        val collection = if (mime.startsWith("audio/")) {
            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
        } else {
            filesUri
        }
        val created = resolver.insert(collection, values)
            ?: throw IOException("无法在公共目录创建文件：$name")
        val size = try {
            resolver.openOutputStream(created, "wt")?.use(write)
                ?: throw IOException("无法写入公共目录：$name")
        } catch (error: Exception) {
            // 写入中途失败时删掉半成品，避免留下不可播放的空文件
            resolver.delete(created, null, null)
            throw error
        }
        resolver.update(created, ContentValues().apply { put(COLUMN_IS_PENDING, 0) }, null, null)
        return StorageNode(
            uri = created.toString(),
            name = name,
            relativePath = relativePath,
            isDirectory = false,
            size = size,
            modifiedAt = System.currentTimeMillis(),
        )
    }

    /**
     * 删除同名旧文件，保证写入是覆盖语义
     * @param parent - 带结尾斜杠的父目录相对路径
     * @param name - 文件名
     */
    private fun deleteExisting(parent: String, name: String) {
        val rows = queryRows(
            "$COLUMN_RELATIVE_PATH = ? AND ${MediaStore.MediaColumns.DISPLAY_NAME} = ?",
            arrayOf(parent, name),
        )
        for (row in rows) {
            resolver.delete(ContentUris.withAppendedId(filesUri, row.id), null, null)
        }
    }

    /**
     * 解析文件条目的 media uri
     * @param relativePath - 相对根的路径
     * @returns media uri，不是已索引的文件时为 null
     */
    private fun mediaFileUri(relativePath: String): Uri? {
        val node = modernResolve(relativePath) ?: return null
        if (node.isDirectory) throw IOException("目标不是文件：$relativePath")
        return Uri.parse(node.uri)
    }

    /**
     * 查询 MediaStore 行
     * @param selection - 查询条件
     * @param arguments - 条件参数
     * @returns 命中的行
     */
    private fun queryRows(selection: String, arguments: Array<String>): List<MediaRow> {
        val projection = arrayOf(
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME,
            COLUMN_RELATIVE_PATH,
            MediaStore.MediaColumns.SIZE,
            MediaStore.MediaColumns.DATE_MODIFIED,
        )
        val rows = mutableListOf<MediaRow>()
        resolver.query(filesUri, projection, selection, arguments, null)?.use { cursor ->
            while (cursor.moveToNext()) {
                rows.add(
                    MediaRow(
                        id = cursor.getLong(0),
                        name = cursor.getString(1) ?: "",
                        relativePath = cursor.getString(2) ?: "",
                        size = if (cursor.isNull(3)) 0L else cursor.getLong(3),
                        // MediaStore 的 DATE_MODIFIED 是秒
                        modifiedAt = if (cursor.isNull(4)) 0L else cursor.getLong(4) * 1000L,
                    ),
                )
            }
        }
        return rows
    }

    /**
     * 旧系统下列出一层子项
     * @param relativePath - 相对根的路径
     * @returns 直接子项
     */
    private fun legacyList(relativePath: String): List<StorageNode> {
        val dir = legacyFile(relativePath)
        if (!dir.isDirectory) throw IOException("路径不存在：${relativePath.ifEmpty { base }}")
        return dir.listFiles().orEmpty().map { file ->
            StorageNode(
                uri = file.absolutePath,
                name = file.name,
                relativePath = joinRelative(relativePath, file.name),
                isDirectory = file.isDirectory,
                size = if (file.isFile) file.length() else 0L,
                modifiedAt = file.lastModified(),
            )
        }
    }

    /**
     * 旧系统下解析条目
     * @param relativePath - 相对根的路径
     * @returns 条目，不存在时为 null
     */
    private fun legacyResolve(relativePath: String): StorageNode? {
        val file = legacyFile(relativePath)
        if (relativePath.isEmpty()) {
            return StorageNode(file.absolutePath, name(), "", true, 0L, file.lastModified())
        }
        if (!file.exists()) return null
        return StorageNode(
            uri = file.absolutePath,
            name = file.name,
            relativePath = relativePath,
            isDirectory = file.isDirectory,
            size = if (file.isFile) file.length() else 0L,
            modifiedAt = file.lastModified(),
        )
    }

    /**
     * 旧系统下递归统计目录占用
     * @param dir - 目标目录
     * @returns 文件总字节数与文件个数
     */
    private fun sumDirectory(dir: File): Pair<Long, Int> {
        var bytes = 0L
        var files = 0
        for (child in dir.listFiles().orEmpty()) {
            if (child.isDirectory) {
                val nested = sumDirectory(child)
                bytes += nested.first
                files += nested.second
            } else {
                bytes += child.length()
                files += 1
            }
        }
        return bytes to files
    }

    /**
     * 相对根的路径映射成共享存储上的文件
     * @param relativePath - 相对根的路径
     * @returns 目标文件，不保证存在
     */
    private fun legacyFile(relativePath: String): File =
        File(Environment.getExternalStorageDirectory(), fullPath(relativePath))

    /**
     * 相对根的路径补成相对共享存储根的路径
     * @param relativePath - 相对根的路径
     * @returns 以 / 分隔的完整相对路径
     */
    private fun fullPath(relativePath: String): String = joinRelative(base, relativePath)

    /**
     * 伪目录的地址，可以直接当作存储根再传回原生
     * @param relativePath - 相对根的路径
     * @returns mediastore: 形式的标识
     */
    private fun pseudoUri(relativePath: String): String = PREFIX + fullPath(relativePath)

    /**
     * 构造伪目录条目
     * @param relativePath - 相对根的路径
     * @param name - 目录名
     * @param modifiedAt - 子树内最新的修改时间
     * @returns 条目
     */
    private fun pseudoDirectory(relativePath: String, name: String, modifiedAt: Long): StorageNode =
        StorageNode(pseudoUri(relativePath), name, relativePath, true, 0L, modifiedAt)

    /**
     * 根显示名
     * @returns 最末一段目录名
     */
    private fun name(): String = base.substringAfterLast('/')

    /**
     * 根的友好展示路径
     * @returns 形如 内部存储/Music/SPlayer 的路径
     */
    private fun friendlyPath(): String = "内部存储/$base"

    companion object {
        /** 伪根前缀，渲染层用 mediastore: 开头的字符串标识公共目录 */
        const val PREFIX = "mediastore:"

        /** MediaProvider 的外部卷名，getContentUri 在各版本上都认这个字面量 */
        private const val VOLUME_EXTERNAL = "external"

        /** RELATIVE_PATH 列，API 29 起才有，用字面量避免老系统取到不存在的字段 */
        private const val COLUMN_RELATIVE_PATH = "relative_path"

        /** IS_PENDING 列，API 29 起才有 */
        private const val COLUMN_IS_PENDING = "is_pending"

        /**
         * 判断公共目录是否可访问
         * @param context - 应用上下文
         * @returns API 29 及以上恒为 true，更早的系统要求已授予 WRITE_EXTERNAL_STORAGE
         */
        fun accessible(context: Context): Boolean =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ||
                ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE,
                ) == PackageManager.PERMISSION_GRANTED

        /**
         * 解析 mediastore: 伪根
         * @param raw - 形如 mediastore:Music/SPlayer 的标识
         * @returns 相对共享存储根的目录，不是伪根或路径为空时为 null
         */
        fun baseOf(raw: String): String? {
            if (!raw.startsWith(PREFIX)) return null
            val base = raw.removePrefix(PREFIX).replace('\\', '/').trim('/')
            return base.ifEmpty { null }
        }
    }
}
