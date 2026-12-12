import type { Track } from "@shared/types/player";

/**
 * 生成曲目身份标识，用于隔离跨曲目的歌词竞态
 *
 * 流媒体曲目的 id 只是服务器内标识，换服务器或改账号后同名歌曲的 id 可能完全相同，
 * 所以身份必须把 serverId / serverRevision 一并纳入，否则上一首的歌词会被认成当前曲的；
 * CUE 分轨共用一个文件与 id，靠分轨起止时间区分
 * @param track - 目标曲目，为空表示当前没有曲目
 * @returns 可直接比较的身份字符串，无曲目时为空串
 */
export const trackIdentity = (track: Track | null | undefined): string =>
  track
    ? [
        track.source,
        track.serverId ?? "",
        track.serverRevision ?? 0,
        track.cueStartMs ?? "",
        track.cueEndMs ?? "",
        track.id,
      ].join("|")
    : "";
