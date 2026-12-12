/**
 * 音频指纹匹配
 *
 * 与桌面 electron/main/services/recognition/match.ts 等价：
 * 把指纹交给 audio_match 端点，再把返回的歌曲映射成共享候选结构
 */

import type { RecognitionCandidate } from "@shared/types/recognition";
import { audioMatch } from "../online/netease/endpoints/audio_match";

/** 匹配接口返回的原始歌曲信息 */
interface MatchedSong {
  id: number;
  name: string;
  artists?: { name: string }[];
  album?: { name: string; picUrl?: string };
}

/** 匹配接口响应体 */
interface MatchBody {
  code?: number;
  data?: {
    result?: { startTime?: number; song?: MatchedSong }[] | null;
  };
}

/** 匹配结果 */
export interface MatchOutcome {
  /** 候选歌曲，最多三个 */
  candidates: RecognitionCandidate[];
  /** 服务不可用时给出 network，其余情况缺省 */
  error?: "network";
}

/**
 * 用指纹请求匹配服务
 * @param fingerprint - AFP 生成的指纹字符串
 * @param durationSec - 音频片段时长，单位为秒
 * @returns 候选列表或错误码
 */
export const matchFingerprint = async (
  fingerprint: string,
  durationSec: number,
): Promise<MatchOutcome> => {
  try {
    const response = await audioMatch({ audioFP: fingerprint, duration: durationSec });
    const body = response.body as unknown as MatchBody;
    if (body.code !== 200) {
      return { candidates: [], error: "network" };
    }
    const candidates = (body.data?.result ?? [])
      .filter((item): item is { startTime?: number; song: MatchedSong } => !!item.song)
      .slice(0, 3)
      .map((item) => ({
        songId: String(item.song.id),
        title: item.song.name,
        artists: (item.song.artists ?? []).map((artist) => artist.name),
        album: item.song.album?.name,
        cover: item.song.album?.picUrl,
      }));
    return { candidates };
  } catch {
    return { candidates: [], error: "network" };
  }
};
