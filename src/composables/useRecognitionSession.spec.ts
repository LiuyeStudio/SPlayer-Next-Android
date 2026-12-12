import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import type { AudioInputEndpoint } from "@/services/recognition/sources";

vi.mock("@/i18n", () => ({ default: { global: { t: (key: string) => key } } }));
vi.mock("@/platform/capabilities", () => ({ platform: "android" }));
vi.mock("@/core/player", () => ({ play: vi.fn(), pause: vi.fn(), playNow: vi.fn() }));
vi.mock("@/stores/status", () => ({ useStatusStore: () => ({ isPlaying: false }) }));

import { useRecognitionSession } from "./useRecognitionSession";

/** Android 13 的 UA，决定音源里是否带桌面音频 */
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36";

const builtin: AudioInputEndpoint = {
  deviceId: "mic-builtin",
  groupId: "group-a",
  label: "麦克风",
};
const headset: AudioInputEndpoint = { deviceId: "mic-bt", groupId: "group-b", label: "AirPods" };

/** 当前枚举到的音频输入，用例改它模拟设备插拔 */
let devices: AudioInputEndpoint[] = [];

/** 模拟 MediaDevices：枚举走真实音源组装逻辑，devicechange 手动派发 */
const media = Object.assign(new EventTarget(), {
  enumerateDevices: async () => devices.map((device) => ({ kind: "audioinput", ...device })),
});

/** 原生识别 API 的可控替身 */
const recognition = {
  isSupported: vi.fn(async () => true),
  start: vi.fn(async () => undefined),
  cancel: vi.fn(async () => undefined),
  submitPcm: vi.fn(async () => undefined),
  onEvent: vi.fn(() => () => {}),
};

let session: ReturnType<typeof useRecognitionSession>;

/**
 * 挂载一个只使用识别会话的最小组件
 * @returns 挂载结果
 */
const mountSession = async () => {
  const wrapper = mount(
    defineComponent({
      setup() {
        session = useRecognitionSession();
        return () => h("div");
      },
    }),
  );
  await flushPromises();
  return wrapper;
};

describe("识别会话的音源刷新", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    devices = [builtin, headset];
    vi.stubGlobal("navigator", { userAgent: ANDROID_UA, mediaDevices: media });
    // @ts-expect-error test mock
    window.api = { recognition };
  });

  it("设备断开后菜单里不再出现该设备", async () => {
    const wrapper = await mountSession();
    expect(session.sources.value.map((item) => item.id)).toEqual([
      "system",
      "mic:mic-builtin",
      "mic:mic-bt",
    ]);

    devices = [builtin];
    media.dispatchEvent(new Event("devicechange"));
    await flushPromises();

    expect(session.sources.value.map((item) => item.id)).toEqual(["system", "mic:mic-builtin"]);
    wrapper.unmount();
  });

  it("断开的正是当前选中设备时中止识别并退回内置麦克风", async () => {
    const wrapper = await mountSession();
    const selected = session.sources.value.find((item) => item.id === "mic:mic-bt");
    if (!selected) throw new Error("缺少蓝牙麦克风音源");
    await session.start(selected);
    expect(session.phase.value).toBe("capturing");

    devices = [builtin];
    media.dispatchEvent(new Event("devicechange"));
    await flushPromises();

    expect(recognition.cancel).toHaveBeenCalled();
    expect(session.phase.value).toBe("idle");
    expect(session.source.value.id).toBe("mic:mic-builtin");
    wrapper.unmount();
  });

  it("枚举结果从占位麦克风换成真实设备时不打断采集", async () => {
    devices = [];
    const wrapper = await mountSession();
    const placeholder = session.sources.value.find((item) => item.kind === "microphone");
    if (!placeholder) throw new Error("缺少占位麦克风音源");
    expect(placeholder.id).toBe("mic:default");
    await session.start(placeholder);
    expect(session.phase.value).toBe("capturing");

    devices = [builtin];
    media.dispatchEvent(new Event("devicechange"));
    await flushPromises();

    expect(recognition.cancel).not.toHaveBeenCalled();
    expect(session.phase.value).toBe("capturing");
    expect(session.source.value.id).toBe("mic:mic-builtin");
    wrapper.unmount();
  });
});
