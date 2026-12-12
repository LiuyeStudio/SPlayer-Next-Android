/**
 * 听歌识曲的可用音源枚举
 *
 * 选项来自真实设备而不是写死的固定项：桌面音频与麦克风同时列出，
 * 由用户决定从哪一路采集
 */

import i18n from "@/i18n";
import { platform } from "@/platform/capabilities";

/** 可选音源 */
export interface RecognitionSource {
  /** 会话内唯一标识 */
  id: string;
  /** 采集类型，与共享协议里的 source 字段一致 */
  kind: "system" | "microphone";
  /** 展示名称 */
  label: string;
  /** 麦克风设备 id，系统声音没有 */
  deviceId?: string;
}

/** enumerateDevices 返回的音频输入端点 */
export interface AudioInputEndpoint {
  deviceId: string;
  groupId: string;
  label: string;
}

/** 兜底命名用到的已翻译文案 */
export interface AudioInputNames {
  builtin: string;
  external: string;
  fallback: (index: number) => string;
}

/** 每页音源数量，与两列三行对齐 */
export const PAGE_SIZE = 6;

/** 无信息量的通用设备名，与空标签等价 */
const GENERIC_LABELS = new Set(["mic", "microphone", "麦克风", "default", "默认"]);

/**
 * 判断设备名是否只是通用称呼
 *
 * Android WebView 会把唯一的内置麦克风报成「麦克风」「Microphone」这类名字，
 * 直接使用会与兜底命名出的「内置麦克风」并列成两条
 * @param label - enumerateDevices 返回的原始名称
 * @returns 空标签或通用称呼时为 true
 */
const isGenericLabel = (label: string): boolean =>
  !label || GENERIC_LABELS.has(label.trim().toLowerCase());

/**
 * 按 groupId 归并音频输入端点
 *
 * 同一个物理设备会同时暴露「默认」「通讯」等多个端点，不归并会让一个麦克风出现多次
 * @param endpoints - enumerateDevices 得到的音频输入
 * @returns 每个物理设备一条，重复端点优先保留有名称的那条
 */
export const dedupeAudioInputs = (endpoints: AudioInputEndpoint[]): AudioInputEndpoint[] => {
  const order: string[] = [];
  const byDevice = new Map<string, AudioInputEndpoint>();
  for (const endpoint of endpoints) {
    // groupId 为空时无法判断是否同一设备，退回按 deviceId 区分
    const key = endpoint.groupId || endpoint.deviceId;
    const existing = byDevice.get(key);
    if (!existing) {
      byDevice.set(key, endpoint);
      order.push(key);
      continue;
    }
    if (!existing.label && endpoint.label) byDevice.set(key, endpoint);
  }
  return order.flatMap((key) => {
    const endpoint = byDevice.get(key);
    return endpoint ? [endpoint] : [];
  });
};

/**
 * 为音频输入生成展示名称
 *
 * 未授权时枚举结果的 label 为空，只能按设备数量与枚举顺序推断「内置 / 外接」，
 * 再多出来的设备才退回编号，避免把固定序号当成设备名；「麦克风」「Default」这类
 * 通用名只说明它是默认输入，统一归到内置麦克风，同名项交给展示名去重
 * @param endpoints - 已归并的音频输入
 * @param names - 已翻译的兜底文案
 * @returns 与输入同序的名称
 */
export const nameAudioInputs = (
  endpoints: AudioInputEndpoint[],
  names: AudioInputNames,
): string[] => {
  const used = new Set<string>();
  return endpoints.map((endpoint, index) => {
    const label = endpoint.label.trim();
    if (label && isGenericLabel(label)) return names.builtin;
    if (label && !used.has(label)) {
      used.add(label);
      return label;
    }
    if (index === 0) return names.builtin;
    if (index === 1) return names.external;
    return names.fallback(index + 1);
  });
};

/**
 * 按最终展示名去重
 *
 * 归并按 groupId 时不保证能合并同一个物理设备，命名之后仍可能出现同名项，
 * 这里保留第一条
 * @param items - 已命名的音源
 * @returns 展示名互不重复的音源
 */
export const dedupeByLabel = <T extends { label: string }>(items: T[]): T[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.label)) return false;
    seen.add(item.label);
    return true;
  });
};

/**
 * 计算总页数
 * @param total - 选项总数
 * @param pageSize - 每页数量
 * @returns 页数，至少为 1
 */
export const pageCountOf = (total: number, pageSize = PAGE_SIZE): number =>
  Math.max(1, Math.ceil(total / pageSize));

/**
 * 截取指定页的选项
 * @param items - 完整选项
 * @param page - 页码，从 0 开始
 * @param pageSize - 每页数量
 * @returns 该页的选项
 */
export const pageSlice = <T>(items: T[], page: number, pageSize = PAGE_SIZE): T[] =>
  items.slice(page * pageSize, (page + 1) * pageSize);

/**
 * 取一次麦克风授权，让 enumerateDevices 返回真实设备名
 *
 * 权限弹框会消耗用户手势，因此拿到流后立刻停止所有轨道，不保留任何采集资源
 */
const requestMicrophoneLabel = async (): Promise<void> => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
  } catch {
    // 用户拒绝授权时仍保留枚举结果，名称退回按设备特征推断
  }
};

/**
 * 列出当前环境的音频输入端点
 * @returns 已按物理设备归并的音频输入
 */
const listAudioInputs = async (): Promise<AudioInputEndpoint[]> => {
  const media = navigator.mediaDevices;
  if (!media?.enumerateDevices) return [];
  const read = async (): Promise<AudioInputEndpoint[]> =>
    (await media.enumerateDevices())
      .filter((device) => device.kind === "audioinput")
      .map((device) => ({
        deviceId: device.deviceId,
        groupId: device.groupId,
        label: device.label,
      }));
  let endpoints = await read();
  // 未授权时 label 全为空，先拿一次权限再枚举，否则多设备只能显示成同一个名字
  if (endpoints.length > 0 && endpoints.every((endpoint) => !endpoint.label)) {
    await requestMicrophoneLabel();
    endpoints = await read();
  }
  return dedupeAudioInputs(endpoints);
};

/**
 * 读取 Android 主版本号
 *
 * WebView 的 UA 里带着系统版本，Android 10 起才允许采集系统播放的声音，
 * 低于该版本时不应把桌面音频列进音源
 * @returns 主版本号，解析失败时为 0
 */
const androidMajorVersion = (): number => {
  const match = /Android (\d+(?:\.\d+)?)/.exec(navigator.userAgent);
  return match ? Number(match[1]) : 0;
};

/**
 * 列出当前平台可用的识别音源
 *
 * 桌面音频与麦克风并列可选：安卓 10 起能回采系统声音，低于该版本没有回采能力，
 * 只保留麦克风
 * @returns 当前环境实际可选的音源
 */
export const listRecognitionSources = async (): Promise<RecognitionSource[]> => {
  const names: AudioInputNames = {
    builtin: i18n.global.t("recognition.source.builtinMic"),
    external: i18n.global.t("recognition.source.externalMic"),
    fallback: (index) => i18n.global.t("recognition.source.micFallback", { index }),
  };
  const endpoints = await listAudioInputs();
  const labels = nameAudioInputs(endpoints, names);
  const microphones = dedupeByLabel<RecognitionSource>(
    endpoints.map((endpoint, index) => ({
      id: endpoint.deviceId ? `mic:${endpoint.deviceId}` : `mic:${index}`,
      kind: "microphone",
      label: labels[index],
      deviceId: endpoint.deviceId || undefined,
    })),
  );
  const system: RecognitionSource = {
    id: "system",
    kind: "system",
    label: i18n.global.t("recognition.source.systemAudio"),
  };
  if (platform !== "android") return [system, ...microphones];
  // 安卓 WebView 在未授权时可能枚举不到输入端点，此时仍要给出默认麦克风这一项，
  // 否则桌面上只挂着一个音源，弹窗里就看不到任何可选项
  const microphonesOrFallback = microphones.length
    ? microphones
    : [{ id: "mic:default", kind: "microphone" as const, label: names.builtin }];
  if (androidMajorVersion() >= 10) return [system, ...microphonesOrFallback];
  return microphonesOrFallback;
};

/**
 * 枚举完成前的初始音源
 *
 * Android 10 起默认桌面音频，更低版本只有麦克风可用；桌面默认桌面音频
 * @returns 首次打开弹窗时选中的音源
 */
export const defaultRecognitionSource = (): RecognitionSource => {
  if (platform === "android" && androidMajorVersion() < 10) {
    return {
      id: "mic:default",
      kind: "microphone",
      label: i18n.global.t("recognition.source.builtinMic"),
    };
  }
  return { id: "system", kind: "system", label: i18n.global.t("recognition.source.systemAudio") };
};
