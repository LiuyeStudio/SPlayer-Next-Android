/**
 * 插件沙箱内的压缩与解压
 *
 * WebView 提供了 `DecompressionStream` / `CompressionStream`，但它们是异步流式 API，
 * 而脚本侧的 `splayer.utils.zlib.*` 必须同步返回 Buffer，因此这里给出纯 JS 的
 * DEFLATE 解压（RFC1951）与只做存储块的压缩，容器格式覆盖 zlib（RFC1950）与 gzip（RFC1952）
 */

import { PluginBuffer } from "./buffer";

/** DEFLATE 最大码长 */
const MAX_CODE_BITS = 15;

/** 单次存储块能承载的最大字节数 */
const STORED_BLOCK_MAX = 0xffff;

/** 码长表字母顺序，对应 RFC1951 3.2.7 */
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** 长度码 257–285 的基准值 */
const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
];

/** 长度码的附加位数 */
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];

/** 距离码的基准值 */
const DISTANCE_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577,
];

/** 距离码的附加位数 */
const DISTANCE_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];

/** 规范哈夫曼表 */
interface HuffmanTable {
  /** 每个码长的码字数量 */
  counts: Uint16Array;
  /** 按码长排序后的符号表 */
  symbols: Uint16Array;
}

/**
 * 由码长构造规范哈夫曼表
 * @param lengths - 各符号的码长，0 表示未使用
 * @returns 解码表
 */
const buildHuffman = (lengths: Uint8Array | number[]): HuffmanTable => {
  const counts = new Uint16Array(MAX_CODE_BITS + 1);
  for (const length of lengths) counts[length] += 1;
  counts[0] = 0;
  const offsets = new Uint16Array(MAX_CODE_BITS + 2);
  for (let bits = 1; bits <= MAX_CODE_BITS; bits += 1) {
    offsets[bits + 1] = offsets[bits] + counts[bits];
  }
  const symbols = new Uint16Array(lengths.length);
  for (let symbol = 0; symbol < lengths.length; symbol += 1) {
    const length = lengths[symbol];
    if (length) symbols[offsets[length]++] = symbol;
  }
  return { counts, symbols };
};

/** 位读取器，按 DEFLATE 的小端位序取位 */
class BitReader {
  private readonly bytes: Uint8Array;

  private position = 0;

  /**
   * @param bytes - 待解码字节
   */
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  /**
   * 读取指定数量的低位
   * @param count - 位数
   * @returns 读到的值
   */
  readBits(count: number): number {
    let value = 0;
    for (let index = 0; index < count; index += 1) {
      const byte = this.bytes[this.position >> 3] ?? 0;
      value |= ((byte >> (this.position & 7)) & 1) << index;
      this.position += 1;
    }
    return value;
  }

  /** 丢弃当前字节剩余的位 */
  alignToByte(): void {
    this.position = (this.position + 7) & ~7;
  }

  /**
   * 读取指定字节数
   * @param count - 字节数
   * @returns 字节视图
   */
  readBytes(count: number): Uint8Array {
    const start = this.position >> 3;
    this.position += count * 8;
    return this.bytes.subarray(start, start + count);
  }

  /**
   * 按哈夫曼表解出一个符号
   * @param table - 解码表
   * @returns 符号值
   */
  decode(table: HuffmanTable): number {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let length = 1; length <= MAX_CODE_BITS; length += 1) {
      code |= this.readBits(1);
      const count = table.counts[length];
      if (code - first < count) return table.symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error("Invalid DEFLATE stream: bad huffman code");
  }
}

/** 动态增长的输出缓冲 */
class OutputBuffer {
  private data = new Uint8Array(1024);

  private length = 0;

  /**
   * 追加一个字节
   * @param byte - 字节值
   */
  push(byte: number): void {
    if (this.length === this.data.length) {
      const grown = new Uint8Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    this.data[this.length] = byte;
    this.length += 1;
  }

  /**
   * 回退指定距离并复制若干字节，用于 LZ77 回溯引用
   * @param distance - 回溯距离
   * @param count - 复制字节数
   */
  copyBack(distance: number, count: number): void {
    if (distance > this.length) throw new Error("Invalid DEFLATE stream: distance too far back");
    const start = this.length - distance;
    for (let index = 0; index < count; index += 1) this.push(this.data[start + index]);
  }

  /** 取出结果 */
  toBytes(): PluginBuffer {
    return new PluginBuffer(this.data.subarray(0, this.length));
  }
}

/** 固定哈夫曼的码长 */
const fixedTables = (() => {
  const literal = new Uint8Array(288);
  literal.fill(8, 0, 144);
  literal.fill(9, 144, 256);
  literal.fill(7, 256, 280);
  literal.fill(8, 280, 288);
  const distance = new Uint8Array(30).fill(5);
  return { literal: buildHuffman(literal), distance: buildHuffman(distance) };
})();

/**
 * 解压一段原始 DEFLATE 数据
 * @param bytes - 原始 DEFLATE 字节
 * @returns 解压结果
 */
const inflateRaw = (bytes: Uint8Array): PluginBuffer => {
  const reader = new BitReader(bytes);
  const output = new OutputBuffer();
  let final = 0;
  while (!final) {
    final = reader.readBits(1);
    const type = reader.readBits(2);
    if (type === 0) {
      reader.alignToByte();
      const header = reader.readBytes(4);
      const length = (header[0] ?? 0) | ((header[1] ?? 0) << 8);
      const complement = (header[2] ?? 0) | ((header[3] ?? 0) << 8);
      if ((length ^ 0xffff) !== complement) {
        throw new Error("Invalid DEFLATE stream: stored block length mismatch");
      }
      for (const byte of reader.readBytes(length)) output.push(byte);
      continue;
    }
    if (type === 3) throw new Error("Invalid DEFLATE stream: reserved block type");
    let literalTable: HuffmanTable;
    let distanceTable: HuffmanTable;
    if (type === 1) {
      literalTable = fixedTables.literal;
      distanceTable = fixedTables.distance;
    } else {
      const literalCount = reader.readBits(5) + 257;
      const distanceCount = reader.readBits(5) + 1;
      const codeLengthCount = reader.readBits(4) + 4;
      const codeLengths = new Uint8Array(19);
      for (let index = 0; index < codeLengthCount; index += 1) {
        codeLengths[CODE_LENGTH_ORDER[index]] = reader.readBits(3);
      }
      const codeLengthTable = buildHuffman(codeLengths);
      const lengths = new Uint8Array(literalCount + distanceCount);
      let cursor = 0;
      while (cursor < lengths.length) {
        const symbol = reader.decode(codeLengthTable);
        if (symbol < 16) {
          lengths[cursor] = symbol;
          cursor += 1;
        } else if (symbol === 16) {
          if (cursor === 0) throw new Error("Invalid DEFLATE stream: repeat without previous");
          const previous = lengths[cursor - 1];
          const repeat = 3 + reader.readBits(2);
          for (let index = 0; index < repeat; index += 1) lengths[cursor++] = previous;
        } else if (symbol === 17) {
          cursor += 3 + reader.readBits(3);
        } else {
          cursor += 11 + reader.readBits(7);
        }
      }
      if (cursor !== lengths.length) throw new Error("Invalid DEFLATE stream: length overflow");
      literalTable = buildHuffman(lengths.subarray(0, literalCount));
      distanceTable = buildHuffman(lengths.subarray(literalCount));
    }

    for (;;) {
      const symbol = reader.decode(literalTable);
      if (symbol < 256) {
        output.push(symbol);
        continue;
      }
      if (symbol === 256) break;
      const lengthIndex = symbol - 257;
      if (lengthIndex >= LENGTH_BASE.length)
        throw new Error("Invalid DEFLATE stream: bad length code");
      const length = LENGTH_BASE[lengthIndex] + reader.readBits(LENGTH_EXTRA[lengthIndex]);
      const distanceSymbol = reader.decode(distanceTable);
      if (distanceSymbol >= DISTANCE_BASE.length) {
        throw new Error("Invalid DEFLATE stream: bad distance code");
      }
      const distance =
        DISTANCE_BASE[distanceSymbol] + reader.readBits(DISTANCE_EXTRA[distanceSymbol]);
      output.copyBack(distance, length);
    }
  }
  return output.toBytes();
};

/**
 * 计算 CRC32 校验值
 * @param bytes - 待校验字节
 * @returns CRC32 值
 */
const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
};

/**
 * 计算 Adler-32 校验值
 * @param bytes - 待校验字节
 * @returns Adler-32 值
 */
const adler32 = (bytes: Uint8Array): number => {
  let low = 1;
  let high = 0;
  for (const byte of bytes) {
    low = (low + byte) % 65521;
    high = (high + low) % 65521;
  }
  return ((high << 16) | low) >>> 0;
};

/**
 * 生成只含存储块的 DEFLATE 数据
 * @param input - 原始字节
 * @returns DEFLATE 数据
 */
const storedDeflate = (input: Uint8Array): Uint8Array => {
  const blockCount = Math.max(Math.ceil(input.length / STORED_BLOCK_MAX), 1);
  const out = new Uint8Array(input.length + blockCount * 5);
  let read = 0;
  let write = 0;
  for (let block = 0; block < blockCount; block += 1) {
    const size = Math.min(STORED_BLOCK_MAX, input.length - read);
    const isLast = block === blockCount - 1 ? 1 : 0;
    out[write++] = isLast;
    out[write++] = size & 0xff;
    out[write++] = (size >> 8) & 0xff;
    out[write++] = ~size & 0xff;
    out[write++] = (~size >> 8) & 0xff;
    out.set(input.subarray(read, read + size), write);
    write += size;
    read += size;
  }
  return out.subarray(0, write);
};

/**
 * 解压 zlib 格式数据
 * @param input - zlib 数据
 * @returns 解压结果
 */
export const inflate = (input: string | ArrayBufferLike | ArrayBufferView): PluginBuffer => {
  const bytes = toBytes(input);
  if (bytes.length < 2) throw new Error("Invalid zlib data: too short");
  const compressionMethod = bytes[0] & 0x0f;
  const flags = bytes[1];
  if (compressionMethod !== 8) throw new Error("Invalid zlib data: unknown compression method");
  if ((bytes[0] * 256 + flags) % 31 !== 0) throw new Error("Invalid zlib data: bad header check");
  if (flags & 0x20) throw new Error("Unsupported zlib data: preset dictionary");
  const out = inflateRaw(bytes.subarray(2));
  const expected = adler32(out);
  const tail = bytes.subarray(bytes.length - 4);
  const actual =
    (((tail[0] ?? 0) << 24) | ((tail[1] ?? 0) << 16) | ((tail[2] ?? 0) << 8) | (tail[3] ?? 0)) >>>
    0;
  if (bytes.length >= 6 && expected !== actual) {
    throw new Error("Invalid zlib data: adler32 mismatch");
  }
  return out;
};

/**
 * 解压 gzip 格式数据
 * @param input - gzip 数据
 * @returns 解压结果
 */
export const gunzip = (input: string | ArrayBufferLike | ArrayBufferView): PluginBuffer => {
  const bytes = toBytes(input);
  if (bytes.length < 18 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    throw new Error("Invalid gzip data: bad magic");
  }
  if (bytes[2] !== 8) throw new Error("Invalid gzip data: unknown compression method");
  const flags = bytes[3];
  let offset = 10;
  if (flags & 0x04) offset += 2 + ((bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8));
  if (flags & 0x08) while (offset < bytes.length && bytes[offset] !== 0) offset += 1;
  if (flags & 0x08) offset += 1;
  if (flags & 0x10) while (offset < bytes.length && bytes[offset] !== 0) offset += 1;
  if (flags & 0x10) offset += 1;
  if (flags & 0x02) offset += 2;
  return inflateRaw(bytes.subarray(offset, bytes.length - 8));
};

/**
 * 按 zlib 格式压缩，只输出存储块
 *
 * 存储块不与原文做匹配，体积略大于原数据，但保证任何解压器都能还原，
 * 音源脚本只用它给接口请求体做一次包装
 * @param input - 原始数据
 * @returns zlib 数据
 */
export const deflate = (input: string | ArrayBufferLike | ArrayBufferView): PluginBuffer => {
  const bytes = toBytes(input);
  const body = storedDeflate(bytes);
  const out = new PluginBuffer(new Uint8Array(body.length + 6));
  out[0] = 0x78;
  out[1] = 0x9c;
  out.set(body, 2);
  const checksum = adler32(bytes);
  out.set(
    [checksum >>> 24, (checksum >>> 16) & 0xff, (checksum >>> 8) & 0xff, checksum & 0xff],
    body.length + 2,
  );
  return out;
};

/**
 * 按 gzip 格式压缩，只输出存储块
 * @param input - 原始数据
 * @returns gzip 数据
 */
export const gzip = (input: string | ArrayBufferLike | ArrayBufferView): PluginBuffer => {
  const bytes = toBytes(input);
  const body = storedDeflate(bytes);
  const out = new PluginBuffer(new Uint8Array(body.length + 18));
  out.set([0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0, 0, 0xff], 0);
  out.set(body, 10);
  const checksum = crc32(bytes);
  const offset = 10 + body.length;
  out.set(
    [
      checksum & 0xff,
      (checksum >>> 8) & 0xff,
      (checksum >>> 16) & 0xff,
      (checksum >>> 24) & 0xff,
      bytes.length & 0xff,
      (bytes.length >>> 8) & 0xff,
      (bytes.length >>> 16) & 0xff,
      (bytes.length >>> 24) & 0xff,
    ],
    offset,
  );
  return out;
};

/**
 * 把字符串或字节统一为字节
 * @param input - 字符串、字节数组或 ArrayBuffer
 * @returns 字节视图
 */
const toBytes = (input: string | ArrayBufferLike | ArrayBufferView): Uint8Array => {
  if (typeof input === "string") return new TextEncoder().encode(input);
  if (input instanceof Uint8Array) return input;
  if (typeof ArrayBuffer !== "undefined" && input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  const view = input as ArrayBufferView;
  return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
};
