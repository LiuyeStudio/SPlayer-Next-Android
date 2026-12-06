/**
 * 登录失败原因
 *
 * 原生层与网络层只回传稳定的错误码，由渲染层翻译成用户文案；
 * 桌面端仍返回中文说明，未命中错误码时按原文展示
 */

/** 登录失败错误码 */
export const LOGIN_ERROR = {
  /** 用户主动返回，未完成登录 */
  canceled: "canceled",
  /** 登录页没有回传可用的登录凭证 */
  noCredential: "no-credential",
  /** 凭证已保存，但服务端仍不认这条会话 */
  verifyFailed: "verify-failed",
  /** 请求失败：网络、超时或原生异常 */
  network: "network",
  /** 凭证写入本地 cookie 罐失败 */
  storage: "storage",
  /** 当前平台不支持账号登录（如 Android 上的 QQ 音乐 / 酷狗） */
  unsupported: "unsupported",
} as const;

/** 登录失败错误码取值 */
export type LoginErrorCode = (typeof LOGIN_ERROR)[keyof typeof LOGIN_ERROR];

/** 错误码到 i18n 键的映射，取消没有提示文案 */
const LOGIN_ERROR_KEYS: Record<LoginErrorCode, string> = {
  [LOGIN_ERROR.canceled]: "",
  [LOGIN_ERROR.noCredential]: "login.errorNoCredential",
  [LOGIN_ERROR.verifyFailed]: "login.errorVerifyFailed",
  [LOGIN_ERROR.network]: "login.errorNetwork",
  [LOGIN_ERROR.storage]: "login.errorStorage",
  [LOGIN_ERROR.unsupported]: "login.errorUnsupported",
};

/**
 * 取错误码对应的 i18n 键
 * @param error - 接口返回的 error 字段
 * @returns i18n 键，不是错误码时返回 null，调用方改按原文展示
 */
export const loginErrorKey = (error: string): string | null => {
  const key = LOGIN_ERROR_KEYS[error as LoginErrorCode];
  return key ? key : null;
};
