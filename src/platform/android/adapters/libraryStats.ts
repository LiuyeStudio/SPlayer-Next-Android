import type { Track } from "@shared/types/player";
import type { LibraryStats } from "@shared/types/stats";

/**
 * 把曲目快照聚合成曲库规模指标
 *
 * 专辑与歌手按名称去重，口径与曲库页的专辑/歌手列表一致；音质分布按 codec 计数，缺失音质信息的曲目不参与
 * @param tracks - 曲目快照
 * @returns 歌曲数、专辑数、歌手数、总时长、总体积与音质分布
 */
export const aggregateLibraryStats = (tracks: Track[]): LibraryStats => {
  const albums = new Set<string>();
  const artists = new Set<string>();
  const codecs = new Map<string, number>();
  let totalDurationMs = 0;
  let totalFileSize = 0;

  for (const track of tracks) {
    const albumName = track.album?.name;
    if (albumName) albums.add(albumName);
    for (const artist of track.artists) {
      if (artist.name) artists.add(artist.name);
    }
    if (track.duration > 0) totalDurationMs += track.duration;
    totalFileSize += track.fileSize ?? 0;
    const codec = track.quality?.codec.trim().toLowerCase();
    if (codec) codecs.set(codec, (codecs.get(codec) ?? 0) + 1);
  }

  const codecList = [...codecs.entries()]
    .map(([codec, count]) => ({ codec, count }))
    .sort((left, right) => right.count - left.count || left.codec.localeCompare(right.codec));

  return {
    trackCount: tracks.length,
    albumCount: albums.size,
    artistCount: artists.size,
    totalDurationMs,
    totalFileSize,
    codecs: codecList,
  };
};
