/**
 * 字节与字符串之间的转换工具
 *
 * WebView 里没有 Buffer，几个加密模块都要做 hex / base64 / UTF-8 互转，集中放在这里
 */

/**
 * 字符串按 UTF-8 编码
 * @param text - 原始字符串
 * @returns UTF-8 字节
 */
export const utf8ToBytes = (text: string): Uint8Array => new TextEncoder().encode(text);

/**
 * UTF-8 字节还原成字符串
 * @param bytes - UTF-8 字节
 * @returns 解码后的字符串
 */
export const bytesToUtf8 = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/**
 * 字节转十六进制
 * @param bytes - 原始字节
 * @param uppercase - 是否输出大写，与主进程 aesEncrypt 的 hex 输出保持一致
 * @returns 十六进制字符串
 */
export const bytesToHex = (bytes: Uint8Array, uppercase = true): string => {
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return uppercase ? hex.toUpperCase() : hex;
};

/**
 * 十六进制转字节
 * @param hex - 十六进制字符串，大小写均可
 * @returns 原始字节
 */
export const hexToBytes = (hex: string): Uint8Array => {
  if (hex.length % 2 !== 0) {
    throw new Error("十六进制字符串长度必须为偶数");
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) {
      throw new Error("十六进制字符串含非法字符");
    }
    bytes[i] = byte;
  }
  return bytes;
};

/**
 * 字节转 base64
 * @param bytes - 原始字节
 * @returns base64 字符串
 */
export const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
};

/**
 * base64 转字节
 * @param base64 - base64 字符串
 * @returns 原始字节
 */
export const base64ToBytes = (base64: string): Uint8Array => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

/**
 * 复制成以独立 ArrayBuffer 承载的字节
 *
 * Web Crypto 的参数类型是 Uint8Array<ArrayBuffer>，而 subarray 切出来的视图类型是
 * Uint8Array<ArrayBufferLike>，直接传会被类型系统拒绝
 * @param bytes - 原始字节
 * @returns 可直接交给 Web Crypto 的副本
 */
export const toBufferSource = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(bytes);

/**
 * 拼接多段字节
 * @param parts - 待拼接的字节数组
 * @returns 拼接结果
 */
export const concatBytes = (parts: Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.length;
  }
  return merged;
};

/**
 * 逐字节异或
 * @param left - 左侧字节
 * @param right - 右侧字节，长度需与左侧一致
 * @returns 异或结果
 */
export const xorBytes = (left: Uint8Array, right: Uint8Array): Uint8Array => {
  const result = new Uint8Array(left.length);
  for (let i = 0; i < left.length; i += 1) {
    result[i] = left[i] ^ right[i];
  }
  return result;
};
