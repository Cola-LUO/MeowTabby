import "@/utils/zod-config"
import type { Config } from "@/types/config/config"
import type { ThemeMode } from "@/types/config/theme"
import type { TranslationMode } from "@/types/config/translate"
import { QueryClientProvider } from "@tanstack/react-query"
import { Provider as JotaiProvider } from "jotai"
import { useHydrateAtoms } from "jotai/utils"
import * as React from "react"
import { browser } from "#imports"
import { ThemeProvider } from "@/components/providers/theme-provider"
import { RecoveryBoundary } from "@/components/recovery/recovery-boundary"
import { ToastProvider } from "@/components/ui/base-ui/toast"
import { TooltipProvider } from "@/components/ui/base-ui/tooltip"
import { configAtom } from "@/utils/atoms/config"
import { baseThemeModeAtom } from "@/utils/atoms/theme"
import { getLocalConfig } from "@/utils/config/storage"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { initI18n } from "@/utils/i18n"
import { LocaleBoundary } from "@/utils/i18n/locale-boundary"
import { sendMessage } from "@/utils/message"
import { getPageTranslationEnabled } from "@/utils/page-translation-state"
import { renderPersistentReactRoot } from "@/utils/react-root"
import { queryClient } from "@/utils/tanstack-query"
import { getLocalThemeMode } from "@/utils/theme"
import App from "./app"
import {
  activePageTranslationModeAtom,
  isUrlInAutoTranslatePatterns,
  isCurrentSiteInPatternsAtom,
  isPageTranslatedAtom,
} from "./atoms/auto-translate"
import { isIgnoreTabAtom, isIgnoreUrl } from "./atoms/ignore"
import {
  isCurrentSiteInBlacklistAtom,
  isCurrentSiteInWhitelistAtom,
  isInSiteControlList,
} from "./atoms/site-control"
import "@fontsource-variable/inter/index.css"
import "@/assets/styles/text-small.css"
import "@/assets/styles/theme.css"
import "./style.css"

function HydrateAtoms({
  initialValues,
  children,
}: {
  initialValues: [
    [typeof configAtom, Config],
    [typeof isPageTranslatedAtom, boolean],
    [typeof activePageTranslationModeAtom, TranslationMode | null],
    [typeof isCurrentSiteInPatternsAtom, boolean],
    [typeof isIgnoreTabAtom, boolean],
    [typeof isCurrentSiteInWhitelistAtom, boolean],
    [typeof isCurrentSiteInBlacklistAtom, boolean],
    [typeof baseThemeModeAtom, ThemeMode],
  ]
  children: React.ReactNode
}) {
  useHydrateAtoms(initialValues)
  return children
}

async function getPopupConfig() {
  const config = (await getLocalConfig()) ?? DEFAULT_CONFIG
  await initI18n(config.uiLanguage)
  return config
}

async function getPopupTabState() {
  const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true })
  const tabId = activeTab?.id
  const isPageTranslated = tabId !== undefined && (await getPageTranslationEnabled(tabId))
  const activeMode =
    isPageTranslated && tabId !== undefined
      ? await sendMessage("getPageTranslationMode", undefined, { tabId, frameId: 0 }).catch(
          () => null,
        )
      : null

  return { tabId, activeTabUrl: activeTab?.url ?? "", isPageTranslated, activeMode }
}

async function initApp() {
  const root = document.getElementById("root")!
  root.className = "text-base antialiased w-[320px] min-w-full bg-background"

  const [config, themeMode, { tabId, activeTabUrl, isPageTranslated, activeMode }] =
    await Promise.all([getPopupConfig(), getLocalThemeMode(), getPopupTabState()])
  const isInPatterns = isUrlInAutoTranslatePatterns(config.pageTranslation, activeTabUrl)
  const isIgnoreTab = isIgnoreUrl(activeTabUrl)
  const isInWhitelist = activeTabUrl
    ? isInSiteControlList(config.siteControl.whitelistPatterns, activeTabUrl)
    : false
  const isInBlacklist = activeTabUrl
    ? isInSiteControlList(config.siteControl.blacklistPatterns, activeTabUrl)
    : false

  renderPersistentReactRoot(
    root,
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <JotaiProvider>
          <HydrateAtoms
            initialValues={[
              [configAtom, config],
              [isPageTranslatedAtom, isPageTranslated],
              [activePageTranslationModeAtom, activeMode],
              [isCurrentSiteInPatternsAtom, isInPatterns],
              [isIgnoreTabAtom, isIgnoreTab],
              [isCurrentSiteInWhitelistAtom, isInWhitelist],
              [isCurrentSiteInBlacklistAtom, isInBlacklist],
              [baseThemeModeAtom, themeMode],
            ]}
          >
            <ThemeProvider>
              <TooltipProvider>
                <LocaleBoundary>
                  <ToastProvider>
                    <RecoveryBoundary>
                      <App tabId={tabId} />
                    </RecoveryBoundary>
                  </ToastProvider>
                </LocaleBoundary>
              </TooltipProvider>
            </ThemeProvider>
          </HydrateAtoms>
        </JotaiProvider>
      </QueryClientProvider>
    </React.StrictMode>,
  )
}

void initApp()
