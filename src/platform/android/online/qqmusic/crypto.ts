/**
 * QQ 音乐 zzc 签名
 *
 * 复用的密码学原语只有 MD5 与 AES，musics.fcg 的签名依赖 SHA-1，
 * 因此这里补一份 SHA-1 实现，其余掩码与下标与桌面版逐位对齐
 */

import { bytesToBase64, utf8ToBytes } from "../crypto/bytes";

/** 参与前缀的 hash 下标 */
const PREFIX_INDEXES = [23, 14, 6, 36, 16, 7, 19];

/** 参与后缀的 hash 下标 */
const SUFFIX_INDEXES = [16, 1, 32, 12, 19, 27, 8, 5];

/** 中间 20 字节所用的掩码 */
const MIDDLE_MASK = [
  89, 39, 179, 150, 218, 82, 58, 252, 177, 52, 186, 123, 120, 64, 242, 133, 143, 161, 121, 179,
];

/** SHA-1 的四轮常量 */
const SHA1_CONSTANTS = [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6];

/**
 * 32 位循环左移
 * @param value - 待移位的值
 * @param bits - 左移位数
 * @returns 移位后的无符号 32 位值
 */
const rotateLeft = (value: number, bits: number): number =>
  ((value << bits) | (value >>> (32 - bits))) >>> 0;

/**
 * 计算 SHA-1 摘要
 * @param text - 待计算的字符串，按 UTF-8 参与运算
 * @returns 40 位小写十六进制摘要
 */
export const sha1Hex = (text: string): string => {
  const bytes = utf8ToBytes(text);
  const blockCount = ((bytes.length + 8) >> 6) + 1;
  const words = new Uint32Array(blockCount * 16);
  bytes.forEach((byte, index) => {
    words[index >> 2] |= byte << (24 - (index % 4) * 8);
  });
  words[bytes.length >> 2] |= 0x80 << (24 - (bytes.length % 4) * 8);
  words[words.length - 1] = (bytes.length * 8) >>> 0;

  const schedule = new Uint32Array(80);
  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  for (let block = 0; block < blockCount; block += 1) {
    for (let index = 0; index < 16; index += 1) {
      schedule[index] = words[block * 16 + index];
    }
    for (let index = 16; index < 80; index += 1) {
      schedule[index] = rotateLeft(
        schedule[index - 3] ^ schedule[index - 8] ^ schedule[index - 14] ^ schedule[index - 16],
        1,
      );
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let index = 0; index < 80; index += 1) {
      const round = Math.floor(index / 20);
      const f =
        round === 0 ? (b & c) | (~b & d) : round === 2 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const temp =
        (rotateLeft(a, 5) + (f >>> 0) + e + SHA1_CONSTANTS[round] + schedule[index]) >>> 0;
      e = d;
      d = c;
      c = rotateLeft(b, 30);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  return [h0, h1, h2, h3, h4].map((value) => value.toString(16).padStart(8, "0")).join("");
};

/**
 * 计算 musics.fcg 的 zzc 签名
 * @param payload - **实际发送**的 JSON 字符串，重新序列化会改变签名结果
 * @returns 以 `zzc` 开头的签名串
 */
export const signMusicsFcg = (payload: string): string => {
  const hash = sha1Hex(payload);
  const prefix = PREFIX_INDEXES.map((index) => hash[index]).join("");
  const suffix = SUFFIX_INDEXES.map((index) => hash[index]).join("");
  const middle = bytesToBase64(
    Uint8Array.from(
      MIDDLE_MASK.map((value, index) => value ^ parseInt(hash.slice(index * 2, index * 2 + 2), 16)),
    ),
  ).replace(/[/+=]/g, "");
  return `zzc${prefix}${middle}${suffix}`.toLowerCase();
};

/**
 * QQ 系 CSRF token 算法
 * @param text - 参与计算的字符串（登录态下为 musickey）
 * @param seed - 初始值
 * @returns 31 位正整数
 */
export const hash33 = (text: string, seed = 0): number => {
  let hash = seed;
  for (const char of text) {
    hash = (((hash << 5) + hash + (char.codePointAt(0) ?? 0)) & 0xffffffff) >>> 0;
  }
  return hash & 2147483647;
};
