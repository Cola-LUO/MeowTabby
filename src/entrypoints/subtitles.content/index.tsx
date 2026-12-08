import "@/utils/zod-config"
import { defineContentScript } from "#imports"
import { getLocalConfig } from "@/utils/config/storage"
import { initI18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import { getEffectiveSiteControlUrl, isSiteEnabled } from "@/utils/site-control"
import { subtitlesContentScriptMatches } from "./content-script-matches"

declare global {
  interface Window {
    __MEOWTABBY_SUBTITLES_INJECTED__?: boolean
  }
}

export default defineContentScript({
  matches: subtitlesContentScriptMatches,
  allFrames: true,
  cssInjectionMode: "manifest",
  async main(ctx) {
    if (window.__MEOWTABBY_SUBTITLES_INJECTED__) return
    window.__MEOWTABBY_SUBTITLES_INJECTED__ = true

    const config = await getLocalConfig()
    if (!config?.videoSubtitles?.enabled) {
      window.__MEOWTABBY_SUBTITLES_INJECTED__ = false
      return
    }
    const frameUrl = getEffectiveSiteControlUrl(window.location.href)
    let pageUrl = frameUrl
    if (window !== window.top) {
      try {
        pageUrl = (await sendMessage("getSenderTabUrl")) ?? frameUrl
      } catch {
        // 扩展刚更新时后台可能暂不可达，仍保留当前页面的禁用规则。
      }
    }
    if (
      !isSiteEnabled(pageUrl, config) ||
      (config.siteControl.mode !== "whitelist" && !isSiteEnabled(frameUrl, config))
    ) {
      window.__MEOWTABBY_SUBTITLES_INJECTED__ = false
      return
    }

    await initI18n(config.uiLanguage)

    ctx.onInvalidated(() => {
      window.__MEOWTABBY_SUBTITLES_INJECTED__ = false
    })

    const { bootstrapSubtitlesRuntime } = await import("./runtime")
    bootstrapSubtitlesRuntime(ctx)
  },
})
