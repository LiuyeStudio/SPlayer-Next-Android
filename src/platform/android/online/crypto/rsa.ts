/**
 * 裸 RSA 加密（无填充）
 *
 * 网易云的 weapi 用「公钥直接做模幂」交换 secretKey：把明文左补零到密钥长度，
 * 当成大整数做 m^e mod n，输出十六进制。Web Crypto 的 RSA-OAEP 有填充规则，
 * 无法复现这个结果，故用 BigInt 手写模幂
 */

import { base64ToBytes, utf8ToBytes } from "./bytes";
import { PUBLIC_KEY } from "../netease/config";

/** 模数长度（1024 位公钥 = 128 字节） */
const MODULUS_BYTES = 128;

/** ASN.1 中的一段节点 */
interface Asn1Node {
  /** 标签字节 */
  tag: number;
  /** 内容字节 */
  content: Uint8Array;
  /** 该节点之后的偏移，相对于解析时传入的数组 */
  end: number;
}

/**
 * 读取一段 ASN.1 DER 节点
 * @param bytes - DER 字节
 * @param offset - 起始偏移
 * @returns 节点信息
 */
const readNode = (bytes: Uint8Array, offset: number): Asn1Node => {
  const tag = bytes[offset];
  let cursor = offset + 1;
  let length = bytes[cursor];
  cursor += 1;
  if (length & 0x80) {
    const lengthBytes = length & 0x7f;
    length = 0;
    for (let i = 0; i < lengthBytes; i += 1) {
      length = (length << 8) | bytes[cursor + i];
    }
    cursor += lengthBytes;
  }
  return { tag, content: bytes.subarray(cursor, cursor + length), end: cursor + length };
};

/**
 * 无符号大端字节转 BigInt
 * @param bytes - 大端字节
 * @returns 对应的大整数
 */
const bytesToBigInt = (bytes: Uint8Array): bigint => {
  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) | BigInt(byte);
  }
  return value;
};

/**
 * 从 PEM 公钥中解析模数与指数
 * @param pem - PEM 格式的 SubjectPublicKeyInfo
 * @returns 模数与公开指数
 */
const parsePublicKey = (pem: string): { modulus: bigint; exponent: bigint } => {
  const der = base64ToBytes(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""));
  const top = readNode(der, 0);
  const algorithm = readNode(top.content, 0);
  const bitString = readNode(top.content, algorithm.end);
  const sequence = readNode(bitString.content.subarray(1), 0);
  const modulus = readNode(sequence.content, 0);
  const exponent = readNode(sequence.content, modulus.end);
  return {
    modulus: bytesToBigInt(modulus.content),
    exponent: bytesToBigInt(exponent.content),
  };
};

/** 解析一次即可，公钥是编译期常量 */
const publicKeyParts = parsePublicKey(PUBLIC_KEY);

/**
 * 大整数模幂，平方-乘法实现（指数是公开值，无需常数时间）
 * @param base - 底数
 * @param exponent - 指数
 * @param modulus - 模数
 * @returns base^exponent mod modulus
 */
const modPow = (base: bigint, exponent: bigint, modulus: bigint): bigint => {
  let result = 1n;
  let value = base % modulus;
  let remaining = exponent;
  while (remaining > 0n) {
    if (remaining & 1n) {
      result = (result * value) % modulus;
    }
    value = (value * value) % modulus;
    remaining >>= 1n;
  }
  return result;
};

/**
 * 裸 RSA 加密
 * @param text - 待加密的明文，不能超过 128 字节
 * @param publicKey - PEM 公钥，默认用 config 里的网易云公钥
 * @returns 128 字节密文的小写十六进制，与主进程 rsaEncrypt 一致
 */
export const rsaEncrypt = (text: string, publicKey: string = PUBLIC_KEY): string => {
  const plain = utf8ToBytes(text);
  if (plain.length > MODULUS_BYTES) {
    throw new Error("RSA 明文长度超过 128 字节");
  }
  const parts = publicKey === PUBLIC_KEY ? publicKeyParts : parsePublicKey(publicKey);
  const block = new Uint8Array(MODULUS_BYTES);
  block.set(plain, MODULUS_BYTES - plain.length);
  const cipher = modPow(bytesToBigInt(block), parts.exponent, parts.modulus);
  return cipher.toString(16).padStart(MODULUS_BYTES * 2, "0");
};
