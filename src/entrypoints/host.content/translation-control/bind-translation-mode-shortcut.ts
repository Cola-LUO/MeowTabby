import type { Hotkey } from "@tanstack/hotkeys"
import type { TranslationMode } from "@/types/config/translate"
import { HotkeyManager } from "@tanstack/hotkeys"
import { toastManager } from "@/components/ui/base-ui/toast"
import { getLocalConfig, setLocalConfig } from "@/utils/config/storage"
import { i18n } from "@/utils/i18n"
import { logger } from "@/utils/logger"
import { sendMessage } from "@/utils/message"
import {
  isPageTranslationShortcutEmpty,
  isValidConfiguredPageTranslationShortcut,
} from "@/utils/page-translation-shortcut"
import { canEnterTranslationOnlyMode } from "@/utils/providers/translation-only-gate"

const NEXT_MODE: Record<TranslationMode, TranslationMode> = {
  bilingual: "translationOnly",
  translationOnly: "bilingual",
}

export async function bindTranslationModeShortcutKey(getActiveMode: () => TranslationMode | null) {
  const config = await getLocalConfig()
  if (!config || isPageTranslationShortcutEmpty(config.pageTranslation.modeShortcut)) {
    return () => {}
  }

  const shortcut = config.pageTranslation.modeShortcut
  if (!isValidConfiguredPageTranslationShortcut(shortcut)) {
    return () => {}
  }

  const registration = HotkeyManager.getInstance().register(
    shortcut as Hotkey,
    async () => {
      const currentConfig = await getLocalConfig()
      if (!currentConfig) return

      const activeMode = getActiveMode()
      const currentMode = activeMode ?? currentConfig.pageTranslation.mode
      const nextMode = NEXT_MODE[currentMode]

      // Entering translationOnly is blocked while the page-translate provider
      // has no markup support (translation-only-gate.ts) — keep the mode and
      // surface the reason instead.
      if (nextMode === "translationOnly" && !canEnterTranslationOnlyMode(currentConfig)) {
        toastManager.add({
          type: "info",
          title: i18n.t("options.translation.preference.translationMode.microsoftNotSupported"),
        })
        return
      }

      await setLocalConfig({
        ...currentConfig,
        pageTranslation: {
          ...currentConfig.pageTranslation,
          mode: nextMode,
        },
      })

      if (activeMode) {
        void sendMessage("switchPageTranslationMode", { mode: nextMode }).catch((error) =>
          logger.warn("Failed to switch page translation mode", error),
        )
      }

      const modeName = i18n.t(`options.translation.preference.translationMode.mode.${nextMode}`)
      toastManager.add({
        type: "info",
        title: i18n.t("options.translation.preference.translationMode.switched", [modeName]),
      })
    },
    {
      ignoreInputs: true,
      preventDefault: true,
      stopPropagation: true,
    },
  )

  return () => {
    registration.unregister()
  }
}
