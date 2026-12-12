<script setup lang="ts">
import { defaultUpdateMirrors } from "@shared/defaults/settings";
import { useSettingsStore } from "@/stores/settings";

defineOptions({ inheritAttrs: false });

const { t } = useI18n();
const settings = useSettingsStore();

const open = ref(false);
/** 编辑副本，确认后才写回配置 */
const mirrors = ref<string[]>([]);

watch(open, (value) => {
  if (value) mirrors.value = [...settings.system.update.mirrors];
});

/** 追加一条空白地址，由用户填写 */
const addMirror = (): void => {
  mirrors.value.push("");
};

/**
 * 删除指定行
 * @param index - 行号
 */
const removeMirror = (index: number): void => {
  mirrors.value.splice(index, 1);
};

/** 恢复内置默认加速地址 */
const restoreDefaults = (): void => {
  mirrors.value = [...defaultUpdateMirrors];
};

/** 去掉空白与重复项后写回配置，留空即直连 GitHub */
const handleConfirm = async (): Promise<void> => {
  const next = [...new Set(mirrors.value.map((item) => item.trim()).filter(Boolean))];
  await settings.setSystem("update.mirrors", next);
  open.value = false;
};
</script>

<template>
  <SButton type="primary" variant="secondary" size="small" @click="open = true">
    {{ t("settings.updateMirror.button") }}
  </SButton>
  <SDialog
    v-model:open="open"
    :title="t('settings.updateMirror.label')"
    :description="t('settings.updateMirror.hint')"
    width="540px"
  >
    <div class="flex flex-col gap-2 pt-1">
      <div v-for="(_, index) in mirrors" :key="index" class="flex items-center gap-2">
        <SInput
          v-model="mirrors[index]"
          :placeholder="t('settings.updateMirror.placeholder')"
          class="flex-1"
        />
        <SButton variant="tertiary" circle :size="34" @click="removeMirror(index)">
          <template #icon><IconLucideTrash2 /></template>
        </SButton>
      </div>
      <p v-if="mirrors.length === 0" class="text-sm text-on-surface-variant/60">
        {{ t("settings.updateMirror.empty") }}
      </p>
      <SButton variant="secondary" size="small" class="self-start" @click="addMirror">
        <template #icon><IconLucidePlus /></template>
        {{ t("settings.updateMirror.add") }}
      </SButton>
    </div>

    <template #footer="{ close }">
      <SButton variant="secondary" @click="restoreDefaults">
        {{ t("settings.updateMirror.restore") }}
      </SButton>
      <div class="flex-1" />
      <SButton variant="secondary" @click="close">{{ t("common.cancel") }}</SButton>
      <SButton type="primary" @click="handleConfirm">{{ t("common.save") }}</SButton>
    </template>
  </SDialog>
</template>
