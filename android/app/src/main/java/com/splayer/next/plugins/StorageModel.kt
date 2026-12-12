package com.splayer.next.plugins

import java.io.File

/** 主共享存储的挂载点，用于把 SAF 树地址换算成可读路径 */
internal const val PRIMARY_STORAGE_ROOT = "/storage/emulated/0"

/** 系统共享存储的 DocumentsProvider authority，只有它的 document id 带卷名约定 */
internal const val EXTERNAL_STORAGE_AUTHORITY = "com.android.externalstorage.documents"

/**
 * 存储根下的一个条目
 *
 * SAF 目录树与公共目录共用这套结构，渲染层拿到的形状因此完全一致
 * @property uri - 条目地址，SAF 为文档 uri，公共目录为 media uri 或绝对路径，伪目录为 mediastore: 根
 * @property name - 文件或目录名
 * @property relativePath - 相对存储根的 / 分隔路径，不含首尾斜杠
 * @property isDirectory - 是否目录
 * @property size - 文件字节数，目录为 0
 * @property modifiedAt - 修改时间毫秒
 */
internal data class StorageNode(
    val uri: String,
    val name: String,
    val relativePath: String,
    val isDirectory: Boolean,
    val size: Long,
    val modifiedAt: Long,
)

/**
 * 存储根信息
 * @property name - 显示名
 * @property path - 可读展示路径
 * @property writable - 是否可写
 * @property exists - 目录是否仍可访问
 */
internal data class StorageRootInfo(
    val name: String,
    val path: String,
    val writable: Boolean,
    val exists: Boolean,
)

/**
 * 存储根操作
 *
 * SAF 目录树与公共目录实现同一组操作，插件只按相对路径调用，
 * 不需要关心底层是 DocumentsContract 还是 MediaStore
 */
internal interface StorageRoot {
    /**
     * 读取根信息
     * @returns 显示名、可读路径与可写标志
     */
    fun describe(): StorageRootInfo

    /**
     * 列出目录的直接子项
     * @param relativePath - 相对根的路径，空串表示根本身
     * @returns 子项列表
     */
    fun list(relativePath: String): List<StorageNode>

    /**
     * 解析相对路径指向的条目
     * @param relativePath - 相对根的路径
     * @returns 条目，不存在时为 null
     */
    fun resolve(relativePath: String): StorageNode?

    /**
     * 创建目录，已存在时按已有目录返回
     * @param relativePath - 相对根的路径
     * @returns 目录条目与是否为本次新建
     */
    fun mkdir(relativePath: String): Pair<StorageNode, Boolean>

    /**
     * 读取文本文件
     * @param relativePath - 相对根的路径
     * @returns 文本内容
     */
    fun readText(relativePath: String): String

    /**
     * 写入文本文件，同名项先删后建
     * @param relativePath - 相对根的路径
     * @param text - 文本内容
     * @param mime - 文件类型
     * @returns 落盘后的条目
     */
    fun writeText(relativePath: String, text: String, mime: String): StorageNode

    /**
     * 把应用目录内的文件复制到存储根
     * @param relativePath - 相对根的路径
     * @param source - 应用目录内的源文件
     * @param mime - 文件类型
     * @returns 落盘后的条目
     */
    fun copyIn(relativePath: String, source: File, mime: String): StorageNode

    /**
     * 把存储根内的文件复制到应用目录
     * @param relativePath - 相对根的路径
     * @param dest - 应用目录内的目标文件
     * @returns 复制的字节数
     */
    fun copyOut(relativePath: String, dest: File): Long

    /**
     * 删除文件或目录，目录递归删除
     * @param relativePath - 相对根的路径
     * @returns 实际删除时为 true，目标不存在为 false
     */
    fun remove(relativePath: String): Boolean

    /**
     * 统计目录占用
     * @param relativePath - 相对根的路径
     * @returns 文件总字节数与文件个数
     */
    fun stat(relativePath: String): Pair<Long, Int>

    /**
     * 清空目录下的子项，保留目录本身
     * @param relativePath - 相对根的路径
     * @returns 删除的顶层子项个数
     */
    fun clear(relativePath: String): Int
}

/**
 * 按 / 拼接相对路径，去掉首尾与重复斜杠
 * @param base - 已有路径，可为空
 * @param name - 追加片段，可以带斜杠
 * @returns 不含首尾斜杠的相对路径
 */
internal fun joinRelative(base: String, name: String): String =
    (base.split('/') + name.split('/')).filter { it.isNotEmpty() }.joinToString("/")

/**
 * 规范化调用方传入的相对路径
 * @param raw - 可能带首尾斜杠或反斜杠的路径
 * @returns 不含首尾斜杠的相对路径
 */
internal fun normalizeRelative(raw: String?): String = joinRelative("", (raw ?: "").replace('\\', '/'))
