<script setup lang="ts">
import type { PluginInfo, PluginQuality, PluginSearchResult } from "@shared/types/plugin";
import type { Track } from "@shared/types/player";
import { formatElapsed, pluginErrorText } from "@/utils/pluginMessage";

const props = defineProps<{ open: boolean; info: PluginInfo | null }>();
const emit = defineEmits<{ (event: "update:open", value: boolean): void }>();

const { t } = useI18n();

/** 测试动作状态：未开始 / 进行中 / 通过 / 失败 / 不适用 */
type TestState = "idle" | "running" | "ok" | "fail" | "skip";

interface Row {
  source: string;
  name: string;
  actions: string[];
  search: TestState;
  searchNote: string;
  url: TestState;
  urlNote: string;
}

/** 单步测试的超时上限，插件动作本身有 20s 上限，这里再兜一层 */
const STEP_TIMEOUT_MS = 25_000;

/** 取播放地址时优先尝试的音质，插件未声明时回落到 hq */
const QUALITY_ORDER: PluginQuality[] = ["hi-res", "lossless", "hq", "sq", "lq"];

/** 测试用搜索词，选一首各平台都有的歌，便于对比结果 */
const PROBE_KEYWORD = "晴天";

const rows = ref<Row[]>([]);
const running = ref(false);
const totalMs = ref(0);

const sources = computed<Record<string, { name: string; actions: string[] }>>(() =>
  props.info?.status.state === "ready" ? props.info.status.sources : {},
);

/** 给任意 Promise 加超时，避免插件无响应时整轮卡住 */
const withTimeout = async <T,>(task: Promise<T>, label: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} 超时`)), STEP_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/** 插件搜索结果的曲目转成取址需要的 musicInfo */
const toMusicInfo = (track: Track): { songmid: string; [key: string]: unknown } => ({
  id: track.id,
  songmid: track.id,
  songId: track.id,
  name: track.title,
  singer: track.artists.map((artist) => artist.name).join("/"),
  albumName: track.album?.name ?? "",
  meta: { songId: track.id, picUrl: track.cover ?? null },
});

/** 取 URL 的主机名，用于结果里给出可读信息 */
const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/**
 * 拼出「文案 · 耗时」形式的行内说明
 * @param text - 该步骤的结果文案
 * @param ms - 该步骤耗时
 * @returns 展示用说明文本
 */
const noteOf = (text: string, ms: number): string => `${text} · ${formatElapsed(ms)}`;

/** 逐源执行搜索与取址测试，结果实时回填到行上 */
const runTest = async (): Promise<void> => {
  const pluginId = props.info?.manifest.id;
  if (!pluginId) return;
  running.value = true;
  totalMs.value = 0;
  const startedAll = Date.now();
  rows.value = Object.entries(sources.value).map(([source, capability]) => ({
    source,
    name: capability.name || source,
    actions: capability.actions ?? [],
    search: capability.actions?.includes("musicSearch") ? "running" : "skip",
    searchNote: capability.actions?.includes("musicSearch")
      ? ""
      : t("settings.plugins.test.skipSearch"),
    url: capability.actions?.includes("musicUrl") ? "running" : "skip",
    urlNote: capability.actions?.includes("musicUrl") ? "" : t("settings.plugins.test.skipUrl"),
  }));

  await Promise.all(
    rows.value.map(async (row) => {
      let picked: Track | undefined;
      if (row.search === "running") {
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
            `${row.source} 搜索`,
          );
          const elapsed = Date.now() - started;
          const first = result.items[0];
          if (first) {
            picked = first;
            row.search = "ok";
            row.searchNote = noteOf(
              t("settings.plugins.test.searchOk", {
                count: result.items.length,
                name: first.title,
              }),
              elapsed,
            );
          } else {
            row.search = "fail";
            row.searchNote = noteOf(t("settings.plugins.test.searchEmpty"), elapsed);
          }
        } catch (error) {
          row.search = "fail";
          row.searchNote = noteOf(
            pluginErrorText(error) || t("settings.plugins.test.searchFail"),
            Date.now() - started,
          );
        }
      }

      if (row.url !== "running") return;
      if (!picked) {
        // 没有搜索动作的源拿占位 id 试一次，能取到地址就说明取址链路通了
        picked =
          row.search === "skip"
            ? ({ id: "1", title: PROBE_KEYWORD, artists: [] } as unknown as Track)
            : undefined;
      }
      if (!picked) {
        row.url = "skip";
        row.urlNote = t("settings.plugins.test.urlNoSong");
        return;
      }

      const started = Date.now();
      try {
        const quality = QUALITY_ORDER[2];
        const result = await withTimeout(
          window.api.plugins.resolveUrl({
            pluginId,
            source: row.source,
            quality,
            musicInfo: toMusicInfo(picked),
          }),
          `${row.source} 取址`,
        );
        const elapsed = Date.now() - started;
        if (result?.url) {
          row.url = "ok";
          row.urlNote = noteOf(
            t("settings.plugins.test.urlOk", { host: hostOf(result.url) }),
            elapsed,
          );
        } else {
          row.url = "fail";
          row.urlNote = noteOf(t("settings.plugins.test.urlFail"), elapsed);
        }
      } catch (error) {
        row.url = "fail";
        row.urlNote = noteOf(
          pluginErrorText(error) || t("settings.plugins.test.urlFail"),
          Date.now() - started,
        );
      }
    }),
  );

  totalMs.value = Date.now() - startedAll;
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

const passed = computed(
  () => rows.value.filter((row) => row.search === "ok" || row.url === "ok").length,
);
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
        <div class="flex items-center gap-2">
          <span class="text-sm font-semibold text-on-surface">{{ row.name }}</span>
          <STag size="tiny" round variant="soft" type="primary">{{ row.source }}</STag>
          <STag
            v-for="action in row.actions"
            :key="action"
            size="tiny"
            round
            variant="soft"
            type="default"
          >
            {{ action }}
          </STag>
        </div>

        <div class="flex items-start gap-2 text-xs">
          <span class="w-14 shrink-0 text-on-surface-variant/50">
            {{ t("settings.plugins.test.search") }}
          </span>
          <SLoading v-if="row.search === 'running'" class="mt-0.5 size-3.5 shrink-0" />
          <IconMaterialSymbolsCheckCircleRounded
            v-else-if="row.search === 'ok'"
            class="mt-0.5 size-3.5 shrink-0 text-green-600"
          />
          <IconMaterialSymbolsCancelRounded
            v-else-if="row.search === 'fail'"
            class="mt-0.5 size-3.5 shrink-0 text-red-500"
          />
          <IconLucideMinus v-else class="mt-0.5 size-3.5 shrink-0 text-on-surface-variant/40" />
          <span
            :title="row.searchNote"
            class="min-w-0 flex-1 whitespace-pre-wrap break-words leading-relaxed text-on-surface-variant"
          >
            {{ row.searchNote || "—" }}
          </span>
        </div>

        <div class="flex items-start gap-2 text-xs">
          <span class="w-14 shrink-0 text-on-surface-variant/50">
            {{ t("settings.plugins.test.url") }}
          </span>
          <SLoading v-if="row.url === 'running'" class="mt-0.5 size-3.5 shrink-0" />
          <IconMaterialSymbolsCheckCircleRounded
            v-else-if="row.url === 'ok'"
            class="mt-0.5 size-3.5 shrink-0 text-green-600"
          />
          <IconMaterialSymbolsCancelRounded
            v-else-if="row.url === 'fail'"
            class="mt-0.5 size-3.5 shrink-0 text-red-500"
          />
          <IconLucideMinus v-else class="mt-0.5 size-3.5 shrink-0 text-on-surface-variant/40" />
          <span
            :title="row.urlNote"
            class="min-w-0 flex-1 whitespace-pre-wrap break-words leading-relaxed text-on-surface-variant"
          >
            {{ row.urlNote || "—" }}
          </span>
        </div>
      </div>

      <p v-if="rows.length && !running" class="m-0 text-xs text-on-surface-variant/50">
        {{
          t("settings.plugins.test.summary", {
            passed,
            total: rows.length,
            time: formatElapsed(totalMs),
          })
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
