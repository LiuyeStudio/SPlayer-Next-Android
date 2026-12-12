<script setup lang="ts">
import type {
  PluginAction,
  PluginInfo,
  PluginQuality,
  PluginSearchResult,
  SourceCapability,
} from "@shared/types/plugin";
import { pluginErrorText } from "@/utils/pluginMessage";
import { supportsSearch } from "@/utils/pluginCapability";

const props = defineProps<{ open: boolean; info: PluginInfo | null }>();
const emit = defineEmits<{ (event: "update:open", value: boolean): void }>();

const { t } = useI18n();

/** 测试结果状态：进行中 / 成功 / 失败 / 未声明搜索能力 */
type TestState = "running" | "ok" | "fail" | "skip";

interface Row {
  source: string;
  name: string;
  actions: PluginAction[];
  qualities: PluginQuality[];
  /** 是否声明了 musicSearch，决定这一行能不能测出延迟 */
  searchable: boolean;
  state: TestState;
  /** 本次请求的实测往返耗时，单位毫秒 */
  ms?: number;
  /** 命中的候选条数 */
  hits?: number;
  /** 首条命中曲名，用来佐证请求确实打到了平台 */
  firstTitle?: string;
  /** 失败原因，已剥掉 IPC 前缀与推测性尾句 */
  error?: string;
}

/** 单次请求的超时上限，插件自身还有 20s 上限，这里再兜一层，避免整轮卡住 */
const CONNECT_TIMEOUT_MS = 5000;

/** 超时错误的固定标识，展示层据此换成当前语言的文案 */
const TIMEOUT_ERROR = "PLUGIN_TEST_TIMEOUT";

/** 测试用搜索词，选一首各平台都有的歌，便于横向对比 */
const PROBE_KEYWORD = "晴天";

/** 音质码到 i18n key 后缀的映射，插件上报的音质标识带连字符，不能直接拼进 key */
const QUALITY_KEYS: Record<PluginQuality, string> = {
  "hi-res": "hiRes",
  lossless: "lossless",
  hq: "hq",
  sq: "sq",
  lq: "lq",
};

const rows = ref<Row[]>([]);
const running = ref(false);

const sources = computed<Record<string, SourceCapability>>(() => {
  const status = props.info?.status;
  return status?.state === "ready" ? status.sources : {};
});

/**
 * 给单次探测请求加超时
 * @param task - 待执行的插件请求
 * @returns 请求结果；超时抛出带 TIMEOUT_ERROR 标识的错误
 */
const withTimeout = async <T,>(task: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(TIMEOUT_ERROR)), CONNECT_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/**
 * 把失败原因整理成一行可展示文案
 * @param error - 探测请求抛出的异常
 * @returns 超时走本地化文案，其余用清洗后的插件原始错误
 */
const reasonOf = (error: unknown): string => {
  if (error instanceof Error && error.message === TIMEOUT_ERROR) {
    return t("settings.plugins.test.reason.timeout");
  }
  return pluginErrorText(error) || t("settings.plugins.test.reason.unknown");
};

/** 逐源各打一次轻量搜索，各自计时，互不影响 */
const runTest = async (): Promise<void> => {
  const pluginId = props.info?.manifest.id;
  if (!pluginId) return;
  running.value = true;
  rows.value = Object.entries(sources.value).map(([source, capability]): Row => {
    const searchable = supportsSearch(capability);
    return {
      source,
      name: capability.name || source,
      actions: capability.actions ?? [],
      qualities: capability.qualities ?? [],
      searchable,
      state: searchable ? "running" : "skip",
    };
  });

  await Promise.all(
    rows.value.map(async (row) => {
      if (!row.searchable) return;

      const started = Date.now();
      try {
        const result = await withTimeout<PluginSearchResult>(
          window.api.plugins.search({
            pluginId,
            source: row.source,
            keyword: PROBE_KEYWORD,
            page: 1,
            limit: 10,
          }),
        );
        row.ms = Date.now() - started;
        row.hits = result.items.length;
        row.firstTitle = result.items[0]?.title;
        row.state = "ok";
      } catch (error) {
        row.error = reasonOf(error);
        row.state = "fail";
      }
    }),
  );

  running.value = false;
};

watch(
  () => props.open,
  (open) => {
    if (open) void runTest();
    else rows.value = [];
  },
  { immediate: true },
);

watch(
  () => props.info?.status,
  () => {
    if (props.open && !running.value) void runTest();
  },
);

const empty = computed(() => !running.value && rows.value.length === 0);

const searchableTotal = computed(() => rows.value.filter((row) => row.searchable).length);

const reachable = computed(() => rows.value.filter((row) => row.state === "ok").length);

/**
 * 行内的延迟文案：成功报实测毫秒，进行中报测试中，失败报原因，跳过时说明为什么没测
 * @param row - 当前音源的结果行
 * @returns 一行状态文案
 */
const latencyOf = (row: Row): string => {
  switch (row.state) {
    case "running":
      return t("settings.plugins.test.testing");
    case "ok":
      return `${Math.round(row.ms ?? 0)} ms`;
    case "fail":
      return row.error || t("settings.plugins.test.reason.unknown");
    default:
      return t("settings.plugins.test.skipSearch");
  }
};

/**
 * 命中详情：说明这次搜索真的通到了平台
 * @param row - 当前音源的结果行
 * @returns 命中条数与首条曲名，未成功时为空
 */
const detailOf = (row: Row): string => {
  if (row.state !== "ok") return "";
  if (!row.hits) return t("settings.plugins.test.searchEmpty");
  return t("settings.plugins.test.searchOk", { count: row.hits, name: row.firstTitle ?? "" });
};

/**
 * 拼出该音源支持的音质名
 * @param qualities - 插件声明的音质
 * @returns 以间隔点分隔的音质名
 */
const qualityText = (qualities: PluginQuality[]): string =>
  qualities
    .map((quality) => t(`settings.plugins.test.qualityName.${QUALITY_KEYS[quality]}`))
    .join(" · ");

/**
 * 读取动作的展示名
 * @param action - 插件声明支持的动作
 * @returns 当前语言下的能力名
 */
const actionText = (action: PluginAction): string => t(`settings.plugins.test.action.${action}`);
</script>

<template>
  <SDialog
    :open="open"
    :title="t('settings.plugins.test.title')"
    :description="t('settings.plugins.test.subtitle')"
    width="min(520px, calc(100vw - 2rem))"
    @update:open="emit('update:open', $event)"
  >
    <div class="flex flex-col gap-3">
      <p v-if="empty" class="m-0 text-sm text-on-surface-variant/60">
        {{ t("settings.plugins.test.noSources") }}
      </p>

      <div
        v-for="row in rows"
        :key="row.source"
        class="flex flex-col gap-2 rounded-xl border border-solid border-outline-variant/25 bg-on-surface/4 px-3 py-2.5"
      >
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span class="min-w-0 break-words text-sm font-semibold text-on-surface">
            {{ row.name }}
          </span>
          <STag size="tiny" round variant="soft" type="primary">{{ row.source }}</STag>
          <STag size="tiny" round variant="soft" :type="row.searchable ? 'success' : 'default'">
            {{
              t(
                row.searchable
                  ? "settings.plugins.test.supportSearch"
                  : "settings.plugins.test.noSearch",
              )
            }}
          </STag>
        </div>

        <div class="flex items-start gap-2 text-xs">
          <span class="shrink-0 text-on-surface-variant/50">
            {{ t("settings.plugins.test.latency") }}
          </span>
          <SLoading v-if="row.state === 'running'" class="mt-0.5 size-3.5 shrink-0" />
          <IconMaterialSymbolsCheckCircleRounded
            v-else-if="row.state === 'ok'"
            class="mt-0.5 size-3.5 shrink-0 text-green-600"
          />
          <IconMaterialSymbolsCancelRounded
            v-else-if="row.state === 'fail'"
            class="mt-0.5 size-3.5 shrink-0 text-red-500"
          />
          <IconLucideMinus v-else class="mt-0.5 size-3.5 shrink-0 text-on-surface-variant/40" />
          <span
            :title="latencyOf(row)"
            class="min-w-0 flex-1 break-words leading-relaxed"
            :class="
              row.state === 'fail'
                ? 'text-red-500'
                : row.state === 'ok'
                  ? 'font-medium text-on-surface'
                  : 'text-on-surface-variant'
            "
          >
            {{ latencyOf(row) }}
          </span>
        </div>

        <p
          v-if="detailOf(row)"
          class="m-0 break-words text-xs leading-relaxed text-on-surface-variant/60"
        >
          {{ detailOf(row) }}
        </p>

        <div v-if="row.actions.length || row.qualities.length" class="flex flex-wrap gap-1">
          <STag
            v-for="action in row.actions"
            :key="action"
            size="tiny"
            round
            variant="soft"
            type="default"
          >
            {{ actionText(action) }}
          </STag>
          <STag v-if="row.qualities.length" size="tiny" round variant="soft" type="default">
            {{ t("settings.plugins.test.quality", { list: qualityText(row.qualities) }) }}
          </STag>
        </div>
      </div>

      <p v-if="!running && rows.length" class="m-0 text-xs text-on-surface-variant/50">
        {{
          searchableTotal
            ? t("settings.plugins.test.summary", { ok: reachable, total: searchableTotal })
            : t("settings.plugins.test.noSearchableSources")
        }}
      </p>
    </div>

    <template #footer="{ close }">
      <SButton variant="secondary" :disabled="running" @click="runTest">
        {{ running ? t("settings.plugins.test.running") : t("settings.plugins.test.run") }}
      </SButton>
      <SButton variant="filled" @click="close">{{ t("common.close") }}</SButton>
    </template>
  </SDialog>
</template>
