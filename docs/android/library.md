# Android 本地曲库、歌单与下载

本文说明 Android 端如何把 MediaStore 音频做成与桌面 `LibraryApi / PlaylistApi / DownloadApi` 等价的实现，以及原生插件 `SplayerLibrary` 的契约与限制

## 能力范围

| 能力                  | Android | 说明                                              |
| --------------------- | ------- | ------------------------------------------------- |
| 扫描本地音频          | ✅      | MediaStore 枚举，结果写缓存目录 JSON              |
| 曲库索引持久化        | ✅      | `library.json` 快照，启动时懒加载                 |
| 专辑 / 歌手聚合与搜索 | ✅      | 内存索引，排序语义对齐桌面                        |
| 专辑封面              | ✅      | MediaStore 专辑缩略图导出后经 `convertFileSrc`    |
| 选择外挂歌词文件      | ✅      | `ACTION_OPEN_DOCUMENT`，取消返回 `undefined`      |
| 删除曲目              | ⚠️      | 走 `ContentResolver.delete`，系统拒绝时返回失败   |
| 读写标签              | ⚠️      | 无 TagLib，写入只落在本地覆盖表                   |
| 歌单增删改与导入      | ✅      | `playlists.json`，语义对齐桌面歌单服务            |
| 下载落盘              | ✅      | 经 `httpPlugin` 的 `saveTo` 写入 `downloads/`     |
| 下载实时进度          | ⚠️      | 原生请求不流式回报，只在开始与完成时广播          |
| 播放时复制到私有缓存  | ✅      | `materializeForPlayback`，返回 `file://` 地址     |
| 歌手头像              | ✅      | MusicBrainz + TheAudioDB，落盘后 `convertFileSrc` |

## 目录结构

```
src/platform/android/adapters/
├── library.ts               工厂函数的汇聚出口（api.ts 的导入路径）
├── libraryApi.ts            LibraryApi 的 26 个方法与 IpcResponse 包装
├── libraryIndex.ts          索引、扫描、聚合、封面、标签、头像
├── playlistsApi.ts          PlaylistApi 与 playlists.json
├── downloadsApi.ts          DownloadApi、下载队列与 downloads.json
├── dataStore.ts             数据目录解析、JSON 读写、convertFileSrc
└── ...
android/app/src/main/java/com/splayer/next/plugins/
└── SplayerLibraryPlugin.kt  MediaStore 枚举、权限、歌词选择、物化、封面、删除
```

原生契约在 `src/platform/android/plugins/library.ts`：`checkPermission / requestPermission / scan / pickLyricFile / materializeForPlayback / clearPlaybackCache`，末尾追加的 `albumCover / deleteAudio` 与 `onScanProgress` 事件属于同一插件

## 索引与持久化

扫描结果先由 Kotlin 写成 `cacheDir/scan/library-scan.json`（`NativeMediaTrack[]`），渲染层用 `storePlugin.readText` 读回后归一化为 `Track`：

| 桌面 / `Track` 字段 | 来源                                                          |
| ------------------- | ------------------------------------------------------------- |
| `id`                | `fingerprint(uri)`：双种子 FNV-1a，16 位十六进制              |
| `source`            | 固定 `"local"`                                                |
| `path`              | `content://media/external/audio/media/<id>`                   |
| `title`             | `TITLE`，空时取去掉扩展名的 `DISPLAY_NAME`                    |
| `artists`           | `ARTIST` 按桌面的 feat / `/ & ; × 、` 规则拆分                |
| `album`             | `ALBUM` 非空时 `{ id: albumId, name }`                        |
| `duration`          | `DURATION`（毫秒）                                            |
| `fileSize`          | `SIZE`                                                        |
| `mtime`             | `DATE_MODIFIED` 换算成毫秒                                    |
| `quality`           | 扩展名作 `codec`，`MediaExtractor` 探测采样率 / 声道 / 比特率 |

渲染层没有 `node:crypto`，曲目 id 用本地实现的双种子 FNV-1a 折叠媒体 URI；同一设备上 URI 稳定，因此歌单与下载记录里存的 id 跨扫描有效

索引落在 `paths.data/library.json`：

```json
{
  "version": 1,
  "updatedAt": 1765000000000,
  "scanDirs": ["Music"],
  "tracks": [{ "id": "<16 位十六进制>", "source": "local", "path": "content://..." }],
  "relativePaths": { "<曲目 id>": "Music/Album/" }
}
```

- `scanDirs` 为空表示不过滤，扫描全盘音乐
- `relativePaths` 单独存放，便于 `removeScanDir` 精确裁掉目录下的曲目
- 落盘前会剔除 `data:` 内联封面，避免快照膨胀；封面由缓存目录重建
- 写入串行化（后续写入排队），避免并发扫描把旧快照覆盖回去

## 扫描流程

1. `ensurePermission`：`checkPermission` 已授权（或历史存储权限部分可用）就直接通过，否则 `requestPermission`
2. 权限被拒绝时 `scan` 返回 `PERMISSION_DENIED`，索引保持为空，不抛异常
3. `libraryPlugin.scan({ refresh: true })` 在后台线程枚举并写 JSON，完成后返回 `{ path, count }`
4. 渲染层读回 JSON，按 `scanDirs` 过滤 `relativePath`，再逐条归一化并叠加标签覆盖表
5. 重建 id 索引、作废专辑 / 歌手聚合缓存、异步写快照
6. 进度：Kotlin 用 `notifyListeners("scanProgress", { phase, current, total })` 上报 `enumerating / metadata / done`，适配层翻译成 `ScanProgress`（`phase` 只取 `scanning / done / error`）

`cancelScan` 只置取消标记：MediaStore 枚举与 `MediaExtractor` 探测无法中断，扫描返回时若已请求取消，结果直接丢弃，不覆盖现有索引

## 查询语义

索引建好后，各查询与桌面 SQL 的等价关系如下：

| 方法              | 桌面实现                                   | Android 实现                           |
| ----------------- | ------------------------------------------ | -------------------------------------- |
| `getAlbumTracks`  | `ORDER BY track IS NULL, track, path`      | 相同排序的比较函数                     |
| `getArtistTracks` | `LOWER(artist.name) = LOWER(?)`            | 歌手名小写全等，同曲多歌手只算一次命中 |
| `getTracksByIds`  | `IN` 查询后由调用方排序                    | 保持入参顺序，缺失 id 跳过             |
| `searchTracks`    | `title / artists / album` 三列 LIKE `%q%`  | 三处小写包含匹配                       |
| `quickSearch`     | 歌曲 5 条（标题命中优先）、专辑 / 歌手各 3 | 相同分组与截断                         |
| `getTrackCount`   | 排除被 CUE 引用的容器                      | 直接取索引长度（Android 无 CUE 索引）  |
| `getRandomTracks` | 数量夹在 `0..500`                          | 相同夹取，随机不重复取                 |
| 专辑聚合          | `GROUP BY album.name`，cover 取 MAX        | 按首次出现顺序分组，cover 取首个非空   |
| 歌手聚合          | 展开 artists 后 `COUNT(DISTINCT id)`       | 每曲按歌手名去重后累加                 |

专辑 / 歌手聚合结果带缓存，扫描或标签写入后自动失效

## 扫描目录

Android 没有桌面那样的目录选择器（系统也禁止应用任意浏览外部存储），`addScanDir / removeScanDir / getScanDirs` 映射为 MediaStore 相对路径过滤：

- `addScanDir` 从索引里挑一个尚未被覆盖的顶层目录（如 `Music`、`Download`），挑不到时返回 `Music`；已存在或互相嵌套时返回 `SCAN_DIR_EXISTS`，与桌面错误码一致
- `removeScanDir` 先置取消标记，再移除目录并把该目录下的曲目从索引裁掉
- 目录比较按 `dir` 与 `dir/` 前缀进行，`Download/Music` 不会命中 `Download`

## 封面策略

分三级，全部产出可渲染地址：

1. 本地曲目：`albumId` 交给 `libraryPlugin.albumCover({ albumId })`，Kotlin 把系统专辑缩略图（API 29+ 用 `loadThumbnail`，更早回退 `content://media/external/audio/albumart/<id>`）写成 `cacheDir/covers/album-<id>.jpg`，渲染层用 `convertFileSrc` 转成 WebView 可加载的地址
2. 标签覆盖表里的封面（用户在标签编辑里选的图片，`data:` 直出；或在线封面 URL）
3. 退化为播放器插件提取的内嵌封面 `playerPlugin.extractMetadata().coverPath`

导出是按需且带并发上限的（同一专辑只发一次请求），专辑级结果放在有上限的 Map 里，超过上限整表清空，避免长时间运行后无限增长

## 标签

Android 没有 TagLib，也没有写回文件标签的权限，因此：

- `readTags`：`playerPlugin.extractMetadata` 读内嵌元数据打底，本地覆盖表优先，最后回退索引里的字段
- `writeTags`：只写 `paths.data/tags.json` 的覆盖表并同步内存索引，`TagWriteOutcome` 的 `track` 是合并后的最新曲目；覆盖表里的封面是 `data:` 内联地址，超过 512KB 直接失败（`TAG_WRITE_FAILED`）
- `pickCoverImage`：用隐藏的 `<input type="file" accept="image/*">`，返回合成句柄 `upload://<指纹>` 与预览 `dataUrl`；取消返回 `FILE_NOT_SELECTED`，超过 5MB 返回 `TAG_WRITE_FAILED`
- 语义与桌面一致：`undefined` 不修改，空串清空，`coverPath` 为空串表示移除封面

已知限制：修改后的标签只在本应用内生效，其他播放器看不到，卸载应用即丢失

## 歌单

`paths.data/playlists.json`：

```json
{
  "version": 1,
  "items": [{ "id": "pl_<uuid>", "title": "…", "trackIds": [], "createTime": 0, "updateTime": 0 }]
}
```

- `list` 按创建时间倒序，时间相同按 id
- `create` 校验标题非空、类型必须是 `local`，id 用 `pl_` 前缀
- `update` 中 `description / cover` 缺省表示保留、空串表示清空
- `addTracks` 只接受索引里存在的 id，新歌按入参顺序插到队首，整体后移；歌单没有封面时用首曲封面回填
- `removeTracks` 删除后重排位置，曲目清空时清掉歌单封面
- `importLegacy` 跳过已存在的歌单 id，只导入仍然存在于索引里的曲目
- 查询歌单时按 `trackIds` 顺序取曲目，并裁掉索引里已消失的 id

## 下载

- 目录：`paths.data/downloads/`，文件名取「歌手 - 标题」，非法字符替换，长度截断
- 队列：串行执行，任务状态 `queued / downloading / done / failed / canceled / interrupted`
- 去重键：`source:id:qualityLevel:serverRevision`；同曲同音质且文件仍在时 `start` 返回 `{ ok: false, reason: "downloaded" }`
- 进程重启时把 `queued / downloading` 置为 `interrupted`，`retry` 重新入队
- 任务没有 `url` 时进入待解析状态，通过 `onResolve` 下发 `DownloadResolvePayload`，渲染层用 `submitResolution` 回传地址后重新入队，超时或失败走 `failResolution`
- 进度：`httpPlugin` 的单次请求没有流式回调，`onProgress` 只在开始与完成时各广播一次（`received` 直接从 0 跳到文件大小）；如后续需要真实进度，需给原生 HTTP 插件加流式下载方法
- 附带的歌词文本按 `lyricFileFormat` 写成同名 `.lrc`
- `lookup(identity)` 跳过 `source === "local"` 的曲目，命中记录且文件存在时返回 `convertFileSrc(filePath)`，播放层可直接把它当音源
- `pickDir / getDir / resetDir`：Android 只有应用私有目录，`pickDir` 固定返回 `{ ok: false, dir, reason: "canceled" }`，不弹系统选择器

## 播放文件物化

`Track.path` 是 `content://` URI，ExoPlayer 通常能直接读取，因此默认不做复制；若某设备或某个解码路径拿不到 `content://`，播放分区可调用 `libraryPlugin.materializeForPlayback({ uri, token })`：

- Kotlin 把媒体复制到 `cacheDir/playback/<token><扩展名>`，返回 `file://` 绝对地址，渲染层再 `convertFileSrc` 得到 WebView 可用地址
- 同一 `token` 已存在且非空时直接复用，不重复复制
- `clearPlaybackCache` 清空该目录并返回释放的字节数，容量控制交给调用方

注意：物化后的文件是私有缓存副本，与原始曲目不同步；文件中途被删除不会自动回退

## 权限与原生注册

- 权限：Android 13+ 需要 `READ_MEDIA_AUDIO`，12 及以下需要 `READ_EXTERNAL_STORAGE`；`AndroidManifest.xml` 已声明两者（旧的带 `maxSdkVersion="32"`）
- Gradle：不需要新增依赖，插件只用 `androidx.core`、`appcompat` 与 framework 的 `MediaStore / MediaExtractor`；文件选择用 `startActivityForResult` + `@ActivityCallback`，没有引入 `activity-result` 之外的库
- 注册：`MainActivity` 里调用 `registerPlugin(SplayerLibraryPlugin::class.java)`，类名 `com.splayer.next.plugins.SplayerLibraryPlugin`，插件名 `SplayerLibrary`

## 与桌面的差异

- 没有 SQLite：索引是内存结构 + JSON 快照，全量曲库一次性载入，适合万级以内；十万级曲库需要改成分页或换原生数据库
- 没有 CUE 支持：`cuePath / cueAudioPath / cueStartMs / cueEndMs` 不会出现
- 没有 TagLib：标签写入只改本地覆盖表
- 没有目录选择器：扫描目录映射为 MediaStore 相对路径过滤
- 没有下载目录选择器：下载固定在应用私有目录
- 专辑封面依赖系统媒体库缩略图，个别设备返回空图时退化为嵌入封面或封面占位
