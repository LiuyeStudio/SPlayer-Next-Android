/**
 * 插件沙箱内的哈希与加密
 *
 * WebCrypto 只提供 SHA-1 / SHA-256 / AES-CBC，拿不到 md5、同步返回值与 RSA 私钥运算，
 * 而音源脚本（如酷狗、QQ 的签名接口）全部依赖同步 API，因此这里给出纯 JS 实现：
 * 哈希与对称加密按 Node `crypto` 的语义同步返回 Buffer，RSA 只做公钥加密
 */

import { PluginBuffer } from "./buffer";

/** 哈希算法名 */
export type HashAlgorithm = "md5" | "sha1" | "sha256";

/** 32 位循环左移 */
const rotl = (value: number, bits: number): number => (value << bits) | (value >>> (32 - bits));

/** 32 位循环右移 */
const rotr = (value: number, bits: number): number => (value >>> bits) | (value << (32 - bits));

/**
 * 把字符串或字节统一为字节
 * @param input - 字符串、字节数组或 ArrayBuffer
 * @returns 字节视图
 */
const toBytes = (input: string | ArrayBufferLike | ArrayBufferView): Uint8Array => {
  if (typeof input === "string") return new TextEncoder().encode(input);
  if (input instanceof Uint8Array) return input;
  if (typeof ArrayBuffer !== "undefined" && input instanceof ArrayBuffer)
    return new Uint8Array(input);
  const view = input as ArrayBufferView;
  return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
};

/**
 * 把字节编码为小写十六进制字符串
 * @param bytes - 待编码字节
 * @returns 十六进制字符串
 */
const toHex = (bytes: Uint8Array): string => {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
};

/** MD5 每轮的加常数，取自 `floor(abs(sin(i + 1)) * 2^32)` */
const MD5_K = Uint32Array.from({ length: 64 }, (_item, index) =>
  Math.floor(Math.abs(Math.sin(index + 1)) * 0x100000000),
);

/** MD5 每轮的移位数 */
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14,
  20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6,
  10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

/**
 * 计算 MD5 摘要
 * @param input - 待摘要数据
 * @returns 16 字节摘要
 */
const md5Digest = (input: Uint8Array): Uint8Array => {
  const bitLength = input.length * 8;
  const paddedLength = (((input.length + 8) >> 6) + 1) << 6;
  const buffer = new Uint8Array(paddedLength);
  buffer.set(input);
  buffer[input.length] = 0x80;
  const view = new DataView(buffer.buffer);
  view.setUint32(paddedLength - 8, bitLength >>> 0, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x100000000), true);

  let stateA = 0x67452301;
  let stateB = 0xefcdab89;
  let stateC = 0x98badcfe;
  let stateD = 0x10325476;
  const words = new Uint32Array(16);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(offset + index * 4, true);
    }
    let a = stateA;
    let b = stateB;
    let c = stateC;
    let d = stateD;
    for (let index = 0; index < 64; index += 1) {
      let mix: number;
      let word: number;
      if (index < 16) {
        mix = (b & c) | (~b & d);
        word = index;
      } else if (index < 32) {
        mix = (d & b) | (~d & c);
        word = (5 * index + 1) % 16;
      } else if (index < 48) {
        mix = b ^ c ^ d;
        word = (3 * index + 5) % 16;
      } else {
        mix = c ^ (b | ~d);
        word = (7 * index) % 16;
      }
      const sum = (a + mix + MD5_K[index] + words[word]) | 0;
      const rotated = (sum << MD5_S[index]) | (sum >>> (32 - MD5_S[index]));
      a = d;
      d = c;
      c = b;
      b = (b + rotated) | 0;
    }
    stateA = (stateA + a) | 0;
    stateB = (stateB + b) | 0;
    stateC = (stateC + c) | 0;
    stateD = (stateD + d) | 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, stateA, true);
  outView.setUint32(4, stateB, true);
  outView.setUint32(8, stateC, true);
  outView.setUint32(12, stateD, true);
  return out;
};

/**
 * 计算 SHA-1 摘要
 * @param input - 待摘要数据
 * @returns 20 字节摘要
 */
const sha1Digest = (input: Uint8Array): Uint8Array => {
  const bitLength = input.length * 8;
  const paddedLength = (((input.length + 8) >> 6) + 1) << 6;
  const buffer = new Uint8Array(paddedLength);
  buffer.set(input);
  buffer[input.length] = 0x80;
  const view = new DataView(buffer.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000));
  view.setUint32(paddedLength - 4, bitLength >>> 0);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const words = new Uint32Array(80);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(offset + index * 4);
    }
    for (let index = 16; index < 80; index += 1) {
      words[index] = rotl(
        words[index - 3] ^ words[index - 8] ^ words[index - 14] ^ words[index - 16],
        1,
      );
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let index = 0; index < 80; index += 1) {
      let mix: number;
      let constant: number;
      if (index < 20) {
        mix = (b & c) | (~b & d);
        constant = 0x5a827999;
      } else if (index < 40) {
        mix = b ^ c ^ d;
        constant = 0x6ed9eba1;
      } else if (index < 60) {
        mix = (b & c) | (b & d) | (c & d);
        constant = 0x8f1bbcdc;
      } else {
        mix = b ^ c ^ d;
        constant = 0xca62c1d6;
      }
      const temp = (rotl(a, 5) + mix + e + constant + words[index]) | 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = temp;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }

  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0);
  outView.setUint32(4, h1);
  outView.setUint32(8, h2);
  outView.setUint32(12, h3);
  outView.setUint32(16, h4);
  return out;
};

/** SHA-256 每轮的加常数，取前 64 个素数立方根的小数部分 */
const SHA256_K = Uint32Array.from([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/**
 * 计算 SHA-256 摘要
 * @param input - 待摘要数据
 * @returns 32 字节摘要
 */
const sha256Digest = (input: Uint8Array): Uint8Array => {
  const bitLength = input.length * 8;
  const paddedLength = (((input.length + 8) >> 6) + 1) << 6;
  const buffer = new Uint8Array(paddedLength);
  buffer.set(input);
  buffer[input.length] = 0x80;
  const view = new DataView(buffer.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000));
  view.setUint32(paddedLength - 4, bitLength >>> 0);

  const state = Uint32Array.from([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const words = new Uint32Array(64);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(offset + index * 4);
    }
    for (let index = 16; index < 64; index += 1) {
      const prev15 = words[index - 15];
      const prev2 = words[index - 2];
      const s0 = rotr(prev15, 7) ^ rotr(prev15, 18) ^ (prev15 >>> 3);
      const s1 = rotr(prev2, 17) ^ rotr(prev2, 19) ^ (prev2 >>> 10);
      words[index] = (words[index - 16] + s0 + words[index - 7] + s1) | 0;
    }
    let a = state[0];
    let b = state[1];
    let c = state[2];
    let d = state[3];
    let e = state[4];
    let f = state[5];
    let g = state[6];
    let h = state[7];
    for (let index = 0; index < 64; index += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const choose = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + choose + SHA256_K[index] + words[index]) | 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + majority) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    state[0] = (state[0] + a) | 0;
    state[1] = (state[1] + b) | 0;
    state[2] = (state[2] + c) | 0;
    state[3] = (state[3] + d) | 0;
    state[4] = (state[4] + e) | 0;
    state[5] = (state[5] + f) | 0;
    state[6] = (state[6] + g) | 0;
    state[7] = (state[7] + h) | 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let index = 0; index < 8; index += 1) outView.setUint32(index * 4, state[index]);
  return out;
};

/**
 * 按算法名求摘要
 * @param algorithm - 哈希算法
 * @param input - 待摘要数据
 * @returns 摘要字节
 */
const digest = (algorithm: HashAlgorithm, input: Uint8Array): Uint8Array => {
  if (algorithm === "md5") return md5Digest(input);
  if (algorithm === "sha1") return sha1Digest(input);
  if (algorithm === "sha256") return sha256Digest(input);
  throw new TypeError(`Unsupported hash algorithm: ${String(algorithm)}`);
};

/**
 * 归一哈希算法名，兼容 `SHA-256` / `sha-1` 这类写法
 * @param name - 脚本传入的算法名
 * @returns 归一后的算法名
 */
const normalizeHashName = (name: string): HashAlgorithm => {
  const value = name.toLowerCase().replace(/-/g, "");
  if (value === "md5") return "md5";
  if (value === "sha1") return "sha1";
  if (value === "sha256") return "sha256";
  throw new TypeError(`Unsupported hash algorithm: ${name}`);
};

/**
 * 计算 MD5 摘要并输出十六进制
 * @param input - 待摘要数据
 * @returns 32 位十六进制字符串
 */
export const md5 = (input: string | ArrayBufferLike | ArrayBufferView): string =>
  toHex(md5Digest(toBytes(input)));

/**
 * 计算 SHA-1 摘要并输出十六进制
 * @param input - 待摘要数据
 * @returns 40 位十六进制字符串
 */
export const sha1 = (input: string | ArrayBufferLike | ArrayBufferView): string =>
  toHex(sha1Digest(toBytes(input)));

/**
 * 计算 SHA-256 摘要并输出十六进制
 * @param input - 待摘要数据
 * @returns 64 位十六进制字符串
 */
export const sha256 = (input: string | ArrayBufferLike | ArrayBufferView): string =>
  toHex(sha256Digest(toBytes(input)));

/**
 * 计算 HMAC 摘要并输出十六进制
 * @param algorithm - 哈希算法
 * @param key - 密钥
 * @param input - 待签名数据
 * @returns 十六进制摘要
 */
export const hmac = (
  algorithm: string,
  key: string | ArrayBufferLike | ArrayBufferView,
  input: string | ArrayBufferLike | ArrayBufferView,
): string => {
  const name = normalizeHashName(algorithm);
  const blockSize = 64;
  let keyBytes = toBytes(key);
  if (keyBytes.length > blockSize) keyBytes = digest(name, keyBytes);
  const padded = new Uint8Array(blockSize);
  padded.set(keyBytes);
  const inner = new Uint8Array(blockSize);
  const outer = new Uint8Array(blockSize);
  for (let index = 0; index < blockSize; index += 1) {
    inner[index] = padded[index] ^ 0x36;
    outer[index] = padded[index] ^ 0x5c;
  }
  const message = toBytes(input);
  const innerDigest = digest(name, concatBytes([inner, message]));
  return toHex(digest(name, concatBytes([outer, innerDigest])));
};

/**
 * 拼接字节
 * @param parts - 待拼接字节
 * @returns 拼接结果
 */
const concatBytes = (parts: Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, item) => sum + item.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

/**
 * 生成随机字节
 * @param size - 字节数
 * @returns 随机字节缓冲
 */
export const randomBytes = (size: number): PluginBuffer => {
  const length = Math.max(Math.floor(size), 0);
  const out = new PluginBuffer(new Uint8Array(length));
  for (let offset = 0; offset < length; offset += 65536) {
    crypto.getRandomValues(out.subarray(offset, Math.min(offset + 65536, length)));
  }
  return out;
};

/** AES 的 S 盒 */
const SBOX = Uint8Array.from([
  0x63, 0x7c, 0x77, 0x7b, 0xf2, 0x6b, 0x6f, 0xc5, 0x30, 0x01, 0x67, 0x2b, 0xfe, 0xd7, 0xab, 0x76,
  0xca, 0x82, 0xc9, 0x7d, 0xfa, 0x59, 0x47, 0xf0, 0xad, 0xd4, 0xa2, 0xaf, 0x9c, 0xa4, 0x72, 0xc0,
  0xb7, 0xfd, 0x93, 0x26, 0x36, 0x3f, 0xf7, 0xcc, 0x34, 0xa5, 0xe5, 0xf1, 0x71, 0xd8, 0x31, 0x15,
  0x04, 0xc7, 0x23, 0xc3, 0x18, 0x96, 0x05, 0x9a, 0x07, 0x12, 0x80, 0xe2, 0xeb, 0x27, 0xb2, 0x75,
  0x09, 0x83, 0x2c, 0x1a, 0x1b, 0x6e, 0x5a, 0xa0, 0x52, 0x3b, 0xd6, 0xb3, 0x29, 0xe3, 0x2f, 0x84,
  0x53, 0xd1, 0x00, 0xed, 0x20, 0xfc, 0xb1, 0x5b, 0x6a, 0xcb, 0xbe, 0x39, 0x4a, 0x4c, 0x58, 0xcf,
  0xd0, 0xef, 0xaa, 0xfb, 0x43, 0x4d, 0x33, 0x85, 0x45, 0xf9, 0x02, 0x7f, 0x50, 0x3c, 0x9f, 0xa8,
  0x51, 0xa3, 0x40, 0x8f, 0x92, 0x9d, 0x38, 0xf5, 0xbc, 0xb6, 0xda, 0x21, 0x10, 0xff, 0xf3, 0xd2,
  0xcd, 0x0c, 0x13, 0xec, 0x5f, 0x97, 0x44, 0x17, 0xc4, 0xa7, 0x7e, 0x3d, 0x64, 0x5d, 0x19, 0x73,
  0x60, 0x81, 0x4f, 0xdc, 0x22, 0x2a, 0x90, 0x88, 0x46, 0xee, 0xb8, 0x14, 0xde, 0x5e, 0x0b, 0xdb,
  0xe0, 0x32, 0x3a, 0x0a, 0x49, 0x06, 0x24, 0x5c, 0xc2, 0xd3, 0xac, 0x62, 0x91, 0x95, 0xe4, 0x79,
  0xe7, 0xc8, 0x37, 0x6d, 0x8d, 0xd5, 0x4e, 0xa9, 0x6c, 0x56, 0xf4, 0xea, 0x65, 0x7a, 0xae, 0x08,
  0xba, 0x78, 0x25, 0x2e, 0x1c, 0xa6, 0xb4, 0xc6, 0xe8, 0xdd, 0x74, 0x1f, 0x4b, 0xbd, 0x8b, 0x8a,
  0x70, 0x3e, 0xb5, 0x66, 0x48, 0x03, 0xf6, 0x0e, 0x61, 0x35, 0x57, 0xb9, 0x86, 0xc1, 0x1d, 0x9e,
  0xe1, 0xf8, 0x98, 0x11, 0x69, 0xd9, 0x8e, 0x94, 0x9b, 0x1e, 0x87, 0xe9, 0xce, 0x55, 0x28, 0xdf,
  0x8c, 0xa1, 0x89, 0x0d, 0xbf, 0xe6, 0x42, 0x68, 0x41, 0x99, 0x2d, 0x0f, 0xb0, 0x54, 0xbb, 0x16,
]);

/** AES 的逆 S 盒 */
const INV_SBOX = (() => {
  const table = new Uint8Array(256);
  for (let index = 0; index < 256; index += 1) table[SBOX[index]] = index;
  return table;
})();

/**
 * 有限域 GF(2^8) 乘法
 * @param left - 左乘数
 * @param right - 右乘数
 * @returns 乘积
 */
const gmul = (left: number, right: number): number => {
  let a = left;
  let b = right;
  let product = 0;
  for (let index = 0; index < 8; index += 1) {
    if (b & 1) product ^= a;
    const high = a & 0x80;
    a = (a << 1) & 0xff;
    if (high) a ^= 0x1b;
    b >>= 1;
  }
  return product;
};

/** 已展开的 AES 轮密钥 */
interface AesKeySchedule {
  /** 轮密钥，每轮 16 字节，按列优先排布 */
  roundKeys: Uint8Array;
  /** 轮数 */
  rounds: number;
}

/**
 * 展开 AES 密钥
 * @param key - 16 / 24 / 32 字节密钥
 * @returns 轮密钥
 */
const expandKey = (key: Uint8Array): AesKeySchedule => {
  if (key.length !== 16 && key.length !== 24 && key.length !== 32) {
    throw new RangeError(`Invalid key length: ${key.length}`);
  }
  const words = key.length / 4;
  const rounds = words + 6;
  const schedule = new Uint8Array(16 * (rounds + 1));
  schedule.set(key);
  const totalWords = 4 * (rounds + 1);
  let rcon = 1;
  for (let index = words; index < totalWords; index += 1) {
    let temp = schedule.subarray((index - 1) * 4, index * 4).slice();
    if (index % words === 0) {
      temp = Uint8Array.from([SBOX[temp[1]] ^ rcon, SBOX[temp[2]], SBOX[temp[3]], SBOX[temp[0]]]);
      rcon = gmul(rcon, 2);
    } else if (words > 6 && index % words === 4) {
      temp = Uint8Array.from(temp, (byte: number) => SBOX[byte]);
    }
    for (let byte = 0; byte < 4; byte += 1) {
      schedule[index * 4 + byte] = schedule[(index - words) * 4 + byte] ^ temp[byte];
    }
  }
  return { roundKeys: schedule, rounds };
};

/**
 * 轮密钥加
 * @param state - 16 字节状态
 * @param schedule - 轮密钥
 * @param round - 轮序号
 */
const addRoundKey = (state: Uint8Array, schedule: AesKeySchedule, round: number): void => {
  const offset = round * 16;
  for (let index = 0; index < 16; index += 1) state[index] ^= schedule.roundKeys[offset + index];
};

/**
 * 逐字节替换
 * @param state - 16 字节状态
 * @param table - S 盒或逆 S 盒
 */
const substitute = (state: Uint8Array, table: Uint8Array): void => {
  for (let index = 0; index < 16; index += 1) state[index] = table[state[index]];
};

/**
 * 行移位
 * @param state - 16 字节状态
 */
const shiftRows = (state: Uint8Array): void => {
  const copy = state.slice();
  for (let row = 1; row < 4; row += 1) {
    for (let column = 0; column < 4; column += 1) {
      state[row + column * 4] = copy[row + ((column + row) % 4) * 4];
    }
  }
};

/**
 * 逆行移位
 * @param state - 16 字节状态
 */
const invShiftRows = (state: Uint8Array): void => {
  const copy = state.slice();
  for (let row = 1; row < 4; row += 1) {
    for (let column = 0; column < 4; column += 1) {
      state[row + column * 4] = copy[row + ((column - row + 4) % 4) * 4];
    }
  }
};

/**
 * 列混合
 * @param state - 16 字节状态
 */
const mixColumns = (state: Uint8Array): void => {
  for (let column = 0; column < 4; column += 1) {
    const offset = column * 4;
    const a0 = state[offset];
    const a1 = state[offset + 1];
    const a2 = state[offset + 2];
    const a3 = state[offset + 3];
    state[offset] = gmul(a0, 2) ^ gmul(a1, 3) ^ a2 ^ a3;
    state[offset + 1] = a0 ^ gmul(a1, 2) ^ gmul(a2, 3) ^ a3;
    state[offset + 2] = a0 ^ a1 ^ gmul(a2, 2) ^ gmul(a3, 3);
    state[offset + 3] = gmul(a0, 3) ^ a1 ^ a2 ^ gmul(a3, 2);
  }
};

/**
 * 逆列混合
 * @param state - 16 字节状态
 */
const invMixColumns = (state: Uint8Array): void => {
  for (let column = 0; column < 4; column += 1) {
    const offset = column * 4;
    const a0 = state[offset];
    const a1 = state[offset + 1];
    const a2 = state[offset + 2];
    const a3 = state[offset + 3];
    state[offset] = gmul(a0, 14) ^ gmul(a1, 11) ^ gmul(a2, 13) ^ gmul(a3, 9);
    state[offset + 1] = gmul(a0, 9) ^ gmul(a1, 14) ^ gmul(a2, 11) ^ gmul(a3, 13);
    state[offset + 2] = gmul(a0, 13) ^ gmul(a1, 9) ^ gmul(a2, 14) ^ gmul(a3, 11);
    state[offset + 3] = gmul(a0, 11) ^ gmul(a1, 13) ^ gmul(a2, 9) ^ gmul(a3, 14);
  }
};

/**
 * 加密单个 16 字节分组
 * @param block - 明文分组，原地修改
 * @param schedule - 轮密钥
 */
const encryptBlock = (block: Uint8Array, schedule: AesKeySchedule): void => {
  addRoundKey(block, schedule, 0);
  for (let round = 1; round < schedule.rounds; round += 1) {
    substitute(block, SBOX);
    shiftRows(block);
    mixColumns(block);
    addRoundKey(block, schedule, round);
  }
  substitute(block, SBOX);
  shiftRows(block);
  addRoundKey(block, schedule, schedule.rounds);
};

/**
 * 解密单个 16 字节分组
 * @param block - 密文分组，原地修改
 * @param schedule - 轮密钥
 */
const decryptBlock = (block: Uint8Array, schedule: AesKeySchedule): void => {
  addRoundKey(block, schedule, schedule.rounds);
  for (let round = schedule.rounds - 1; round > 0; round -= 1) {
    invShiftRows(block);
    substitute(block, INV_SBOX);
    addRoundKey(block, schedule, round);
    invMixColumns(block);
  }
  invShiftRows(block);
  substitute(block, INV_SBOX);
  addRoundKey(block, schedule, 0);
};

/** 解析后的 AES 参数 */
interface AesOptions {
  /** 密钥字节 */
  key: Uint8Array;
  /** 分组模式 */
  mode: "cbc" | "ecb";
  /** 初始向量 */
  iv: Uint8Array;
}

/**
 * 解析 `aes-128-cbc` 形式的模式名
 * @param mode - 模式名
 * @returns 模式与分组模式
 */
const parseAesMode = (mode: string): { bits: number; cipherMode: "cbc" | "ecb" } => {
  const matched = /^aes-?(128|192|256)-(cbc|ecb)$/i.exec(mode.replace(/_/g, "-"));
  if (!matched) throw new TypeError(`Unsupported cipher mode: ${mode}`);
  return {
    bits: Number(matched[1]),
    cipherMode: matched[2].toLowerCase() as "cbc" | "ecb",
  };
};

/**
 * 组装 AES 参数
 * @param key - 密钥
 * @param mode - 模式名
 * @param iv - 初始向量，缺省补零
 * @returns 规范化参数
 */
const resolveAesOptions = (
  key: string | ArrayBufferLike | ArrayBufferView,
  mode: string,
  iv?: string | ArrayBufferLike | ArrayBufferView,
): AesOptions => {
  const parsed = parseAesMode(mode);
  const keyBytes = toBytes(key);
  if (keyBytes.length * 8 !== parsed.bits) {
    throw new RangeError(`Invalid key length for ${mode}: ${keyBytes.length}`);
  }
  const ivBytes = iv === undefined ? new Uint8Array(16) : toBytes(iv);
  if (parsed.cipherMode === "cbc" && ivBytes.length !== 16) {
    throw new RangeError(`Invalid iv length: ${ivBytes.length}`);
  }
  return { key: keyBytes, mode: parsed.cipherMode, iv: ivBytes };
};

/**
 * AES 加密，填充方式为 PKCS#7
 * @param data - 明文
 * @param key - 密钥
 * @param mode - 模式名，如 `aes-128-cbc`
 * @param iv - 初始向量，CBC 缺省补零
 * @returns 密文缓冲
 */
export const aesEncrypt = (
  data: string | ArrayBufferLike | ArrayBufferView,
  key: string | ArrayBufferLike | ArrayBufferView,
  mode: string,
  iv?: string | ArrayBufferLike | ArrayBufferView,
): PluginBuffer => {
  const options = resolveAesOptions(key, mode, iv);
  const schedule = expandKey(options.key);
  const input = toBytes(data);
  const padding = 16 - (input.length % 16);
  const padded = new Uint8Array(input.length + padding);
  padded.set(input);
  padded.fill(padding, input.length);
  const out = new PluginBuffer(new Uint8Array(padded.length));
  let previous = options.iv;
  for (let offset = 0; offset < padded.length; offset += 16) {
    const block = padded.slice(offset, offset + 16);
    if (options.mode === "cbc") {
      for (let index = 0; index < 16; index += 1) block[index] ^= previous[index];
    }
    encryptBlock(block, schedule);
    out.set(block, offset);
    previous = block;
  }
  return out;
};

/**
 * AES 解密，按 PKCS#7 去掉填充
 * @param data - 密文
 * @param key - 密钥
 * @param mode - 模式名，如 `aes-128-cbc`
 * @param iv - 初始向量，CBC 缺省补零
 * @returns 明文缓冲
 */
export const aesDecrypt = (
  data: string | ArrayBufferLike | ArrayBufferView,
  key: string | ArrayBufferLike | ArrayBufferView,
  mode: string,
  iv?: string | ArrayBufferLike | ArrayBufferView,
): PluginBuffer => {
  const options = resolveAesOptions(key, mode, iv);
  const schedule = expandKey(options.key);
  const input = toBytes(data);
  if (input.length % 16 !== 0)
    throw new RangeError("Invalid ciphertext length: not a multiple of 16");
  const out = new PluginBuffer(new Uint8Array(input.length));
  let previous = options.iv;
  for (let offset = 0; offset < input.length; offset += 16) {
    const block = input.slice(offset, offset + 16);
    const cipherBlock = block.slice();
    decryptBlock(block, schedule);
    if (options.mode === "cbc") {
      for (let index = 0; index < 16; index += 1) block[index] ^= previous[index];
      previous = cipherBlock;
    }
    out.set(block, offset);
  }
  const padding = out[out.length - 1] ?? 0;
  if (padding >= 1 && padding <= 16 && padding <= out.length) {
    let valid = true;
    for (let index = out.length - padding; index < out.length; index += 1) {
      if (out[index] !== padding) {
        valid = false;
        break;
      }
    }
    if (valid) return out.slice(0, out.length - padding) as PluginBuffer;
  }
  return out;
};

/**
 * 读取 DER 长度字段
 * @param bytes - DER 数据
 * @param offset - 长度字段起点
 * @returns 内容长度与长度字段占用的字节数
 */
const readDerLength = (bytes: Uint8Array, offset: number): { length: number; size: number } => {
  const first = bytes[offset];
  if (first === undefined) throw new Error("Invalid DER: truncated length");
  if ((first & 0x80) === 0) return { length: first, size: 1 };
  const count = first & 0x7f;
  let length = 0;
  for (let index = 0; index < count; index += 1) {
    const byte = bytes[offset + 1 + index];
    if (byte === undefined) throw new Error("Invalid DER: truncated length");
    length = (length << 8) | byte;
  }
  return { length, size: count + 1 };
};

/**
 * 递归收集 DER 中的 INTEGER，用于取出 RSA 的模数与指数
 * @param bytes - DER 数据
 * @param start - 起始偏移
 * @param end - 结束偏移
 * @param out - 收集结果
 */
const collectIntegers = (
  bytes: Uint8Array,
  start: number,
  end: number,
  out: Uint8Array[],
): void => {
  let offset = start;
  while (offset < end) {
    const tag = bytes[offset];
    if (tag === undefined) return;
    const { length, size } = readDerLength(bytes, offset + 1);
    const contentStart = offset + 1 + size;
    const contentEnd = contentStart + length;
    const isConstructed = (tag & 0x20) !== 0;
    if (tag === 0x02) {
      out.push(bytes.subarray(contentStart, contentEnd));
    } else if (tag === 0x03) {
      // BIT STRING 的首字节是未使用位数，真正的结构在其后
      collectIntegers(bytes, contentStart + 1, contentEnd, out);
    } else if (isConstructed) {
      collectIntegers(bytes, contentStart, contentEnd, out);
    }
    offset = contentEnd;
  }
};

/** 解析后的 RSA 公钥 */
interface RsaPublicKey {
  /** 模数 */
  modulus: bigint;
  /** 公开指数 */
  exponent: bigint;
  /** 模数字节长度 */
  size: number;
}

/**
 * 解析 PEM 或裸 Base64 形式的 RSA 公钥
 * @param pem - 公钥文本
 * @returns 模数与指数
 */
const parsePublicKey = (pem: string): RsaPublicKey => {
  const base64 = pem
    .replace(/-----BEGIN [^-]+-----/g, "")
    .replace(/-----END [^-]+-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(base64);
  const der = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) der[index] = binary.charCodeAt(index);
  const integers: Uint8Array[] = [];
  collectIntegers(der, 0, der.length, integers);
  if (integers.length < 2) throw new Error("Invalid RSA public key: modulus or exponent missing");
  const toBigInt = (bytes: Uint8Array): bigint => {
    let value = 0n;
    for (const byte of bytes) value = (value << 8n) | BigInt(byte);
    return value;
  };
  const modulus = toBigInt(integers[0]);
  const exponent = toBigInt(integers[1]);
  // DER 会为最高位为 1 的正整数补前导 0，模数长度必须按有效比特数计算
  const size = Math.ceil(modulus.toString(16).length / 2);
  return { modulus, exponent, size };
};

/**
 * 模幂运算
 * @param base - 底数
 * @param exponent - 指数
 * @param modulus - 模数
 * @returns 幂结果
 */
const modPow = (base: bigint, exponent: bigint, modulus: bigint): bigint => {
  let result = 1n;
  let value = base % modulus;
  let power = exponent;
  while (power > 0n) {
    if (power & 1n) result = (result * value) % modulus;
    value = (value * value) % modulus;
    power >>= 1n;
  }
  return result;
};

/**
 * 把非负整数写成固定长度的字节
 * @param value - 待转换值
 * @param length - 目标字节数
 * @returns 大端字节
 */
const bigIntToBytes = (value: bigint, length: number): PluginBuffer => {
  const out = new PluginBuffer(new Uint8Array(length));
  let rest = value;
  for (let index = length - 1; index >= 0; index -= 1) {
    out[index] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return out;
};

/**
 * RSA 公钥加密，填充方式为 PKCS#1 v1.5
 * @param data - 明文，长度不得超过模数长度减 11
 * @param publicKey - PEM 或 Base64 公钥
 * @returns 模数长度的密文
 */
export const rsaEncrypt = (
  data: string | ArrayBufferLike | ArrayBufferView,
  publicKey: string,
): PluginBuffer => {
  const key = parsePublicKey(publicKey);
  const input = toBytes(data);
  if (input.length > key.size - 11) {
    throw new RangeError(`RSA message too long: ${input.length} > ${key.size - 11}`);
  }
  const block = new Uint8Array(key.size);
  block[0] = 0x00;
  block[1] = 0x02;
  const paddingLength = key.size - 3 - input.length;
  const random = randomBytes(paddingLength);
  for (let index = 0; index < paddingLength; index += 1) {
    // PKCS#1 要求填充字节非零
    block[index + 2] = random[index] === 0 ? 1 : random[index];
  }
  block[key.size - input.length - 1] = 0x00;
  block.set(input, key.size - input.length);
  const message = block.reduce((value, byte) => (value << 8n) | BigInt(byte), 0n);
  return bigIntToBytes(modPow(message, key.exponent, key.modulus), key.size);
};

/**
 * RSA 公钥运算，不做填充，仅把数据左补零到模数长度
 *
 * 部分 LX 脚本（如 Kugou）按 128 字节定长分组手写填充，因此需要未填充的原始指数运算
 * @param data - 输入数据
 * @param publicKey - PEM 或 Base64 公钥
 * @param blockSize - 目标分组长度，缺省为模数长度
 * @returns 模数长度的结果
 */
export const rsaNoPadding = (
  data: string | ArrayBufferLike | ArrayBufferView,
  publicKey: string,
  blockSize?: number,
): PluginBuffer => {
  const key = parsePublicKey(publicKey);
  const size = Math.min(blockSize ?? key.size, key.size);
  const input = toBytes(data);
  if (input.length > size) throw new RangeError(`RSA message too long: ${input.length} > ${size}`);
  const block = new Uint8Array(size);
  block.set(input, size - input.length);
  const message = block.reduce((value, byte) => (value << 8n) | BigInt(byte), 0n);
  return bigIntToBytes(modPow(message, key.exponent, key.modulus), key.size);
};
