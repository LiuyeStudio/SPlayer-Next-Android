package com.splayer.next.plugins

import android.content.ContentResolver
import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract
import java.io.File
import java.io.IOException
import java.io.OutputStream

/**
 * SAF 目录树访问器
 *
 * 文档寻址一律从树根 document id 逐段解析，不直接拼 provider 的内部 id；
 * 写入走 createDocument + openOutputStream，落盘位置由 provider 自己决定
 * @param resolver - 内容解析器
 * @param treeUri - 用户点选并已持久化授权的目录树 uri
 */
internal class StorageTree(
    private val resolver: ContentResolver,
    private val treeUri: Uri,
) : StorageRoot {

    /** 文档节点，比 StorageNode 多带 provider 侧 id 与能力标志 */
    private class TreeNode(
        val id: String,
        val uri: Uri,
        val name: String,
        val isDirectory: Boolean,
        val size: Long,
        val modifiedAt: Long,
        val writable: Boolean,
    )

    /**
     * 读取根信息
     * @returns 显示名、可读路径与可写标志
     */
    override fun describe(): StorageRootInfo {
        val node = rootNode()
        return StorageRootInfo(
            name = node?.name ?: "",
            path = readablePath(),
            writable = node?.writable == true,
            exists = node != null,
        )
    }

    /**
     * 列出目录的直接子项
     * @param relativePath - 相对根的路径
     * @returns 子项列表，目录不存在时为空
     */
    override fun list(relativePath: String): List<StorageNode> {
        val dir = directory(relativePath, false) ?: return emptyList()
        return children(dir.id).map { toStorageNode(it, joinRelative(relativePath, it.name)) }
    }

    /**
     * 解析相对路径指向的条目
     * @param relativePath - 相对根的路径
     * @returns 条目，不存在时为 null
     */
    override fun resolve(relativePath: String): StorageNode? =
        nodeAt(relativePath)?.let { toStorageNode(it, relativePath) }

    /**
     * 创建目录，已存在时按已有目录返回
     * @param relativePath - 相对根的路径
     * @returns 目录条目与是否为本次新建
     */
    override fun mkdir(relativePath: String): Pair<StorageNode, Boolean> {
        nodeAt(relativePath)?.let { return toStorageNode(it, relativePath) to false }
        val dir = directory(relativePath, true) ?: throw IOException("无法创建目录：$relativePath")
        return toStorageNode(dir, relativePath) to true
    }

    /**
     * 读取文本文件
     * @param relativePath - 相对根的路径
     * @returns 文本内容
     */
    override fun readText(relativePath: String): String {
        val node = nodeAt(relativePath) ?: throw IOException(missing(relativePath))
        if (node.isDirectory) throw IOException("目标是目录：$relativePath")
        return resolver.openInputStream(node.uri)?.use { String(it.readBytes(), Charsets.UTF_8) }
            ?: throw IOException("无法读取：$relativePath")
    }

    /**
     * 写入文本文件，同名项先删后建
     * @param relativePath - 相对根的路径
     * @param text - 文本内容
     * @param mime - 文件类型
     * @returns 落盘后的条目
     */
    override fun writeText(relativePath: String, text: String, mime: String): StorageNode =
        writeFile(relativePath, mime) { output ->
            val bytes = text.toByteArray(Charsets.UTF_8)
            output.write(bytes)
            bytes.size.toLong()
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
        return writeFile(relativePath, mime) { output ->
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
        val node = nodeAt(relativePath) ?: throw IOException(missing(relativePath))
        if (node.isDirectory) throw IOException("目标不是文件：$relativePath")
        dest.parentFile?.mkdirs()
        return resolver.openInputStream(node.uri)?.use { input ->
            dest.outputStream().use { output -> input.copyTo(output) }
        } ?: throw IOException("无法读取：$relativePath")
    }

    /**
     * 删除文件或目录，目录递归删除
     * @param relativePath - 相对根的路径
     * @returns 实际删除时为 true，目标不存在为 false
     */
    override fun remove(relativePath: String): Boolean {
        val node = nodeAt(relativePath) ?: return false
        return deleteNode(node)
    }

    /**
     * 统计目录占用
     * @param relativePath - 相对根的路径
     * @returns 文件总字节数与文件个数
     */
    override fun stat(relativePath: String): Pair<Long, Int> {
        val dir = directory(relativePath, false) ?: return 0L to 0
        return sumDirectory(dir)
    }

    /**
     * 清空目录下的子项，保留目录本身
     * @param relativePath - 相对根的路径
     * @returns 删除的顶层子项个数，目录不存在时为 0
     */
    override fun clear(relativePath: String): Int {
        val dir = directory(relativePath, false) ?: return 0
        var removed = 0
        for (child in children(dir.id)) {
            if (!deleteNode(child)) throw IOException("删除失败：${child.name}")
            removed += 1
        }
        return removed
    }

    /**
     * 解析相对路径指向的节点
     * @param relativePath - 相对根的路径
     * @returns 节点，不存在时为 null
     */
    private fun nodeAt(relativePath: String): TreeNode? {
        if (relativePath.isEmpty()) return rootNode()
        val parent = directory(relativePath.substringBeforeLast('/', ""), false) ?: return null
        return findChild(parent.id, relativePath.substringAfterLast('/'))
    }

    /**
     * 逐段下钻到目标目录
     * @param relativePath - 相对根的路径
     * @param create - 缺失的层级是否创建
     * @returns 目标目录节点，未创建且不存在时为 null
     */
    private fun directory(relativePath: String, create: Boolean): TreeNode? {
        var current = rootNode() ?: throw IOException("无法读取所选目录")
        for (segment in relativePath.split('/')) {
            if (segment.isEmpty()) continue
            val child = findChild(current.id, segment)
            current = when {
                child == null && create -> createDirectory(current, segment)
                child == null -> return null
                child.isDirectory -> child
                else -> throw IOException("路径不是目录：$segment")
            }
        }
        return current
    }

    /**
     * 在父目录下新建子目录
     * @param parent - 父目录节点
     * @param name - 目录名
     * @returns 新建的目录节点
     */
    private fun createDirectory(parent: TreeNode, name: String): TreeNode {
        val created = DocumentsContract.createDocument(resolver, parent.uri, MIME_DIRECTORY, name)
            ?: throw IOException("无法创建目录：$name")
        val documentId = DocumentsContract.getDocumentId(created)
        return node(documentId) ?: throw IOException("无法读取新建目录：$name")
    }

    /**
     * 写入文件，同名项先删后建
     * @param relativePath - 目标文件路径
     * @param mime - 文件类型
     * @param write - 输出流回调，返回写入的字节数
     * @returns 落盘后的条目
     */
    private fun writeFile(
        relativePath: String,
        mime: String,
        write: (OutputStream) -> Long,
    ): StorageNode {
        if (relativePath.isEmpty()) throw IOException("缺少文件路径")
        val parent = directory(relativePath.substringBeforeLast('/', ""), true)
            ?: throw IOException("无法创建父目录：$relativePath")
        val name = relativePath.substringAfterLast('/')
        val existing = findChild(parent.id, name)
        if (existing != null && !DocumentsContract.deleteDocument(resolver, existing.uri)) {
            throw IOException("无法覆盖文件：$name")
        }
        val created = DocumentsContract.createDocument(resolver, parent.uri, mime, name)
            ?: throw IOException("无法创建文件：$name")
        resolver.openOutputStream(created, "wt")?.use(write)
            ?: throw IOException("无法写入文件：$name")
        val node = node(DocumentsContract.getDocumentId(created))
            ?: throw IOException("无法读取新建文件：$name")
        return toStorageNode(node, relativePath)
    }

    /**
     * 递归删除文档，目录先清空子项
     * @param node - 待删除的文档
     * @returns provider 报告删除成功时为 true
     */
    private fun deleteNode(node: TreeNode): Boolean {
        if (node.isDirectory) {
            for (child in children(node.id)) {
                if (!deleteNode(child)) return false
            }
        }
        return DocumentsContract.deleteDocument(resolver, node.uri)
    }

    /**
     * 递归统计目录占用
     * @param dir - 目标目录节点
     * @returns 文件总字节数与文件个数
     */
    private fun sumDirectory(dir: TreeNode): Pair<Long, Int> {
        var bytes = 0L
        var files = 0
        for (child in children(dir.id)) {
            if (child.isDirectory) {
                val nested = sumDirectory(child)
                bytes += nested.first
                files += nested.second
            } else {
                bytes += child.size
                files += 1
            }
        }
        return bytes to files
    }

    /**
     * 列出目录下的全部直接子文档
     * @param parentId - 父目录 document id
     * @returns 子文档节点
     */
    private fun children(parentId: String): List<TreeNode> {
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentId)
        val nodes = mutableListOf<TreeNode>()
        resolver.query(childrenUri, PROJECTION, null, null, null)?.use { cursor ->
            while (cursor.moveToNext()) nodes.add(readNode(cursor))
        }
        return nodes
    }

    /**
     * 在父目录下按名称查找子项
     * @param parentId - 父目录 document id
     * @param name - 子项名称
     * @returns 命中的子项，不存在时为 null
     */
    private fun findChild(parentId: String, name: String): TreeNode? =
        children(parentId).firstOrNull { it.name == name }

    /**
     * 按 document id 读取单个文档
     * @param documentId - provider 侧的文档 id
     * @returns 文档节点，provider 查不到时为 null
     */
    private fun node(documentId: String): TreeNode? {
        val documentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId)
        resolver.query(documentUri, PROJECTION, null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) return readNode(cursor)
        }
        return null
    }

    /**
     * 读取目录树根文档
     * @returns 根节点，provider 查不到时为 null
     */
    private fun rootNode(): TreeNode? = node(DocumentsContract.getTreeDocumentId(treeUri))

    /**
     * 由游标当前行构造文档节点
     * @param cursor - 指向当前行的游标
     * @returns 文档节点
     */
    private fun readNode(cursor: Cursor): TreeNode {
        val documentId = cursor.getString(0)
        val isDirectory = cursor.getString(2) == MIME_DIRECTORY
        val flags = if (cursor.isNull(5)) 0 else cursor.getInt(5)
        return TreeNode(
            id = documentId,
            uri = DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId),
            name = cursor.getString(1) ?: documentId.substringAfterLast('/'),
            isDirectory = isDirectory,
            size = if (isDirectory || cursor.isNull(3)) 0L else cursor.getLong(3),
            modifiedAt = if (cursor.isNull(4)) 0L else cursor.getLong(4),
            writable = flags and
                (DocumentsContract.Document.FLAG_SUPPORTS_WRITE or
                    DocumentsContract.Document.FLAG_DIR_SUPPORTS_CREATE) != 0,
        )
    }

    /**
     * 转成渲染层契约结构
     * @param node - 文档节点
     * @param relativePath - 该条目相对根的路径
     * @returns 条目
     */
    private fun toStorageNode(node: TreeNode, relativePath: String): StorageNode = StorageNode(
        uri = node.uri.toString(),
        name = node.name,
        relativePath = relativePath,
        isDirectory = node.isDirectory,
        size = node.size,
        modifiedAt = node.modifiedAt,
    )

    /**
     * 把树地址换算成可读路径
     *
     * document id 形如 `primary:Download/SPlayer`、`1A2B-3C4D:Music`，卷名 primary 对应主存储挂载点，
     * 其余卷名本身就是 /storage 下的目录名；第三方 provider 没有这套约定，回退成 uri 本身
     * @returns 可读路径或 uri 字符串
     */
    private fun readablePath(): String {
        if (treeUri.authority != EXTERNAL_STORAGE_AUTHORITY) return treeUri.toString()
        val documentId = DocumentsContract.getTreeDocumentId(treeUri)
        val volume = documentId.substringBefore(':')
        val relative = documentId.substringAfter(':', "")
        val root = when (volume) {
            "primary" -> PRIMARY_STORAGE_ROOT
            "home" -> "$PRIMARY_STORAGE_ROOT/Documents"
            else -> "/storage/$volume"
        }
        return if (relative.isEmpty()) root else "$root/$relative"
    }

    /**
     * 路径不存在时的提示
     * @param relativePath - 相对根的路径
     * @returns 中文提示
     */
    private fun missing(relativePath: String): String =
        "路径不存在：${relativePath.ifEmpty { "根目录" }}"

    private companion object {
        /** 目录 MIME，DocumentsProvider 用它区分目录与文件 */
        const val MIME_DIRECTORY = DocumentsContract.Document.MIME_TYPE_DIR

        /** 文档查询列，下标与 readNode 一致 */
        val PROJECTION = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED,
            DocumentsContract.Document.COLUMN_FLAGS,
        )
    }
}
