/**
 * gzip 解压
 *
 * eapi 的响应在 x-aeapi-gzip 为真时是 gzip 过的，WebView 里没有 zlib，
 * 只能用平台的 DecompressionStream
 */

import { toBufferSource } from "./bytes";

/**
 * 解压 gzip 数据
 * @param data - gzip 压缩后的字节
 * @returns 解压后的字节
 */
export const gunzip = async (data: Uint8Array): Promise<Uint8Array> => {
  const source = new Blob([toBufferSource(data)]).stream();
  const decompressed = source.pipeThrough(new DecompressionStream("gzip"));
  const buffer = await new Response(decompressed).arrayBuffer();
  return new Uint8Array(buffer);
};
