/**
 * 基于 Web Crypto 的 AES 封装
 *
 * 网易云用到的两种模式：weapi 的 AES-128-CBC 与 eapi 的 AES-128-ECB。
 * Web Crypto 没有 ECB，这里用「单块 CBC + 全零 IV」等价实现：
 * CBC 首块输出是 E(P₁ ⊕ IV)，IV 全零即 E(P₁)，正是 ECB 的块输出。
 * 解密时 CBC 会强制校验 PKCS7，因此先在密文尾部接一块「填充吸收块」，
 * 让它解密后恰好是 16 个 0x10 而被剥掉，再把结果逐块异或前一块密文还原成 ECB 明文
 */

import {
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  concatBytes,
  hexToBytes,
  toBufferSource,
  utf8ToBytes,
  xorBytes,
} from "./bytes";

/** AES 分组长度 */
const BLOCK_SIZE = 16;
/** 全零 IV，用于把 CBC 退化成 ECB */
const ZERO_IV = new Uint8Array(BLOCK_SIZE);
/** 整块 PKCS7 填充 */
const FULL_PAD = new Uint8Array(BLOCK_SIZE).fill(BLOCK_SIZE);

/** 密文编码格式 */
export type CipherFormat = "base64" | "hex";

/**
 * 按指定格式编码密文
 * @param bytes - 密文字节
 * @param format - 输出格式
 * @returns 编码后的密文
 */
const encodeCipher = (bytes: Uint8Array, format: CipherFormat): string =>
  format === "hex" ? bytesToHex(bytes) : bytesToBase64(bytes);

/**
 * 按指定格式解码密文
 * @param cipher - 密文字符串
 * @param format - 输入格式
 * @returns 密文字节
 */
const decodeCipher = (cipher: string, format: CipherFormat): Uint8Array =>
  format === "hex" ? hexToBytes(cipher) : base64ToBytes(cipher);

/**
 * 导入 AES 密钥
 * @param key - 16 / 24 / 32 字节密钥
 * @param usage - 用途
 * @returns 可用于 Web Crypto 的密钥
 */
const importAesKey = (key: Uint8Array, usage: KeyUsage): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", toBufferSource(key), { name: "AES-CBC" }, false, [usage]);

/**
 * 用 PKCS7 补齐到整块
 * @param data - 原始字节
 * @returns 补齐后的字节，长度一定是分组长度的整数倍
 */
const padPkcs7 = (data: Uint8Array): Uint8Array => {
  const padding = BLOCK_SIZE - (data.length % BLOCK_SIZE);
  const padded = new Uint8Array(data.length + padding);
  padded.set(data);
  padded.fill(padding, data.length);
  return padded;
};

/**
 * 去掉 PKCS7 填充
 * @param data - 已补齐的字节
 * @returns 去填充后的字节
 */
const unpadPkcs7 = (data: Uint8Array): Uint8Array => {
  const padding = data[data.length - 1];
  if (padding < 1 || padding > BLOCK_SIZE || padding > data.length) {
    throw new Error("AES 明文填充非法");
  }
  return data.subarray(0, data.length - padding);
};

/**
 * CBC 加密，由 Web Crypto 自动追加 PKCS7 填充
 * @param data - 明文
 * @param key - 密钥
 * @param iv - 初始向量
 * @returns 密文字节
 */
const aesCbcEncryptBytes = async (
  data: Uint8Array,
  key: Uint8Array,
  iv: Uint8Array,
): Promise<Uint8Array> => {
  const cryptoKey = await importAesKey(key, "encrypt");
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-CBC", iv: toBufferSource(iv) },
    cryptoKey,
    toBufferSource(data),
  );
  return new Uint8Array(encrypted);
};

/**
 * CBC 解密，由 Web Crypto 自动去掉 PKCS7 填充
 * @param data - 密文
 * @param key - 密钥
 * @param iv - 初始向量
 * @returns 明文字节
 */
const aesCbcDecryptBytes = async (
  data: Uint8Array,
  key: Uint8Array,
  iv: Uint8Array,
): Promise<Uint8Array> => {
  const cryptoKey = await importAesKey(key, "decrypt");
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-CBC", iv: toBufferSource(iv) },
    cryptoKey,
    toBufferSource(data),
  );
  return new Uint8Array(decrypted);
};

/**
 * 加密单个分组，等价于 ECB 的块运算
 * @param block - 16 字节明文块
 * @param key - 密钥
 * @returns 16 字节密文块
 */
const encryptBlock = async (block: Uint8Array, key: Uint8Array): Promise<Uint8Array> => {
  const padded = await aesCbcEncryptBytes(block, key, ZERO_IV);
  return padded.subarray(0, BLOCK_SIZE);
};

/**
 * AES-CBC 加密
 * @param text - 待加密的明文
 * @param key - 密钥，16 字节为 AES-128，32 字节为 AES-256
 * @param iv - 初始向量，16 字节
 * @param format - 密文输出格式，默认 base64
 * @returns 编码后的密文
 */
export const aesCbcEncrypt = async (
  text: string,
  key: string,
  iv: string,
  format: CipherFormat = "base64",
): Promise<string> => {
  const encrypted = await aesCbcEncryptBytes(utf8ToBytes(text), utf8ToBytes(key), utf8ToBytes(iv));
  return encodeCipher(encrypted, format);
};

/**
 * AES-ECB 加密，逐块走单块 CBC（全零 IV）实现
 * @param text - 待加密的明文
 * @param key - 密钥，16 字节为 AES-128，32 字节为 AES-256
 * @param format - 密文输出格式，默认 base64
 * @returns 编码后的密文
 */
export const aesEcbEncrypt = async (
  text: string,
  key: string,
  format: CipherFormat = "base64",
): Promise<string> => {
  const keyBytes = utf8ToBytes(key);
  const padded = padPkcs7(utf8ToBytes(text));
  const blocks: Uint8Array[] = [];
  for (let offset = 0; offset < padded.length; offset += BLOCK_SIZE) {
    blocks.push(await encryptBlock(padded.subarray(offset, offset + BLOCK_SIZE), keyBytes));
  }
  return encodeCipher(concatBytes(blocks), format);
};

/**
 * AES-ECB 解密，逐块走单块 CBC（全零 IV）实现
 *
 * 尾部追加一块 E(0x10 × 16 ⊕ 最后一块密文) 作为填充吸收块：它解密后与最后一块密文
 * 异或恰好得到合法的整块填充而被 Web Crypto 剥掉，前面各块保持完整，
 * 再用 Pᵢ = D(Cᵢ) ⊕ Cᵢ₋₁ 还原出 ECB 明文
 * @param cipher - 密文字符串
 * @param key - 密钥，16 字节为 AES-128，32 字节为 AES-256
 * @param format - 密文输入格式，默认 hex
 * @returns 去填充后的明文字节
 */
export const aesEcbDecrypt = async (
  cipher: string,
  key: string,
  format: CipherFormat = "hex",
): Promise<Uint8Array> => {
  const cipherBytes = decodeCipher(cipher, format);
  if (cipherBytes.length === 0) {
    return new Uint8Array(0);
  }
  if (cipherBytes.length % BLOCK_SIZE !== 0) {
    throw new Error("AES 密文长度不是分组长度的整数倍");
  }

  const keyBytes = utf8ToBytes(key);
  const lastBlock = cipherBytes.subarray(cipherBytes.length - BLOCK_SIZE);
  const absorber = await encryptBlock(xorBytes(FULL_PAD, lastBlock), keyBytes);
  const decrypted = await aesCbcDecryptBytes(
    concatBytes([cipherBytes, absorber]),
    keyBytes,
    ZERO_IV,
  );

  const plain = new Uint8Array(cipherBytes.length);
  const blockCount = cipherBytes.length / BLOCK_SIZE;
  const zeros = new Uint8Array(BLOCK_SIZE);
  for (let index = 0; index < blockCount; index += 1) {
    const start = index * BLOCK_SIZE;
    const previous = index === 0 ? zeros : cipherBytes.subarray(start - BLOCK_SIZE, start);
    plain.set(xorBytes(decrypted.subarray(start, start + BLOCK_SIZE), previous), start);
  }
  return unpadPkcs7(plain);
};
