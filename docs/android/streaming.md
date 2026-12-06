# Android 流媒体服务器适配

本文说明 Android 端如何连接 Subsonic 家族、Jellyfin 与 Emby 服务器，以及渲染层、原生 HTTP 插件与播放分区之间的接口约定

## 能力范围

Android v1 保留桌面版全部媒体服务器能力，在线音乐平台中的**网易云**已由渲染层纯 TS 实现（见 [online.md](./online.md)），QQ 音乐 / 酷狗、Last.fm、听歌识曲在 Android 上仍不支持，对应 API 由 `stubApi` 提供，所有方法都返回 `{ success: false, error: "unsupported" }`

支持情况：

| 能力                         | Android | 说明                                      |
| ---------------------------- | ------- | ----------------------------------------- |
| 服务器增删改查与激活         | ✅      | 配置存 `storePlugin` 的 SharedPreferences |
| 连接 / 断开                  | ✅      | Jellyfin / Emby 的令牌只保存在内存        |
| 媒体库同步                   | ✅      | 枚举后写 JSON 快照，失败保留旧快照        |
| 搜索、专辑 / 歌手 / 歌单详情 | ✅      | 直连服务器 API                            |
| 收藏                         | ✅      | 以服务端返回值为准                        |
| 播放地址与上报               | ✅      | 由播放分区调用本文约定的两个导出函数      |
| 封面                         | ✅      | 下载到缓存目录后返回本地地址              |

## 目录结构

```
src/platform/android/adapters/
├── streaming.ts                 StreamingApi 实现与 streaming:// 解析
└── streaming/
    ├── index.ts                 适配器解析、登录、统一的对外导出
    ├── types.ts                 StreamingAdapter 与播放相关类型
    ├── subsonic.ts              Subsonic 家族协议
    ├── jellyfin.ts              Jellyfin 协议
    ├── emby.ts                  Emby 协议（复用 Jellyfin 实现）
    ├── transport.ts             经由 httpPlugin 的请求与 JSON 解析
    ├── errors.ts                错误归类与可选端点判定
    ├── pagination.ts            分页遍历
    ├── lyrics.ts                歌词时间戳格式化
    └── covers.ts                封面占位地址、下载与 LRU 缓存
```

渲染层不能使用 `window.fetch` 直连媒体服务器：WebView 会按 CORS 拒绝跨域请求，且原生层要负责 Cookie 持久化与文件落盘，因此所有 HTTP 都经过 `src/platform/android/plugins/http.ts` 的 `httpPlugin`

## 服务器配置与凭据

桌面对服务器配置使用 Electron `safeStorage` 加密后写入 `config/streaming.json`，Android 没有等价能力，改用 `storePlugin` 的偏好存储，键为 `streaming.servers`，内容是明文 JSON：

```json
{
  "servers": [
    {
      "id": "<uuid>",
      "name": "家里的 Navidrome",
      "type": "navidrome",
      "url": "https://music.example.com",
      "username": "alice",
      "password": "<明文密码>",
      "revision": 0,
      "mediaRevision": 0,
      "lastConnected": 1765000000000
    }
  ],
  "activeServerId": "<uuid>"
}
```

风险与缓解：

- 明文密码存放在应用私有的 SharedPreferences 中。未 root 的设备上无法被其他应用读取，但 `adb backup`、调试版应用、云备份与设备取证都能拿到明文
- 对外视图（`loadServers` / `connect` 返回值）与桌面 `config.ts` 一致，只暴露 `hasPassword`，不返回密码、accessToken、userId
- Jellyfin / Emby 的 `accessToken` 与 `userId` 只存在渲染层内存的会话 Map 中，断开或进程退出即失效，重新连接时用密码换新令牌
- 待办：接入 Android Keystore（`EncryptedSharedPreferences` 或自建 AES-GCM + Keystore 主密钥）替换明文存储，届时保持 `streaming.servers` 的 JSON 结构不变，只把 `password` 换成密文并加 `encryptedPassword` 字段

`mediaRevision` 是媒体身份版本，服务器类型、地址、用户名或密码变化时自增；`Track.serverRevision` 会带上该值，用于隔离播放、歌曲缓存与已完成的下载，旧版本请求会被拒绝（“流媒体账号或地址已更新，请重新选择歌曲”）

## 连接与会话

- `testConnection` 用表单里的密码做一次 `ping`，不回写配置；密码留空且传入 `serverId` 时复用已保存的密码
- `connect` 会先登录（Jellyfin / Emby）再 `ping`，成功后把令牌缓存进内存并刷新 `lastConnected`
- `disconnect` 清除内存会话、取消进行中的同步，并清掉 `lastConnected`
- 会话失效（HTTP 401 / Subsonic code 40）时下一次请求会重新登录一次；Android 侧不保留刷新令牌

Subsonic 家族原本用 `t=md5(password+salt)` 令牌鉴权，WebView 没有 MD5，改为规范允许的 `p=enc:<十六进制明文>`，其余参数 `u / v / c / f` 保持不变。仅使用 `p` 时密码会出现在请求地址中，与桌面相比对日志与代理更敏感，属已知取舍

Jellyfin / Emby 只支持用户名密码登录（`Users/AuthenticateByName`）。桌面配置里没有 API Key 字段，因此 Android 也不提供 API Key 模式

## 媒体库同步与快照

`sync(serverId, force)`：

1. 通知 `onSyncState({ state: "running" })`
2. 逐页枚举歌曲（Subsonic 优先 `scanSongs`，Jellyfin / Emby 直接分页）、专辑、歌手、歌单
3. 写入数据目录下的 `streaming/<serverId>-<时间戳>.json`，再把偏好键 `streaming.snapshot.<serverId>` 指向新文件
4. 成功通知 `completed` 与 `onLibraryUpdated(serverId)`；失败或取消通知 `failed` / `cancelled`

原生存储插件没有重命名能力，因此原子发布用“代际文件名 + 指针切换”实现：新文件写完才切换指针，切换前失败时旧快照仍然有效，指针切换后才删除上一代文件。若后续原生插件补上 `rename`，可改回临时文件重命名

快照里记录了 `format`、`serverId` 与 `mediaRevision`，任一不匹配视为失效，直接返回空快照。`force` 会取消进行中的同步重新开始；`cancelStreamingSync(serverId)` 供将来接入“取消同步”按钮使用

## 封面缓存

协议适配器返回的 `cover` / `coverOriginal` / `avatar` 是 `streaming-cover://image?serverId=...&coverId=...&size=...&tag=...` 占位地址，与桌面 `coverProtocol` 的形态一致。Android 由适配层就地解析：

1. 按占位地址算出稳定文件名（djb2 哈希 + 长度），避免不同服务器、尺寸互相覆盖
2. `httpPlugin.request({ saveTo: { filename: "streaming-covers/<hash>", suffix: "jpg" } })` 下载到缓存目录
3. 返回 `Capacitor.convertFileSrc(绝对路径)`，WebView 以同源地址加载

内存缓存与上限：

- `coverCache` 存占位地址 → 本地路径，命中后移到队尾（LRU），上限 200 项，淘汰时删除对应文件
- `pendingCovers` 合并同一地址的并发下载
- 单次响应最多补齐 60 个封面（`getSnapshot`）或 300 个（列表页 `hydrateStreamingCovers` 默认预算），超出预算的条目直接去掉封面地址，由界面回退到占位图，避免一次性下载数千张图
- 大图沿用同一张 300px 缩略图（`coverOriginal` 与 `cover` 相同），列表滚动时不会额外拉取原图

缓存目录随系统清理缓存而失效，失效后下一次请求会重新下载，不需要额外校验

## 与播放分区的接口约定

渲染层只把 `streaming://serverId/originalId[?revision=n]` 交给播放层（`shared/utils/streamingSource.ts` 的 `streamingSourceForTrack`），真实地址必须由原生适配层解析

`src/platform/android/adapters/streaming.ts` 导出两个函数，播放分区直接引入：

```ts
/**
 * 解析 streaming:// 占位音源
 * @param source - streaming://serverId/originalId[?revision=n]
 * @returns 真实播放地址、请求头、媒体源 ID 与本次会话 ID
 */
export const resolveStreamingPlaybackSource: (source: string) => Promise<{
  url: string;
  headers: Record<string, string>;
  mediaSourceId?: string;
  sessionId?: string;
}>;

/**
 * 上报播放事件
 * @param source - 与解析时相同的占位地址
 * @param report - event 为 start / progress / stop / scrobble，其余字段见 StreamingPlaybackReport
 */
export const reportStreamingPlayback: (
  source: string,
  report: Omit<StreamingPlaybackReport, "trackId" | "startedAt">,
) => Promise<void>;
```

实际接入点（`src/platform/android/adapters/playback.ts`）：`loadSource` 在装载前调用解析、把 `headers` 塞进 `NativeLoadOptions.headers`、保存 `sessionId / mediaSourceId`（`activeStreaming`），装载成功后上报 `start` 并每 15 秒发一次 `progress`（`STREAMING_PROGRESS_INTERVAL_MS`），`pause` / `play` 上报 `progress` 带 `Pause` / `Unpause`，`ended`、`stop`、原生 `error` 与下一次装载前上报 `stop` 并清理心跳。`src/platform/android/core/song-cache.ts` 的 `fetchToCache` 同样先用解析函数换掉 `streaming://`，否则原生 HTTP 插件无法下载

约定：

- `headers` 必须原样透传给 ExoPlayer（`DefaultHttpDataSource.Factory().setDefaultRequestProperties(headers)` 或 Media3 的 `ResolvingDataSource`）。Jellyfin / Emby 的直链依赖 `Authorization: MediaBrowser ...` 或 `X-Emby-Authorization: MediaBrowser ...` 头，缺失会被拒绝；Subsonic 家族返回空对象
- `mediaSourceId` 需要保存，后续 `reportStreamingPlayback` 的 `progress` / `stop` 事件要回传同一个值
- 每次播放使用新的 `sessionId`（`crypto.randomUUID()`），由解析函数内部生成并随返回值回传，播放分区必须原样带回上报，否则 Jellyfin / Emby 的会话无法匹配

- 上报事件映射：`start` → `Sessions/Playing`；`progress` → `Sessions/Playing/Progress`；`stop` → `Sessions/Playing/Stopped`；Subsonic 只有 `start`（`submission=false`）与 `scrobble`（`submission=true`）
- 下载与预加载不得调用上报，避免污染播放统计

## 协议映射

### Subsonic 家族（subsonic / navidrome / opensubsonic / airsonic / gonic / lms）

统一使用 `/rest/<endpoint>`，版本 `1.13.0`，客户端名 `SPlayer-Next`，响应需解包 `subsonic-response`

| 用途     | 端点                                                                                                           |
| -------- | -------------------------------------------------------------------------------------------------------------- |
| 连通性   | `ping`（返回 `serverVersion`）                                                                                 |
| 歌曲列表 | `search3`（空查询，`songOffset` / `songCount`）                                                                |
| 专辑列表 | `getAlbumList2?type=alphabeticalByName`                                                                        |
| 歌手     | `getArtists`（空库返回 code 70 时按空列表处理）                                                                |
| 歌单     | `getPlaylists` / `getPlaylist`                                                                                 |
| 专辑详情 | `getAlbum`（含 `discTitles`）                                                                                  |
| 歌手详情 | `getArtist` + 逐专辑 `getAlbum`                                                                                |
| 全量遍历 | `ping` 带 `openSubsonic` 时走 `search3` 分页，否则 `getMusicFolders` → `getIndexes` → `getMusicDirectory` 递归 |
| 收藏     | `getSong` 的 `starred` / `star` / `unstar`                                                                     |
| 播放地址 | `stream?id=...&estimateContentLength=true&format=raw&maxBitRate=0`                                             |
| 下载     | `download?id=...`                                                                                              |
| 封面     | `getCoverArt?id=...&size=...`                                                                                  |
| 播放上报 | `scrobble?id=...&time=...&submission=false/true`                                                               |
| 歌词     | `getLyricsBySongId`（结构化歌词），回退 `getLyrics?artist&title`                                               |

### Jellyfin / Emby

鉴权头：`MediaBrowser Client="SPlayer-Next", Device="SPlayer Android", DeviceId="splayer-next-<id>", Version="1.0.0"[, Token="<token>"]`，Jellyfin 用 `Authorization`，Emby 用 `X-Emby-Authorization`

| 用途        | Jellyfin                                            | Emby                                                 |
| ----------- | --------------------------------------------------- | ---------------------------------------------------- |
| 登录        | `POST /Users/AuthenticateByName`                    | 同                                                   |
| 连通性      | `System/Info/Public` + `Users/{userId}`             | 同                                                   |
| 歌曲 / 专辑 | `Items?IncludeItemTypes=Audio/MusicAlbum`           | `Users/{userId}/Items`                               |
| 歌手        | `Artists`                                           | `Artists`                                            |
| 歌单        | `Items?IncludeItemTypes=Playlist`                   | `Users/{userId}/Items`                               |
| 专辑歌曲    | `Items?ParentId=`                                   | `Users/{userId}/Items?ParentId=`                     |
| 歌单歌曲    | `Playlists/{id}/Items`                              | 同                                                   |
| 歌手详情    | `Items?AlbumArtistIds=` / `Items?ArtistIds=`        | `Users/{userId}/Items?...`                           |
| 收藏        | `UserFavoriteItems/{id}?UserId=`                    | `Users/{userId}/FavoriteItems/{id}`                  |
| 播放地址    | `Audio/{id}/stream?...&ApiKey=`                     | 同上，参数名 `api_key`                               |
| 下载        | `Items/{id}/Download?ApiKey=`                       | 参数名 `api_key`                                     |
| 封面        | `Items/{id}/Images/Primary?maxHeight=&ApiKey=&tag=` | 参数名 `api_key`                                     |
| 播放上报    | `Sessions/Playing[/Progress                         | /Stopped]`                                           | 同  |
| 歌词        | `Audio/{id}/Lyrics`（Ticks → 毫秒）                 | 字幕流 `Subtitle/{index}/Stream.js` 的 `TrackEvents` |
| 搜索        | `Items?SearchTerm=`（按类型分别查询）               | `Users/{userId}/Items?SearchTerm=`                   |

Jellyfin 的 `Fields=MediaSources,Tags,Genres` 用于补齐码率、采样率与露骨内容标记；Emby 侧 `PlayMethod` 固定 `DirectStream`，`PositionTicks = 毫秒 × 10000`

## 已知限制

- 明文凭据（见上文），后续替换为 Keystore
- 快照发布依赖“代际文件 + 指针”，指针切换与文件写入不在同一事务内；极端情况下指针会指向尚未写完的文件，读取时解析失败会按空快照处理，下一次同步恢复
- `getSnapshot` 在离线或令牌失效时仍返回已同步的媒体库，但封面保留 `streaming-cover://` 占位地址，界面只能显示占位图，恢复连接后下一次读取会自动补齐
- `reportStreamingPlayback` 的 `startedAt` 由适配层用“上报时刻 − 当前位置”推算，用于 Subsonic `scrobble` 的 `time` 参数；长时间暂停后再上报的推算值会偏晚，属可接受误差
- `httpPlugin` 不支持中途取消请求，取消同步只能在分页之间检查 `AbortSignal`；超时由 OkHttp 的 `callTimeout` 兜底
- 搜索在未同步的服务器上仍可工作（走服务端 `search3` / `SearchTerm`），但本地快照过滤只覆盖已同步内容
- 封面缓存只按占位地址去重，服务器换了同 ID 的新封面但没换 `tag` 时不会主动刷新

## Gradle 依赖

`android/variables.gradle` 已声明 `okhttpVersion = '5.5.1'`，`android/app/build.gradle` 已包含：

```gradle
implementation "com.squareup.okhttp3:okhttp:${rootProject.ext.okhttpVersion}"
```

插件所需的其他依赖（Capacitor 插件基类、`org.json`）由 Capacitor 与 Android 平台自带，无需新增

## 插件注册

Kotlin 类：`com.splayer.next.plugins.SplayerHttpPlugin`，注解 `@CapacitorPlugin(name = "SplayerHttp")`，对应渲染层 `registerNativePlugin("SplayerHttp")`

`MainActivity.java` 的 `onCreate` 中已在 `super.onCreate` 之前注册：

```java
registerPlugin(SplayerHttpPlugin.class);
```

`android/app/src/main/assets/capacitor.plugins.json` 保持空数组即可，插件通过代码注册，不需要额外配置

插件方法：

- `request({ url, method, headers, body, timeoutMs, useCookies, saveTo })` → `{ status, headers, body, savedPath, finalUrl }`，`headers` 键统一小写，`saveTo` 存在时 `body` 为空串且 `savedPath` 为绝对路径
- `clearCookies({ domain? })` → 清空全部或指定域名的持久化 Cookie

`saveTo.filename` 以 `/` 开头按绝对路径处理，但必须落在应用缓存目录内；相对路径拼在 `<cacheDir>/` 下，自动补 `suffix`（默认 `bin`）并创建父目录。OkHttp 默认添加 `Accept-Encoding: gzip` 并自动解压，重定向最多跟随 20 次
