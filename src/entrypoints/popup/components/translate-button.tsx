import { useAtom, useAtomValue, useSetAtom } from "jotai"
import { Button } from "@/components/ui/base-ui/button"
import { Kbd, KbdGroup } from "@/components/ui/base-ui/kbd"
import { ANALYTICS_FEATURE, ANALYTICS_SURFACE } from "@/types/analytics"
import { createFeatureUsageContext } from "@/utils/analytics"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import { formatHotkeyParts } from "@/utils/os.ts"
import { isPageTranslationShortcutEmpty } from "@/utils/page-translation-shortcut"
import { cn } from "@/utils/styles/utils"
import { activePageTranslationModeAtom, isPageTranslatedAtom } from "../atoms/auto-translate"
import { isIgnoreTabAtom } from "../atoms/ignore"
import { isCurrentSiteInBlacklistAtom, isCurrentSiteInWhitelistAtom } from "../atoms/site-control"

export default function TranslateButton({
  tabId,
  className,
}: {
  tabId?: number
  className?: string
}) {
  const [isPageTranslated, setIsPageTranslated] = useAtom(isPageTranslatedAtom)
  const setActiveMode = useSetAtom(activePageTranslationModeAtom)
  const isIgnoreTab = useAtomValue(isIgnoreTabAtom)
  const translateConfig = useAtomValue(configFieldsAtomMap.pageTranslation)
  const { mode } = useAtomValue(configFieldsAtomMap.siteControl)
  const isCurrentSiteInWhitelist = useAtomValue(isCurrentSiteInWhitelistAtom)
  const isCurrentSiteInBlacklist = useAtomValue(isCurrentSiteInBlacklistAtom)

  const toggleTranslation = () => {
    if (tabId === undefined) return
    const nextEnabled = !isPageTranslated
    void sendMessage("tryToSetEnablePageTranslationByTabId", {
      tabId,
      enabled: nextEnabled,
      ...(nextEnabled && { mode: translateConfig.mode }),
      analyticsContext: nextEnabled
        ? createFeatureUsageContext(ANALYTICS_FEATURE.PAGE_TRANSLATION, ANALYTICS_SURFACE.POPUP)
        : undefined,
    })

    setActiveMode(nextEnabled ? translateConfig.mode : null)
    setIsPageTranslated(nextEnabled)
  }

  const isSiteBlocked = mode === "whitelist" ? !isCurrentSiteInWhitelist : isCurrentSiteInBlacklist
  const isDisabled = isIgnoreTab || isSiteBlocked
  const shortcutParts = isPageTranslationShortcutEmpty(translateConfig.page.shortcut)
    ? []
    : formatHotkeyParts(translateConfig.page.shortcut)

  return (
    <Button
      onClick={toggleTranslation}
      disabled={isDisabled}
      className={cn(
        "h-9 min-w-0 rounded-2xl px-3 text-[13px] font-semibold transition-transform duration-150 ease-out active:scale-[0.97]",
        isPageTranslated
          ? "border border-amber-500/30 bg-amber-500/15 text-[#92400e] hover:bg-amber-500/20 dark:text-[#fcd34d]"
          : "border-0 bg-[linear-gradient(135deg,#FFA72B_0%,#F08200_100%)] text-white shadow-[0_4px_12px_-3px_rgba(240,130,0,0.36)] hover:brightness-[1.03]",
        className,
      )}
    >
      <span className="flex max-w-full min-w-0 items-center justify-center gap-2">
        <span className="min-w-0 truncate">
          {isPageTranslated ? i18n.t("popup.showOriginal") : i18n.t("popup.translate")}
        </span>
        {!isPageTranslated && shortcutParts.length > 0 && (
          <KbdGroup className="shrink-0 rounded-lg bg-black/18 px-1.5 py-0.5">
            {shortcutParts.map((part) => (
              <Kbd
                key={part}
                className="h-4 min-w-0 bg-transparent px-0 font-mono text-[11px] text-white"
              >
                {part}
              </Kbd>
            ))}
          </KbdGroup>
        )}
      </span>
    </Button>
  )
}
