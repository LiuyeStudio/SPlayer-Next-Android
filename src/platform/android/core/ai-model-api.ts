import type {
  AiModelApi,
  AiModelConfig,
  AiModelProtocol,
  AiModelSaveInput,
  AiModelState,
} from "@shared/types/ai";
import { readJsonStorage, writeJsonStorage } from "./local-storage";

/** AI 模型配置键 */
const STORAGE_KEY = "splayer:ai-models";

/** 落盘的模型配置，密钥以明文保存，只在本机 WebView 可见 */
interface PersistedAiModel {
  id: string;
  name: string;
  protocol: AiModelProtocol;
  baseUrl: string;
  model: string;
  apiKey: string;
}

/** 落盘的完整状态 */
interface PersistedAiModelState {
  models: PersistedAiModel[];
  activeModelId: string | null;
}

/**
 * 读取落盘状态
 * @returns 模型列表与激活项
 */
const load = (): PersistedAiModelState =>
  readJsonStorage<PersistedAiModelState>(STORAGE_KEY) ?? {
    models: [],
    activeModelId: null,
  };

/**
 * 保存状态
 * @param state - 待保存状态
 */
const save = (state: PersistedAiModelState): void => {
  writeJsonStorage(STORAGE_KEY, state);
};

/**
 * 转成不含密钥的公开状态
 * @param state - 落盘状态
 * @returns 渲染层可见状态
 */
const toPublicState = (state: PersistedAiModelState): AiModelState => ({
  models: state.models.map<AiModelConfig>((model) => ({
    id: model.id,
    name: model.name,
    protocol: model.protocol,
    baseUrl: model.baseUrl,
    model: model.model,
    hasApiKey: model.apiKey.length > 0,
  })),
  activeModelId: state.activeModelId,
});

/**
 * 校验并规范化输入，与主进程 `services/ai/model.ts` 的规则一致
 * @param input - 用户输入
 * @param existing - 正在编辑的旧配置
 * @returns 规范化后的落盘配置
 */
const normalize = (input: AiModelSaveInput, existing?: PersistedAiModel): PersistedAiModel => {
  const name = input.name.trim();
  const baseUrl = input.baseUrl.trim().replace(/\/+$/, "");
  const model = input.model.trim();
  if (!name || !model || !/^https?:\/\//i.test(baseUrl)) {
    throw new Error("请填写有效的模型名称、API 地址和模型 ID");
  }
  if (input.protocol !== "openai-compatible" && input.protocol !== "anthropic") {
    throw new Error("不支持的接口协议");
  }
  const apiKey = input.apiKey?.trim() || existing?.apiKey || "";
  if (!apiKey) throw new Error("请填写 API Key");
  return {
    id: existing?.id ?? crypto.randomUUID(),
    name,
    protocol: input.protocol,
    baseUrl,
    model,
    apiKey,
  };
};

/**
 * 创建 AI 模型分组实现
 *
 * Android 没有 safeStorage，密钥以明文存放在 localStorage，
 * 对外只暴露 `hasApiKey`，与桌面公开结构保持一致
 * @returns AI 模型 API
 */
export const createAiModelApi = (): AiModelApi => ({
  list: async () => toPublicState(load()),
  save: async (input) => {
    const state = load();
    const existing = input.id ? state.models.find((model) => model.id === input.id) : undefined;
    const normalized = normalize(input, existing);
    const models = existing
      ? state.models.map((model) => (model.id === normalized.id ? normalized : model))
      : [...state.models, normalized];
    // 首个模型自动激活，避免用户保存后仍需手动选择
    const activeModelId = state.activeModelId ?? normalized.id;
    const next: PersistedAiModelState = { models, activeModelId };
    save(next);
    return toPublicState(next);
  },
  remove: async (id) => {
    const state = load();
    const next: PersistedAiModelState = {
      models: state.models.filter((model) => model.id !== id),
      activeModelId: state.activeModelId === id ? null : state.activeModelId,
    };
    save(next);
    return toPublicState(next);
  },
  setActive: async (id) => {
    const state = load();
    if (id && !state.models.some((model) => model.id === id)) {
      throw new Error("模型不存在");
    }
    const next: PersistedAiModelState = { models: state.models, activeModelId: id };
    save(next);
    return toPublicState(next);
  },
});
