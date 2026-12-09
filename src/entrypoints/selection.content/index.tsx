import "@/utils/zod-config"
import { defineContentScript } from "#imports"
import { getLocalConfig } from "@/utils/config/storage"
import { initI18n } from "@/utils/i18n"
import {
  clearEffectiveSiteControlUrl,
  getEffectiveSiteControlUrl,
  isSiteEnabled,
} from "@/utils/site-control"
import { setupExternalSelectionSource } from "./external-selection-source"
import { mountSelectionUI } from "./mount-selection-ui"
import "@/assets/styles/theme.css"

declare global {
  interface Window {
    __READ_FROG_SELECTION_INJECTED__?: boolean
  }
}

export default defineContentScript({
  matches: ["*://*/*", "file:///*"],
  cssInjectionMode: "ui",
  async main(ctx) {
    // Prevent double injection (manifest-based + programmatic injection)
    if (window.__READ_FROG_SELECTION_INJECTED__) return
    window.__READ_FROG_SELECTION_INJECTED__ = true

    ctx.onInvalidated(() => {
      window.__READ_FROG_SELECTION_INJECTED__ = false
      clearEffectiveSiteControlUrl()
    })

    // Check global site control
    const config = await getLocalConfig()
    const siteControlUrl = getEffectiveSiteControlUrl(window.location.href)
    if (!isSiteEnabled(siteControlUrl, config)) {
      window.__READ_FROG_SELECTION_INJECTED__ = false
      clearEffectiveSiteControlUrl()
      return
    }

    // Answer ebook bridge handshakes before the React UI finishes mounting
    const cleanupExternalSelectionSource = setupExternalSelectionSource()
    if (cleanupExternalSelectionSource) {
      ctx.onInvalidated(cleanupExternalSelectionSource)
    }

    await initI18n(config?.uiLanguage)

    void mountSelectionUI(ctx)
  },
})
