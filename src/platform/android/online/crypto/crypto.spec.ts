/**
 * 加密原语的自检
 *
 * 期望值由 Node 的 crypto 模块离线算出后固化在这里：CBC 用 createCipheriv("aes-128-cbc")、
 * ECB 用 createCipheriv("aes-128-ecb")、RSA 用 publicEncrypt(RSA_NO_PADDING) 左补零到 128 字节，
 * 因此这些断言等价于「与桌面版逐字节一致」。之所以不直接调用 node:crypto，是因为
 * 渲染层的 tsconfig 不加载 Node 类型
 */

import { describe, expect, it } from "vitest";
import { aesCbcEncrypt, aesEcbDecrypt, aesEcbEncrypt } from "./aes";
import { base64ToBytes, bytesToUtf8 } from "./bytes";
import { gunzip } from "./gzip";
import { md5Hex } from "./md5";
import { rsaEncrypt } from "./rsa";
import { EAPI_KEY, IV, PRESET_KEY } from "../netease/config";
import { eapi, weapi } from "../netease/crypto";

/** lyric 接口的 eapi 请求体，字段顺序参与签名，必须与端点实现一致 */
const LYRIC_BODY = { id: 123, tv: -1, lv: -1, rv: -1, kv: -1, _nmclfl: 1 };

/** 上面请求体对应的 eapi 密文，由 node 计算得到 */
const LYRIC_EAPI_HEX =
  "9B1595479B79266065903BA79E9883029338432CD7D98D1A3626E997A2C53121838C9ADD1CA4B35E42A3C20693DDB869" +
  "91E20C064C5A18DF5E01C9E29724B6E2B99CBB2E2E659CE41AA1CC18028D9039897B46981EF5BC30113659CE8F3814F2" +
  "9B003F4E7E7509509E215885DF116FFF8D9E406DAA2E961E7D2A249BB8D4DC1B";

/** 上面请求体对应的 eapi 明文（签名前的完整串） */
const LYRIC_EAPI_PAYLOAD =
  '/api/song/lyric-36cd479b6b5-{"id":123,"tv":-1,"lv":-1,"rv":-1,"kv":-1,"_nmclfl":1}-36cd479b6b5-686ddc18ae643cce4ecfccea80ce1a43';

describe("md5", () => {
  it("空串与短串与 Node 一致", () => {
    expect(md5Hex("")).toBe("d41d8cd98f00b204e9800998ecf8427e");
    expect(md5Hex("abc")).toBe("900150983cd24fb0d6963f7d28e17f72");
    expect(md5Hex("The quick brown fox jumps over the lazy dog")).toBe(
      "9e107d9d372bb6826bd81d3542a419d6",
    );
  });

  it("密码与中文串与 Node 一致", () => {
    expect(md5Hex("123456")).toBe("e10adc3949ba59abbe56e057f20f883e");
    expect(md5Hex("网易云音乐")).toBe("57d574b198e1761b35a39de9ae04da9e");
  });

  it("跨多个分组的长串与 Node 一致", () => {
    expect(md5Hex("x".repeat(200))).toBe("30a83621ce5422fbdfdd539777458c78");
  });
});

describe("aes", () => {
  it("CBC 加密结果与 Node 一致", async () => {
    expect(await aesCbcEncrypt('{"a":1}', PRESET_KEY, IV)).toBe("U7nqija8yGUt9t6SPGXNjQ==");
    expect(await aesCbcEncrypt("", PRESET_KEY, IV)).toBe("1xTJV2ZGPuPADQZntVnwzA==");
  });

  it("ECB 加密结果与 Node 一致", async () => {
    expect(await aesEcbEncrypt(LYRIC_EAPI_PAYLOAD, EAPI_KEY, "hex")).toBe(LYRIC_EAPI_HEX);
  });

  it("ECB 解密能还原出原文", async () => {
    const plain = await aesEcbDecrypt(LYRIC_EAPI_HEX, EAPI_KEY);
    expect(bytesToUtf8(plain)).toBe(LYRIC_EAPI_PAYLOAD);
  });

  it("ECB 对整块明文也能正确去填充", async () => {
    const text = "0123456789abcdef";
    const cipher = await aesEcbEncrypt(text, EAPI_KEY, "hex");
    expect(bytesToUtf8(await aesEcbDecrypt(cipher, EAPI_KEY))).toBe(text);
  });
});

describe("gzip", () => {
  it("能解开 Node zlib 产出的 gzip 流", async () => {
    // zlib.gzipSync(Buffer.from('{"code":200,"msg":"ok"}')) 的结果
    const packed = base64ToBytes("H4sIAAAAAAAACqtWSs5PSVWyMjIw0FHKLU5XslLKz1aqBQB8p3xFFwAAAA==");
    expect(bytesToUtf8(await gunzip(packed))).toBe('{"code":200,"msg":"ok"}');
  });
});

describe("rsa", () => {
  it("裸 RSA 结果与 Node 的 RSA_NO_PADDING 一致", () => {
    expect(rsaEncrypt("abcdefghijklmnop")).toBe(
      "9df4b31c1c8a9336bae7b12d17bef2aaebff40f867b875935d4a5c4324593c87e63ee2489e2f463432ce71e5667a73" +
        "ca3e26bad55eff852c86182cf4047933b257c6785254936cf2b7518a7067cf4d55aa1e48cd119db0c9dbd2d3adec4" +
        "1c94a711eae94578cea17a3d32e0005b4372b5d09d5700f23c5727a6a6fe89a03c869",
    );
  });

  it("明文超过 128 字节时报错", () => {
    expect(() => rsaEncrypt("x".repeat(129))).toThrow("128");
  });
});

describe("netease 加密链", () => {
  it("eapi 与桌面版逐字节一致", async () => {
    const { params } = await eapi("/api/song/lyric", LYRIC_BODY);
    expect(params).toBe(LYRIC_EAPI_HEX);
  });

  it("weapi 产出两层 CBC 密文与被反转的 RSA 密钥", async () => {
    const { params, encSecKey } = await weapi({ a: 1 });
    expect(params.length % 4).toBe(0);
    expect(params.length).toBeGreaterThan(32);
    expect(encSecKey).toMatch(/^[0-9a-f]{256}$/);
  });
});
