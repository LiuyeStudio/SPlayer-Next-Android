import type { Track } from "@shared/types/player";
import { ErrorCode } from "@shared/types/errors";
import { kuwoCall } from "@/apis/kuwo";

export type KuwoPlayUrlResult =
  { available: true; url: string; isTrial: boolean } | { available: false; errorCode: ErrorCode };

interface SongUrlResponse {
  code: number;
  data?: { url?: string };
}

/**
 * 取酷我播放地址
 *
 * 官方 anti.s 接口对免费曲目回直链，收费或下架曲目回说明文字，
 * 所以只认 data.url；拿不到就交给插件音源回落
 * @param track - 曲目，id 为纯数字 rid 或带 MUSIC_ 前缀
 * @returns 可用地址或失败码
 */
export const resolveKuwoUrl = async (track: Track): Promise<KuwoPlayUrlResult> => {
  try {
    const result = await kuwoCall<SongUrlResponse>("song_url", { rid: track.id });
    if (result.code === 200 && result.data?.url) {
      return { available: true, url: result.data.url, isTrial: false };
    }
  } catch (error) {
    console.warn("[kuwo] resolve URL failed:", error);
  }
  return { available: false, errorCode: ErrorCode.URL_RESOLVE_FAILED };
};
