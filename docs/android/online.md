# Android 网易云音源

Android 端没有 Node 运行时，桌面版把网易云实现整体放在主进程，所以渲染层用纯 TypeScript 重写了一份等价实现，放在 `src/platform/android/online/`，由 `apis.call("netease", name, params)` 分发

## 为什么不能复用主进程代码

| 依赖                   | 桌面版用法                                     | Android 上的替代               |
| ---------------------- | ---------------------------------------------- | ------------------------------ |
| `node:crypto`          | weapi 的 AES-128-CBC、eapi 的 AES-128-ECB、MD5 | `crypto.subtle` + 手写 MD5     |
| `crypto.publicEncrypt` | weapi 的裸 RSA（`RSA_NO_PADDING`）             | BigInt 模幂                    |
| `node:zlib`            | 解密 eapi 的 gzip 响应                         | `DecompressionStream("gzip")`  |
| `node:os`              | 设备名、宿主 OS 标识                           | 固定 `android` 客户端标识      |
| Electron 网页 SDK      | 收藏、歌单增删、播放日志走 `webClient`         | 退化为同名的 eapi / weapi 端点 |
| Node 侧 Cookie 存储    | 主进程内存 + 落盘                              | 原生 OkHttp 的持久化 CookieJar |

主进程的 `callNetease` 还会在首次调用非会话接口前注册匿名账号（`register_anonimous`）拿到 `MUSIC_A`，该接口走 xeapi 反爬通道，Android 侧没有实现，因此未登录时部分接口会直接返回 301

渲染层同样不能用 `fetch` / `XHR`：WebView 会按 CORS 拒绝跨域请求，且 Cookie 持久化在原生层，所有请求都经过 `src/platform/android/plugins/http.ts` 的 `httpPlugin`

## 目录结构

```
src/platform/android/online/
├── index.ts                     createOnlineApisApi，实现 ApisApi
├── crypto/
│   ├── md5.ts                   纯 TS MD5，返回小写 hex
│   ├── aes.ts                   AES-CBC / AES-ECB（ECB 用单块 CBC 等价实现）
│   ├── rsa.ts                   BigInt 裸 RSA
│   ├── gzip.ts                  DecompressionStream 解压
│   ├── bytes.ts                 hex / base64 / UTF-8 互转
│   └── crypto.spec.ts           与 Node 输出对照的自检
└── netease/
    ├── config.ts                密钥、域名、UA、客户端标识
    ├── crypto.ts                weapi / eapi / eapiResDecrypt
    ├── transport.ts             加密、拼 URL、发送、解析、状态码归一化
    ├── session.ts               cookie 只读镜像与设备标识
    ├── types.ts                 请求函数与入参取值工具
    ├── api.ts                   接口名到实现的映射表
    └── endpoints/               login / user / song / search / playlist / album / artist / cloud / recommend
```

## 加密链

两个模式共用同一套常量（`netease/config.ts`，抄自主进程 `core/config.ts`）：

```text
IV          = 0102030405060708
PRESET_KEY  = 0CoJUm6Qyw8W8jud
EAPI_KEY    = e82ckenh8dichen8
```

`weapi`（网页接口，也用于登录）：

```text
secretKey = 16 位 BASE62 随机串
params    = AES-128-CBC(AES-128-CBC(json, PRESET_KEY, IV), secretKey, IV)   → base64
encSecKey = RSA(reverse(secretKey))                                        → hex
```

裸 RSA 的细节：明文左补零到 128 字节，当作大整数做 `m^e mod n`，输出 128 字节小写 hex，与 Node 的 `publicEncrypt({ padding: RSA_NO_PADDING })` 一致

`eapi`（客户端接口，绝大多数接口用它）：

```text
text     = JSON.stringify(body)
digest   = md5(`nobody${uri}use${text}md5forencrypt`)
payload  = `${uri}-36cd479b6b5-${text}-36cd479b6b5-${digest}`
params   = AES-128-ECB(payload, EAPI_KEY)                                   → 大写 hex
```

请求体还会带 `e_r: false`，eapi 另加 `header`（客户端标识、设备 ID、`__csrf`、`MUSIC_U` 等），这些字段来自下文提到的 cookie 镜像

响应可能是明文 JSON，也可能是 hex 密文：先看首字符是否为 `{`，否则按 hex 处理；响应头 `x-aeapi-gzip` 为 `true` 时先 AES-128-ECB 解密再 gzip 解压

Web Crypto 不提供 ECB，这里用「每 16 字节单独做一次 CBC、IV 全零」求块输出，因为 CBC 首块密文就是 `E(P₁ ⊕ IV)`。解密更麻烦：Web Crypto 会强制校验 PKCS7 填充，所以在密文尾部追加一块 `E(0x10 ⊕ 最后一密文块)` 作为填充吸收块，让它解密后恰好是整块填充被剥掉，再把前几块按 `Pᵢ = D(Cᵢ) ⊕ Cᵢ₋₁` 还原成 ECB 明文。`crypto/crypto.spec.ts` 用离线算出的 Node 结果锁死了 MD5、CBC、ECB、裸 RSA 与整条 eapi 链的字节级一致性

## Cookie 由原生 jar 管理

`httpPlugin` 底层是 OkHttp + 持久化 CookieJar（SharedPreferences），`Set-Cookie` 自动保存、后续请求自动带上，渲染层**不拼 `Cookie` 请求头**

但有两处需要 cookie 值：weapi 的 `__csrf` 与 eapi 的 `header`（`MUSIC_U` / `MUSIC_A` / `NMTID`），而 jar 不提供读取接口。因此 `session.ts` 从响应头 `set-cookie` 维护一份**只读镜像**，用于填充加密体，绝不参与请求头拼接。镜像存在 `localStorage`（键 `splayer.android.netease.cookies`，明文），否则重启后 eapi 请求头会丢 `MUSIC_U`

登录链路：

```text
渲染层 loginWithPhone
  → apis.call("netease", "login_cellphone", { phone, password, countrycode })
  → weapi /api/w/login/cellphone，password 先做 MD5
  → 服务端 Set-Cookie: MUSIC_U=... / __csrf=...
  → 原生 jar 保存，后续请求自动携带
```

登录成功后接口会在响应体里回填 `cookie` 串（与主进程一致），渲染层只把它当作「凭据已到位」的标记，真正的登录态在 jar 里

`clearSession(platform)` 调 `httpPlugin.clearCookies({ domain })` 按平台清持久罐：网易云 `163.com`、QQ 音乐 `qq.com`、酷狗 `kugou.com`，并清掉网易云的渲染层镜像。三个平台的会话都在同一个 jar 里（插件请求同样 `useCookies`），按域清可以保证退出一个平台不会把其他平台一起登出。系统 WebView 的 cookie 是另一套存储，由登录页在加载前清空（`NeteaseLoginActivity.loadLoginPage`），打开登录页前渲染层还会再清一次持久罐的网易云域，否则残留的 `MUSIC_U` 会让下一次网页登录直接以旧账号身份成功

登录态校验走 `login_status`，返回结构与主进程一致：`code: 200` 时把响应体包成 `{ data: { ...body } }`，渲染层从 `data.account` / `data.profile` 判断是否已登录；未登录时服务端返回 301，请求层按失败抛出，`status` 与 `body` 原样透传给渲染层

## 已支持的接口

| 分类 | 接口                                                                                                                                                                        |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 登录 | `login` `login_cellphone` `login_status` `login_refresh` `login_qr_key` `login_qr_check` `logout` `user_account` `captcha_sent` `captcha_verify` `deviceinfo_center_upload` |
| 用户 | `user_playlist` `user_subcount` `user_level` `user_record` `record_recent_song` `likelist` `like` `song_like`                                                               |
| 歌曲 | `song_detail` `song_url` `song_url_v1` `song_download_url` `lyric` `lyric_new` `scrobble` `playmode_intelligence`                                                           |
| 搜索 | `cloudsearch` `search` `search_suggest`                                                                                                                                     |
| 歌单 | `playlist_detail` `playlist_create` `playlist_delete` `playlist_tracks` `playlist_subscribe` `playlist_name_update` `playlist_desc_update` `playlist_order_update`          |
| 专辑 | `album` `album_sub` `album_sublist` `album_new`                                                                                                                             |
| 歌手 | `artists` `artist_sub` `artist_album` `artist_songs` `artist_sublist` `top_artists`                                                                                         |
| 云盘 | `user_cloud` `user_cloud_del` `cloud_match`                                                                                                                                 |
| 推荐 | `recommend_songs` `recommend_resource` `personalized` `personal_fm` `personal_fm_mode` `fm_trash`                                                                           |

`api.ts` 同样接受 `/api/` 开头的原始路径（与主进程行为一致）；未注册的接口名返回 `{ ok: false, error: "Android 暂不支持该接口：<name>" }`

## 未支持与降级

| 项目                        | 状态                                                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| QQ 音乐 / 酷狗              | 不支持，`api.call` 返回 `Android 暂不支持 <platform>`                                                                  |
| xeapi 反爬接口              | 未实现：`like_v1`、`scrobble_v1`（NCBL 上报）、`register_anonimous`                                                    |
| `song_url`                  | 桌面走 xeapi，Android 改为 eapi `/api/song/enhance/player/url/v1`，高音质可能受限                                      |
| 网页 SDK 类接口             | `song_like`、`album_sub`、`artist_sub`、`playlist_tracks`、`playlist_subscribe`、`record_recent_song` 退化为普通 weapi |
| 网页登录 / 手动 cookie 登录 | `openLoginWeb`、`setCookie` 直接返回失败，Android 只支持手机号 + 密码                                                  |
| `linuxapi`                  | 未实现，渲染层用不到                                                                                                   |
| 匿名账号                    | 未注册 `MUSIC_A`，游客态接口可能返回 301                                                                               |
| 歌词窗口                    | 接口已实现，但 Android 的 `window.api.lyrics` 仍是 stub，歌词窗口暂时不生效                                            |

## 请求参数

```text
weapi → https://music.163.com/weapi/<path>          UA 为桌面 Chrome，Referer 为域名
eapi  → https://interfacepc.music.163.com/eapi/<path>  UA 为 iPhone 客户端串
api   → https://interface.music.163.com<string path>   不加密，仅内部使用
```

超时固定 20 秒（原生插件缺省 15 秒，这里显式传值）。业务码命中 `201 / 302 / 400 / 502 / 800 / 801 / 802 / 803` 时归一化为 200，其余非 200 抛 `NeteaseRequestError`，`index.ts` 转成 `{ ok: false, error, status, body }`，与主进程 `callPlatformApi` 的包装保持一致；解析失败与网络异常都按 502 处理

## 自检

```bash
corepack pnpm exec vitest run src/platform/android/online/crypto/crypto.spec.ts
```

覆盖 MD5（含多分组与中文）、AES-CBC、AES-ECB 加解密、裸 RSA、eapi 全链路与 gzip 解压
