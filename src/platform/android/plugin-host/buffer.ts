/**
 * 插件沙箱内的 Buffer 垫片
 *
 * WebView 里没有 Node 的 Buffer，而音源脚本大量依赖 `Buffer.from(..., "hex" | "base64")`、
 * `allocUnsafe`、`bufToString` 与 `writeUInt32BE` 等读写方法，这里给出一份同步且可结构化克隆的实现
 */

/** 垫片支持的字符串编码 */
export type PluginBufferEncoding =
  | "utf8"
  | "utf-8"
  | "hex"
  | "base64"
  | "base64url"
  | "latin1"
  | "binary"
  | "ascii"
  | "ucs2"
  | "ucs-2"
  | "utf16le"
  | "utf-16le";

/** Base64 字符表 */
const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/**
 * 把编码名归一为内部形式，未知编码直接抛错，避免脚本拿到错误的字节
 * @param encoding - 脚本传入的编码名
 * @returns 归一后的编码名
 */
const normalizeEncoding = (encoding?: string): PluginBufferEncoding => {
  if (!encoding) return "utf8";
  const value = encoding.toLowerCase() as PluginBufferEncoding;
  if (value === "utf8" || value === "utf-8") return "utf8";
  if (value === "hex") return "hex";
  if (value === "base64") return "base64";
  if (value === "base64url") return "base64url";
  if (value === "latin1" || value === "binary" || value === "ascii") return "latin1";
  if (value === "ucs2" || value === "ucs-2" || value === "utf16le" || value === "utf-16le") {
    return "utf16le";
  }
  throw new TypeError(`Unknown encoding: ${encoding}`);
};

/**
 * 无法识别的编码名按 utf8 处理，用于 toString 这类不该抛错的场景
 * @param encoding - 脚本传入的编码名
 * @returns 可用的编码名
 */
const toEncoding = (encoding?: string): PluginBufferEncoding => {
  try {
    return normalizeEncoding(encoding);
  } catch {
    return "utf8";
  }
};

/**
 * 把字节编码为 Base64 文本
 * @param bytes - 待编码字节
 * @param urlSafe - 是否输出 URL 安全字符集
 * @returns Base64 文本
 */
const bytesToBase64 = (bytes: Uint8Array, urlSafe = false): string => {
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const byte1 = bytes[index] ?? 0;
    const byte2 = bytes[index + 1];
    const byte3 = bytes[index + 2];
    out += BASE64_CHARS[byte1 >> 2];
    out += BASE64_CHARS[((byte1 & 0b11) << 4) | ((byte2 ?? 0) >> 4)];
    out += byte2 === undefined ? "=" : BASE64_CHARS[((byte2 & 0b1111) << 2) | ((byte3 ?? 0) >> 6)];
    out += byte3 === undefined ? "=" : BASE64_CHARS[byte3 & 0b111111];
  }
  if (urlSafe) return out.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return out;
};

/**
 * 把 Base64 文本解码为字节
 * @param text - Base64 文本
 * @param urlSafe - 是否接受 URL 安全字符集
 * @returns 解码后的字节
 */
const base64ToBytes = (text: string, urlSafe: boolean): Uint8Array => {
  const normalized = urlSafe ? text.replace(/-/g, "+").replace(/_/g, "/") : text;
  let source = normalized.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((source.length * 6) / 8));
  // 末尾不足 4 位的分组用 'A' 补齐，补齐位不会写入结果
  while (source.length % 4 !== 0) source += "A";
  let write = 0;
  for (let index = 0; index < source.length; index += 4) {
    const chunk =
      (BASE64_CHARS.indexOf(source[index]) << 18) |
      (BASE64_CHARS.indexOf(source[index + 1]) << 12) |
      (BASE64_CHARS.indexOf(source[index + 2]) << 6) |
      BASE64_CHARS.indexOf(source[index + 3]);
    if (write < out.length) out[write++] = (chunk >> 16) & 0xff;
    if (write < out.length) out[write++] = (chunk >> 8) & 0xff;
    if (write < out.length) out[write++] = chunk & 0xff;
  }
  return out;
};

/**
 * 把字节解码为文本
 * @param bytes - 待解码字节
 * @param encoding - 目标编码
 * @returns 文本
 */
const bytesToString = (bytes: Uint8Array, encoding: PluginBufferEncoding): string => {
  if (encoding === "hex") {
    let out = "";
    for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
    return out;
  }
  if (encoding === "base64") return bytesToBase64(bytes);
  if (encoding === "base64url") return bytesToBase64(bytes, true);
  if (encoding === "latin1") {
    let out = "";
    for (const byte of bytes) out += String.fromCharCode(byte);
    return out;
  }
  return new TextDecoder(encoding === "utf16le" ? "utf-16le" : "utf-8").decode(bytes);
};

/**
 * 把文本编码为字节
 * @param text - 待编码文本
 * @param encoding - 源编码
 * @returns 字节
 */
const stringToBytes = (text: string, encoding: PluginBufferEncoding): Uint8Array => {
  if (encoding === "hex") {
    const length = Math.floor(text.length / 2);
    // 奇数长度的十六进制串末尾半个字节按 0 补齐，与 Node 行为一致
    const out = new Uint8Array(Math.ceil(text.length / 2));
    for (let index = 0; index < length; index += 1) {
      out[index] = parseInt(text.slice(index * 2, index * 2 + 2), 16);
    }
    return out;
  }
  if (encoding === "base64") return base64ToBytes(text, false);
  if (encoding === "base64url") return base64ToBytes(text, true);
  if (encoding === "latin1") {
    const out = new Uint8Array(text.length);
    for (let index = 0; index < text.length; index += 1) out[index] = text.charCodeAt(index) & 0xff;
    return out;
  }
  if (encoding === "utf16le") {
    const out = new Uint8Array(text.length * 2);
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      out[index * 2] = code & 0xff;
      out[index * 2 + 1] = (code >> 8) & 0xff;
    }
    return out;
  }
  return new TextEncoder().encode(text);
};

/**
 * 构造 Buffer 垫片
 * @param source - 字节来源，可为长度、视图或 ArrayBuffer
 * @returns 垫片实例
 */
const createBuffer = (source: number | ArrayBufferLike | ArrayBufferView): PluginBuffer => {
  if (typeof source === "number") return new PluginBuffer(new Uint8Array(source));
  if (source instanceof Uint8Array) return new PluginBuffer(source);
  if (typeof ArrayBuffer !== "undefined" && source instanceof ArrayBuffer) {
    return new PluginBuffer(new Uint8Array(source));
  }
  const view = source as ArrayBufferView;
  return new PluginBuffer(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
};

/**
 * Buffer 垫片实例
 *
 * 继承 Uint8Array 以保持与 `instanceof Uint8Array` 判断和结构化克隆的兼容，
 * 只补齐脚本实际用到的编码转换与整数读写
 */
export class PluginBuffer extends Uint8Array {
  /**
   * 按编码输出字符串
   * @param encoding - 输出编码，未知编码按 utf8 处理
   * @param start - 起始字节偏移
   * @param end - 结束字节偏移
   * @returns 编码后的文本
   */
  toString(encoding?: string, start?: number, end?: number): string {
    const bytes =
      start === undefined && end === undefined
        ? this
        : new Uint8Array(this.buffer, this.byteOffset + (start ?? 0), this.length);
    return bytesToString(bytes, toEncoding(encoding));
  }

  /**
   * 复制区间到新的垫片
   * @param start - 起始偏移，负数从末尾计算
   * @param end - 结束偏移，负数从末尾计算
   * @returns 新的垫片
   */
  slice(start?: number, end?: number): PluginBuffer {
    const from = start === undefined ? 0 : start < 0 ? Math.max(this.length + start, 0) : start;
    const to = end === undefined ? this.length : end < 0 ? Math.max(this.length + end, 0) : end;
    const length = Math.max(Math.min(to, this.length) - Math.min(from, this.length), 0);
    return new PluginBuffer(new Uint8Array(this.buffer, this.byteOffset + from, length));
  }

  /**
   * 共享底层内存的视图
   * @param begin - 起始偏移
   * @param end - 结束偏移
   * @returns 视图垫片
   */
  subarray(begin?: number, end?: number): PluginBuffer {
    const from = begin === undefined ? 0 : begin < 0 ? Math.max(this.length + begin, 0) : begin;
    const to = end === undefined ? this.length : end < 0 ? Math.max(this.length + end, 0) : end;
    const view = Uint8Array.prototype.subarray.call(this, from, to) as Uint8Array;
    return new PluginBuffer(view.buffer as ArrayBuffer, view.byteOffset, view.byteLength);
  }

  /**
   * 写入字符串
   * @param text - 待写入文本
   * @param offset - 起始偏移
   * @param length - 最多写入的字节数
   * @param encoding - 源编码
   * @returns 实际写入的字节数
   */
  write(text: string, offset = 0, length?: number, encoding?: string): number {
    const bytes = stringToBytes(text, normalizeEncoding(encoding));
    const size = length === undefined ? bytes.length : Math.min(length, bytes.length);
    const writable = Math.min(size, this.length - offset);
    this.set(writable > 0 ? bytes.subarray(0, writable) : new Uint8Array(0), offset);
    return Math.max(writable, 0);
  }

  /**
   * 写入无符号 8 位整数
   * @param value - 写入值
   * @param offset - 字节偏移
   * @returns 下一个可写偏移
   */
  writeUInt8(value: number, offset = 0): number {
    this[offset] = value & 0xff;
    return offset + 1;
  }

  /**
   * 写入小端 16 位整数
   * @param value - 写入值
   * @param offset - 字节偏移
   * @returns 下一个可写偏移
   */
  writeUInt16LE(value: number, offset = 0): number {
    this[offset] = value & 0xff;
    this[offset + 1] = (value >>> 8) & 0xff;
    return offset + 2;
  }

  /**
   * 写入大端 16 位整数
   * @param value - 写入值
   * @param offset - 字节偏移
   * @returns 下一个可写偏移
   */
  writeUInt16BE(value: number, offset = 0): number {
    this[offset] = (value >>> 8) & 0xff;
    this[offset + 1] = value & 0xff;
    return offset + 2;
  }

  /**
   * 写入小端 32 位整数
   * @param value - 写入值
   * @param offset - 字节偏移
   * @returns 下一个可写偏移
   */
  writeUInt32LE(value: number, offset = 0): number {
    for (let index = 0; index < 4; index += 1)
      this[offset + index] = (value >>> (index * 8)) & 0xff;
    return offset + 4;
  }

  /**
   * 写入大端 32 位整数
   * @param value - 写入值
   * @param offset - 字节偏移
   * @returns 下一个可写偏移
   */
  writeUInt32BE(value: number, offset = 0): number {
    for (let index = 0; index < 4; index += 1) {
      this[offset + index] = (value >>> ((3 - index) * 8)) & 0xff;
    }
    return offset + 4;
  }

  /**
   * 读取无符号 8 位整数
   * @param offset - 字节偏移
   * @returns 读到的值
   */
  readUInt8(offset = 0): number {
    return this[offset] ?? 0;
  }

  /**
   * 读取小端 16 位整数
   * @param offset - 字节偏移
   * @returns 读到的值
   */
  readUInt16LE(offset = 0): number {
    return ((this[offset + 1] ?? 0) << 8) | (this[offset] ?? 0);
  }

  /**
   * 读取大端 16 位整数
   * @param offset - 字节偏移
   * @returns 读到的值
   */
  readUInt16BE(offset = 0): number {
    return ((this[offset] ?? 0) << 8) | (this[offset + 1] ?? 0);
  }

  /**
   * 读取小端 32 位整数
   * @param offset - 字节偏移
   * @returns 读到的值
   */
  readUInt32LE(offset = 0): number {
    return (
      (((this[offset + 3] ?? 0) << 24) |
        ((this[offset + 2] ?? 0) << 16) |
        ((this[offset + 1] ?? 0) << 8) |
        (this[offset] ?? 0)) >>>
      0
    );
  }

  /**
   * 读取大端 32 位整数
   * @param offset - 字节偏移
   * @returns 读到的值
   */
  readUInt32BE(offset = 0): number {
    return (
      (((this[offset] ?? 0) << 24) |
        ((this[offset + 1] ?? 0) << 16) |
        ((this[offset + 2] ?? 0) << 8) |
        (this[offset + 3] ?? 0)) >>>
      0
    );
  }

  /**
   * 判断两个垫片内容是否相同
   * @param other - 对比对象
   * @returns 内容一致时为 true
   */
  equals(other: Uint8Array): boolean {
    if (this.length !== other.length) return false;
    for (let index = 0; index < this.length; index += 1) {
      if (this[index] !== other[index]) return false;
    }
    return true;
  }

  /**
   * 把内容复制到目标缓冲
   * @param target - 目标缓冲
   * @param targetStart - 目标起始偏移
   * @param sourceStart - 源起始偏移
   * @param sourceEnd - 源结束偏移
   * @returns 复制的字节数
   */
  copy(target: Uint8Array, targetStart = 0, sourceStart = 0, sourceEnd = this.length): number {
    const end = Math.min(sourceEnd, this.length);
    const range = this.subarray(sourceStart, end);
    const writable = Math.min(range.length, Math.max(target.length - targetStart, 0));
    target.set(writable > 0 ? range.subarray(0, writable) : new Uint8Array(0), targetStart);
    return Math.max(writable, 0);
  }

  /** 转成可 JSON 序列化的形状，与 Node 的 Buffer#toJSON 一致 */
  toJSON(): { type: "Buffer"; data: number[] } {
    return { type: "Buffer", data: Array.from(this) };
  }
}

/** 注入脚本的 Buffer 对象，覆盖 Node Buffer 的常用静态方法 */
export const bufferApi = {
  /**
   * 由字符串或字节构造缓冲
   * @param input - 字符串、字节数组、ArrayBuffer 或普通数字数组
   * @param encoding - 字符串编码，未知编码直接抛错
   * @returns 缓冲
   */
  from(input: string | ArrayLike<number> | ArrayBufferLike, encoding?: string): PluginBuffer {
    if (typeof input === "string")
      return new PluginBuffer(stringToBytes(input, normalizeEncoding(encoding)));
    return createBuffer(input as ArrayBufferLike | ArrayBufferView);
  },

  /**
   * 分配零填充缓冲
   * @param size - 字节数
   * @param fill - 填充值
   * @param encoding - 填充值为字符串时的编码
   * @returns 缓冲
   */
  alloc(size: number, fill?: number | string, encoding?: string): PluginBuffer {
    const out = new PluginBuffer(new Uint8Array(size));
    if (fill === undefined) return out;
    if (typeof fill === "number") {
      out.fill(fill & 0xff);
      return out;
    }
    const bytes = stringToBytes(fill, normalizeEncoding(encoding));
    for (let index = 0; index < out.length; index += 1) out[index] = bytes[index % bytes.length];
    return out;
  },

  /**
   * 分配未初始化的缓冲
   * @param size - 字节数
   * @returns 缓冲
   */
  allocUnsafe(size: number): PluginBuffer {
    return new PluginBuffer(new Uint8Array(size));
  },

  /**
   * 分配未初始化的慢速缓冲，与 allocUnsafe 等价
   * @param size - 字节数
   * @returns 缓冲
   */
  allocUnsafeSlow(size: number): PluginBuffer {
    return new PluginBuffer(new Uint8Array(size));
  },

  /**
   * 判断是否为缓冲垫片
   * @param value - 待判断值
   * @returns 是垫片时为 true
   */
  isBuffer(value: unknown): boolean {
    return value instanceof PluginBuffer;
  },

  /**
   * 拼接多个缓冲
   * @param list - 缓冲列表
   * @param totalLength - 结果长度，缺省按各项长度求和
   * @returns 拼接结果
   */
  concat(list: readonly Uint8Array[], totalLength?: number): PluginBuffer {
    const total = totalLength ?? list.reduce((sum, item) => sum + item.byteLength, 0);
    const out = new PluginBuffer(new Uint8Array(total));
    let offset = 0;
    for (const item of list) {
      if (offset >= total) break;
      const piece = item.byteLength > total - offset ? item.subarray(0, total - offset) : item;
      out.set(piece, offset);
      offset += piece.byteLength;
    }
    return out;
  },

  /**
   * 计算字符串按指定编码的字节数
   * @param text - 文本
   * @param encoding - 编码
   * @returns 字节数
   */
  byteLength(text: string, encoding?: string): number {
    return stringToBytes(text, toEncoding(encoding)).length;
  },

  /**
   * 判断是否为合法的 UTF-8 文本
   * @param value - 待判断字节
   * @returns 合法时为 true
   */
  isUtf8(value: Uint8Array): boolean {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(value);
      return true;
    } catch {
      return false;
    }
  },
};

/** 垫片实例类型，供内部模块标注返回值 */
export type BufferLike = PluginBuffer;
