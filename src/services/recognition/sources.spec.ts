import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dedupeAudioInputs,
  dedupeByLabel,
  nameAudioInputs,
  pageCountOf,
  pageSlice,
  type AudioInputEndpoint,
  type AudioInputNames,
} from "./sources";

const names: AudioInputNames = {
  builtin: "内置麦克风",
  external: "外接麦克风",
  fallback: (index) => `麦克风 ${index}`,
};

const endpoint = (deviceId: string, groupId: string, label = ""): AudioInputEndpoint => ({
  deviceId,
  groupId,
  label,
});

describe("音源枚举", () => {
  it("同一物理设备的多个端点归并成一条", () => {
    const merged = dedupeAudioInputs([
      endpoint("default", "group-a", ""),
      endpoint("mic-1", "group-a", "内置麦克风"),
      endpoint("mic-2", "group-b", "耳机麦克风"),
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0].deviceId).toBe("mic-1");
    expect(merged[1].label).toBe("耳机麦克风");
  });

  it("groupId 缺失时按 deviceId 区分，不误合并", () => {
    const merged = dedupeAudioInputs([endpoint("mic-1", ""), endpoint("mic-2", "")]);
    expect(merged.map((item) => item.deviceId)).toEqual(["mic-1", "mic-2"]);
  });

  it("无标签时按设备特征命名", () => {
    expect(nameAudioInputs([endpoint("mic-1", "group-a")], names)).toEqual(["内置麦克风"]);
    expect(
      nameAudioInputs([endpoint("mic-1", "group-a"), endpoint("mic-2", "group-b")], names),
    ).toEqual(["内置麦克风", "外接麦克风"]);
  });

  it("多出来的设备才退回编号命名", () => {
    const labels = nameAudioInputs(
      [endpoint("mic-1", "group-a"), endpoint("mic-2", "group-b"), endpoint("mic-3", "group-c")],
      names,
    );
    expect(labels).toEqual(["内置麦克风", "外接麦克风", "麦克风 3"]);
  });

  it("设备自带名称优先，重名才退回推断", () => {
    expect(
      nameAudioInputs(
        [endpoint("mic-1", "group-a", "AirPods"), endpoint("mic-2", "group-b")],
        names,
      ),
    ).toEqual(["AirPods", "外接麦克风"]);
    expect(
      nameAudioInputs(
        [endpoint("mic-1", "group-a", "AirPods"), endpoint("mic-2", "group-b", "AirPods")],
        names,
      ),
    ).toEqual(["AirPods", "外接麦克风"]);
  });

  it("通用设备名视为空标签，退回内置麦克风命名", () => {
    for (const label of ["麦克风", "Microphone", "Default", "默认", " mic "]) {
      expect(nameAudioInputs([endpoint("mic-1", "group-a", label)], names)).toEqual(["内置麦克风"]);
    }
    expect(
      nameAudioInputs(
        [endpoint("mic-1", "group-a", "AirPods"), endpoint("mic-2", "group-b", "Microphone")],
        names,
      ),
    ).toEqual(["AirPods", "内置麦克风"]);
  });

  it("Android 通用 label 与兜底命名同名后只保留一条", () => {
    for (const endpoints of [
      dedupeAudioInputs([
        endpoint("mic-default", "group-a", "麦克风"),
        endpoint("mic-builtin", "group-b", "内置麦克风"),
      ]),
      dedupeAudioInputs([endpoint("mic-1", "group-a"), endpoint("mic-2", "group-b", "麦克风")]),
    ]) {
      const sources = nameAudioInputs(endpoints, names).map((label, index) => ({
        id: `mic:${index}`,
        label,
      }));
      const unique = dedupeByLabel(sources);
      expect(unique).toHaveLength(1);
      expect(unique[0].label).toBe("内置麦克风");
    }
  });
});

describe("音源分页", () => {
  const items = Array.from({ length: 7 }, (_, index) => index);

  it("按每页数量切片", () => {
    expect(pageSlice(items, 0, 6)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(pageSlice(items, 1, 6)).toEqual([6]);
    expect(pageSlice(items, 2, 6)).toEqual([]);
  });

  it("总页数至少为一页", () => {
    expect(pageCountOf(0, 6)).toBe(1);
    expect(pageCountOf(6, 6)).toBe(1);
    expect(pageCountOf(7, 6)).toBe(2);
  });
});

describe("平台音源清单", () => {
  /** 组装带系统版本的 Android UA */
  const androidUA = (version: number): string =>
    `Mozilla/5.0 (Linux; Android ${version}; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36`;

  /**
   * 在指定平台与 UA 下重新加载音源模块，platform 是模块级常量只能这样切换
   * @param platformName - 平台标识
   * @param userAgent - 浏览器 UA
   * @param devices - enumerateDevices 返回的音频输入，缺省为一条通用名麦克风
   * @returns 重新求值后的音源模块
   */
  const loadSources = async (
    platformName: string,
    userAgent: string,
    devices: { deviceId: string; groupId: string; label: string }[] = [
      { deviceId: "mic-1", groupId: "group-a", label: "麦克风" },
    ],
  ) => {
    vi.resetModules();
    vi.doMock("@/i18n", () => ({ default: { global: { t: (key: string) => key } } }));
    vi.doMock("@/platform/capabilities", () => ({ platform: platformName }));
    vi.stubGlobal("navigator", {
      userAgent,
      mediaDevices: {
        enumerateDevices: async () => devices.map((device) => ({ kind: "audioinput", ...device })),
      },
    });
    return await import("./sources");
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock("@/i18n");
    vi.doUnmock("@/platform/capabilities");
  });

  it("Android 10 起桌面音频与麦克风并列", async () => {
    const { listRecognitionSources, defaultRecognitionSource } = await loadSources(
      "android",
      androidUA(13),
    );
    const list = await listRecognitionSources();
    expect(list.map((item) => item.kind)).toEqual(["system", "microphone"]);
    expect(list[0].label).toBe("recognition.source.systemAudio");
    expect(defaultRecognitionSource().kind).toBe("system");
  });

  it("安卓枚举不到输入端点时仍给出默认麦克风", async () => {
    const { listRecognitionSources } = await loadSources("android", androidUA(13), []);
    const list = await listRecognitionSources();
    expect(list.map((item) => item.kind)).toEqual(["system", "microphone"]);
    expect(list[1].label).toBe("recognition.source.builtinMic");
  });

  it("Android 10 以下只剩麦克风", async () => {
    const { listRecognitionSources, defaultRecognitionSource } = await loadSources(
      "android",
      androidUA(9),
    );
    const list = await listRecognitionSources();
    expect(list.map((item) => item.kind)).toEqual(["microphone"]);
    expect(list[0].label).toBe("recognition.source.builtinMic");
    expect(defaultRecognitionSource().kind).toBe("microphone");
  });

  it("桌面保留桌面音频加麦克风，默认桌面音频", async () => {
    const { listRecognitionSources, defaultRecognitionSource } = await loadSources(
      "web",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    );
    const list = await listRecognitionSources();
    expect(list.map((item) => item.kind)).toEqual(["system", "microphone"]);
    expect(defaultRecognitionSource().kind).toBe("system");
  });
});
