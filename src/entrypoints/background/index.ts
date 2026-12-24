import "@/utils/zod-config"
import type { Config, UiLanguage } from "@/types/config/config"
import { browser, defineBackground } from "#imports"
import { storageAdapter } from "@/utils/atoms/storage-adapter"
import { selectFreshTranslateProviders } from "@/utils/config/default-translate-provider"
import { CONFIG_STORAGE_KEY } from "@/utils/constants/config"
import { initI18n, setUiLanguage } from "@/utils/i18n"
import { logger } from "@/utils/logger"
import { onMessage } from "@/utils/message"
import { focusExistingOptionsTab, openOptionsPage } from "@/utils/navigation"
import { SessionCacheGroupRegistry } from "@/utils/session-cache/session-cache-group-registry"
import { runAiSegmentSubtitles } from "./ai-segmentation"
import { setupAnalyticsMessageHandlers } from "./analytics"
import { dispatchBackgroundStreamPort } from "./background-stream"
import { initializeActionIcons, registerActionIconListeners } from "./browser-action-icon"
import { ensureInitializedConfig, isFreshInstalledConfig } from "./config"
import { setUpConfigBackup } from "./config-backup"
import { initializeContextMenu, registerContextMenuListeners } from "./context-menu"
import {
  cleanupAllAiSegmentationCache,
  cleanupAllSummaryCache,
  cleanupAllTranslationCache,
  setUpDatabaseCleanup,
} from "./db-cleanup"
import { setupEdgeTTSMessageHandlers } from "./edge-tts"
import { setupHostedAiStatusHandler } from "./hosted-ai-status"
import { setupIframeInjection } from "./iframe-injection"
import { setupLLMGenerateTextMessageHandlers } from "./llm-generate-text"
import { initMockData } from "./mock-data"
import { newUserGuide } from "./new-user-guide"
import { proxyFetch } from "./proxy-fetch"
import { setupSelectionToolbarHiddenUntilReload } from "./selection-toolbar-hidden"
import { setupSidePanelMessageHandler } from "./side-panel"
import {
  setUpPdfTranslation,
  setUpSubtitlesTranslationQueue,
  setUpWebPageTranslationQueue,
} from "./translation-queues"
import { translationMessage } from "./translation-signal"
import { setupTTSPlaybackMessageHandlers } from "./tts-playback"
import { markStatisticsInstallation, setupUsageStatistics } from "./usage-statistics"

export default defineBackground({
  type: "module",
  main: () => {
    logger.info("Hello background!", { id: browser.runtime.id })
    const usageStatisticsAvailable = setupUsageStatistics()
    setupAnalyticsMessageHandlers()

    browser.runtime.onInstalled.addListener(async (details) => {
      // 清理已下线的 Google Drive 同步凭证和配置副本。
      await browser.storage.local.remove([
        "__googleDriveToken",
        "lastSyncedConfig",
        "lastSyncedConfig$",
      ])
      await ensureInitializedConfig()
      const freshConfig = await isFreshInstalledConfig()

      // 重新加载未打包扩展也会收到 install，只有新配置才打开官网。
      if (details.reason === "install" && freshConfig) {
        const statisticsAvailable = await usageStatisticsAvailable
        if (statisticsAvailable) {
          await markStatisticsInstallation()
          await openOptionsPage({ route: "/preference" })
        }
        await browser.tabs.create({
          url: "https://netxmeow.top/meowtabby/",
          active: !statisticsAvailable,
        })
      }

      // Deliberately last: probing Google Translate can hang for seconds on networks that
      // block it, and nothing above should wait for that. Awaiting inside the listener
      // keeps the service worker alive until the probe settles. Guarded by the config
      // actually being new rather than by the install reason: reloading an unpacked
      // extension reports "install" while the developer's provider choice is still in
      // storage, and a config rebuilt from defaults after failing validation during an
      // update deserves the same provider selection a fresh install gets.
      if (freshConfig) {
        await selectFreshTranslateProviders()
      }

      // Clear blog cache on extension update to fetch latest blog posts
      if (details.reason === "update") {
        logger.info("[Background] Extension updated, clearing blog cache")
        await SessionCacheGroupRegistry.removeCacheGroup("blog-fetch")
      }
    })

    onMessage("openPage", async (message) => {
      const { url, active } = message.data
      logger.info("openPage", { url, active })
      await browser.tabs.create({ url, active: active ?? true })
    })

    onMessage("openOptionsPage", async (message) => {
      logger.info("openOptionsPage", message.data)
      await openOptionsPage(message.data)
    })

    onMessage("returnToExtensionAfterLogin", async () => {
      try {
        return await focusExistingOptionsTab("/account")
      } catch (error) {
        logger.warn("returnToExtensionAfterLogin failed", error)
        return false
      }
    })

    setupSidePanelMessageHandler({
      extensionBrowser: browser,
      logger,
      registerMessageHandler: onMessage,
    })

    onMessage("aiSegmentSubtitles", async (message) => {
      try {
        return await runAiSegmentSubtitles(message.data)
      } catch (error) {
        logger.error("[Background] aiSegmentSubtitles failed", error)
        throw error
      }
    })

    browser.runtime.onConnect.addListener((port) => {
      dispatchBackgroundStreamPort(port)
    })

    onMessage("clearAllTranslationRelatedCache", async () => {
      await cleanupAllTranslationCache()
      await cleanupAllSummaryCache()
    })

    onMessage("clearAiSegmentationCache", async () => {
      await cleanupAllAiSegmentationCache()
    })

    newUserGuide()
    translationMessage()
    setupSelectionToolbarHiddenUntilReload()
    registerActionIconListeners()

    // Initialize action icons asynchronously
    void initializeActionIcons()

    // Synchronous: all queue message handlers register in the first turn of
    // the SW so wake-triggering messages are never dropped during init.
    setUpWebPageTranslationQueue()
    setUpSubtitlesTranslationQueue()
    setUpPdfTranslation()
    void setUpDatabaseCleanup()
    setUpConfigBackup()

    // Start config and i18n initialization without delaying synchronous listener
    // registration. Consumers that materialize localized config-derived data await
    // this shared barrier before reading it.
    let currentUiLanguage: UiLanguage | undefined
    const backgroundReady = (async () => {
      const config = await ensureInitializedConfig()
      currentUiLanguage = config?.uiLanguage ?? "auto"
      await initI18n(currentUiLanguage)
    })()

    // Register context menu listeners synchronously
    // This ensures listeners are registered before Chrome completes initialization
    registerContextMenuListeners(() => backgroundReady)

    proxyFetch()
    setupHostedAiStatusHandler()
    setupEdgeTTSMessageHandlers()
    setupLLMGenerateTextMessageHandlers()
    setupTTSPlaybackMessageHandlers()
    void initMockData()

    // Setup on-demand iframe injection after page translation is enabled.
    setupIframeInjection()

    // i18n bootstrap for the non-React background context. Runs after the synchronous
    // listener registration above (MV3 requires listeners before the first await). The
    // context menu resolves i18n.t at registration time,
    // so it must be created AFTER initI18n or it freezes in the wrong language.
    void (async () => {
      await backgroundReady
      void initializeContextMenu()
    })()

    // Keep background-resolved strings in the selected language when it changes.
    // The context menu re-creates itself via its own config watcher
    // (registerContextMenuListeners), so here we only drive the i18next singleton.
    storageAdapter.watch<Config>(CONFIG_STORAGE_KEY, (newConfig) => {
      void (async () => {
        await backgroundReady
        if (newConfig.uiLanguage === currentUiLanguage) return
        currentUiLanguage = newConfig.uiLanguage
        await setUiLanguage(newConfig.uiLanguage)
      })()
    })
  },
})
