// 在浏览器里伪造 Android 原生桥，用于在没有设备时复现 cap 侧启动路径
// 只实现 src/platform/android 会调用到的方法，返回值贴近真机（文件存在性除外）
(() => {
  const prefers = new Map();
  const files = new Map();
  const paths = {
    data: "/data/user/0/com.splayer.next/files",
    cache: "/data/user/0/com.splayer.next/cache",
    logs: "/data/user/0/com.splayer.next/files/logs",
    database: "/data/user/0/com.splayer.next/files/database",
  };
  const calls = [];
  window.__shimCalls = calls;

  const playerStatus = {
    state: "idle",
    position: 0,
    duration: 0,
    volume: 0.8,
    token: "token-1",
  };

  const storeDispatch = (method, options = {}) => {
    switch (method) {
      case "getPaths":
        return paths;
      case "getPrefs":
        return { values: Object.fromEntries(prefers) };
      case "getPref":
        return prefers.get(options.key) ?? null;
      case "setPref":
        prefers.set(options.key, options.value);
        return undefined;
      case "setPrefs":
        for (const [key, value] of Object.entries(options.entries ?? {})) prefers.set(key, value);
        return undefined;
      case "removePref":
        prefers.delete(options.key);
        return undefined;
      case "readText":
        if (!files.has(options.path)) throw new Error(`ENOENT: ${options.path}`);
        return files.get(options.path);
      case "writeText":
        files.set(options.path, options.data ?? "");
        return { path: options.path, size: (options.data ?? "").length };
      case "exists":
        return files.has(options.path);
      case "remove":
        return files.delete(options.path);
      case "list":
        return [];
      case "mkdir":
        return { path: options.path };
      case "statDir":
        return { path: options.path, exists: false, fileCount: 0, totalBytes: 0 };
      default:
        return undefined;
    }
  };

  const playerDispatch = (method, options = {}) => {
    switch (method) {
      case "getStatus":
        return playerStatus;
      case "load":
        return {
          duration: 0,
          sampleRate: 44_100,
          token: options.token ?? "token-1",
          format: "mp3",
        };
      case "extractMetadata":
        return null;
      default:
        return undefined;
    }
  };

  const libraryDispatch = (method, options = {}) => {
    switch (method) {
      case "checkPermission":
        return { granted: false, permanentlyDenied: false };
      case "requestPermission":
        return { granted: false, permanentlyDenied: false, shouldShowRationale: false };
      case "scan":
        return { path: `${paths.cache}/scan/library-scan.json`, count: 0 };
      case "albumCover":
        return null;
      case "deleteAudio":
        return { deleted: false, reason: "PERMISSION_DENIED" };
      default:
        return undefined;
    }
  };

  const httpDispatch = (method) => {
    if (method === "clearCookies") return undefined;
    throw new Error("网络请求未在浏览器里实现");
  };

  const dispatch = (plugin, method, options) => {
    calls.push(`${plugin}.${method}`);
    if (method === "addListener") return "listener-1";
    if (method === "removeListener") return undefined;
    switch (plugin) {
      case "SplayerStore":
        return storeDispatch(method, options);
      case "SplayerPlayer":
        return playerDispatch(method, options);
      case "SplayerLibrary":
        return libraryDispatch(method, options);
      case "SplayerHttp":
        return httpDispatch(method);
      default:
        throw new Error(`未知插件 ${plugin}`);
    }
  };

  const header = { name: "shim", methods: { find: () => ({ name: "shim", rtype: "promise" }) } };
  const pluginHeaders = { find: () => header };

  window.androidBridge = {
    postMessage: (message) => console.log("[shim] bridge", message),
  };

  window.Capacitor = {
    platform: "android",
    isNativePlatform: () => true,
    getPlatform: () => "android",
    isPluginAvailable: () => true,
    PluginHeaders: pluginHeaders,
    Plugins: {},
    convertFileSrc: (path) => `https://localhost/_capacitor_file_${path}`,
    toNative: (value) => value,
    nativePromise: (plugin, method, options) =>
      Object.assign(
        new Promise((resolve, reject) => {
          try {
            resolve(dispatch(plugin, method, options));
          } catch (error) {
            console.log(`[shim] ${plugin}.${method} 抛错`, String(error));
            reject(error);
          }
        }),
        { remove: () => Promise.resolve() },
      ),
    nativeCallback: (plugin, method, options, callback) => {
      try {
        callback(dispatch(plugin, method, options), callback);
      } catch (error) {
        callback(null, String(error));
      }
    },
  };
})();
