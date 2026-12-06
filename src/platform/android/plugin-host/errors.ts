import { PluginErrorCodes } from "@shared/defaults/plugin-api";

/** 带错误码的插件异常 */
export interface PluginCodedError extends Error {
  /** 插件错误码，取值见 PluginErrorCodes */
  code?: string;
}

/**
 * 构造带错误码的插件异常
 * @param code - 插件错误码
 * @param message - 错误描述
 * @returns 带 code 字段的异常
 */
export const pluginError = (code: string, message: string): PluginCodedError => {
  const error = new Error(message) as PluginCodedError;
  error.code = code;
  return error;
};

/**
 * 读取异常上的插件错误码
 * @param error - 任意异常
 * @returns 错误码，非插件异常时为 undefined
 */
export const errorCodeOf = (error: unknown): string | undefined => {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
};

/**
 * 把任意异常转成可跨 postMessage 传递的错误负载
 * @param error - 任意异常
 * @param fallbackCode - 无法取到错误码时使用的兜底错误码
 * @returns 错误码与描述
 */
export const toErrorPayload = (
  error: unknown,
  fallbackCode: string = PluginErrorCodes.UNKNOWN,
): { code: string; message: string } => {
  if (error instanceof Error) {
    return { code: errorCodeOf(error) ?? fallbackCode, message: error.message };
  }
  return { code: fallbackCode, message: String(error) };
};
