import type { TranslationMode as TranslationModeType } from "@/types/config/translate"
import { Icon } from "@iconify/react"
import { useAtom, useAtomValue } from "jotai"
import { Kbd, KbdGroup } from "@/components/ui/base-ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/base-ui/tooltip"
import { configAtom, configFieldsAtomMap } from "@/utils/atoms/config"
import { i18n } from "@/utils/i18n"
import { logger } from "@/utils/logger"
import { sendMessage } from "@/utils/message"
import { formatHotkeyParts } from "@/utils/os"
import { isPageTranslationShortcutEmpty } from "@/utils/page-translation-shortcut"
import { canEnterTranslationOnlyMode } from "@/utils/providers/translation-only-gate"
import { cn } from "@/utils/styles/utils"
import { activePageTranslationModeAtom, isPageTranslatedAtom } from "../atoms/auto-translate"

function TranslationOnlyIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="1em"
      height="1em"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="5" width="16" height="14" rx="2.5" />
      <path d="M8 10h8M8 14h5" />
    </svg>
  )
}

const MODE_OPTIONS: Array<{
  value: TranslationModeType
  renderIcon: () => React.ReactNode
}> = [
  {
    value: "bilingual",
    renderIcon: () => <Icon icon="garden:translation-exists-stroke-16" className="size-3.5" />,
  },
  {
    value: "translationOnly",
    renderIcon: () => <TranslationOnlyIcon className="size-3.5" />,
  },
]

const MODE_TOOLTIP_KEY = {
  bilingual: {
    current: "popup.translationModeToggle.tooltip.bilingual.current",
    action: "popup.translationModeToggle.tooltip.bilingual.action",
  },
  translationOnly: {
    current: "popup.translationModeToggle.tooltip.translationOnly.current",
    action: "popup.translationModeToggle.tooltip.translationOnly.action",
  },
} as const

export default function TranslationModeSelector({ tabId }: { tabId?: number }) {
  const [translateConfig, setTranslateConfig] = useAtom(configFieldsAtomMap.pageTranslation)
  const [activeMode, setActiveMode] = useAtom(activePageTranslationModeAtom)
  const isPageTranslated = useAtomValue(isPageTranslatedAtom)
  const config = useAtomValue(configAtom)
  const currentMode = (isPageTranslated && activeMode) || translateConfig.mode
  const nextMode: TranslationModeType =
    currentMode === "bilingual" ? "translationOnly" : "bilingual"
  const tooltipKey = MODE_TOOLTIP_KEY[currentMode]
  // Entering translationOnly is blocked while the page-translate provider has
  // no markup support (translation-only-gate.ts). Native `disabled` would
  // swallow the hover events the tooltip needs, so the button stays focusable
  // and the click becomes a no-op with the reason shown in the tooltip.
  const translationOnlyBlocked = !canEnterTranslationOnlyMode(config)
  const nextModeBlocked = nextMode === "translationOnly" && translationOnlyBlocked
  const actionLabel = i18n.t(tooltipKey.action)
  const shortcutParts = isPageTranslationShortcutEmpty(translateConfig.modeShortcut)
    ? []
    : formatHotkeyParts(translateConfig.modeShortcut)

  const handleSelectMode = (targetMode: TranslationModeType) => {
    if (targetMode === currentMode) return
    if (targetMode === "translationOnly" && translationOnlyBlocked) return
    void setTranslateConfig({ mode: targetMode }).catch((error) =>
      logger.warn("Failed to save page translation mode", error),
    )
    if (isPageTranslated && tabId !== undefined) {
      setActiveMode(targetMode)
      void sendMessage("switchPageTranslationMode", { tabId, mode: targetMode }).catch((error) =>
        logger.warn("Failed to switch page translation mode", error),
      )
    }
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            role="group"
            aria-label={actionLabel}
            className="relative grid w-[80px] shrink-0 grid-cols-2 rounded-full border border-black/8 bg-neutral-100 p-[3px] dark:border-white/10 dark:bg-[#242429]"
          />
        }
      >
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc(50%-3px)] rounded-full bg-white shadow-xs transition-transform duration-150 ease-out dark:bg-[#222226]",
            currentMode === "translationOnly" ? "translate-x-full" : "translate-x-0",
          )}
        />
        {MODE_OPTIONS.map((option) => {
          const isActive = currentMode === option.value
          const isOptionBlocked = option.value === "translationOnly" && translationOnlyBlocked

          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={isActive}
              aria-disabled={isOptionBlocked || undefined}
              onClick={() => handleSelectMode(option.value)}
              className={cn(
                "relative z-10 flex h-7 items-center justify-center rounded-full transition-colors duration-150",
                isActive
                  ? "text-[#262629] dark:text-[#ececee]"
                  : "text-neutral-500 hover:text-[#262629] dark:text-neutral-400 dark:hover:text-[#ececee]",
                isOptionBlocked ? "cursor-not-allowed opacity-45" : "cursor-pointer",
              )}
            >
              {option.renderIcon()}
            </button>
          )
        })}
      </TooltipTrigger>
      <TooltipContent>
        {/* The blocked-reason line is much longer than the mode labels; let it
            wrap inside the 320px popup instead of forcing one clipped line. */}
        <div className={cn("whitespace-nowrap", nextModeBlocked && "max-w-64 whitespace-normal")}>
          <p>{i18n.t(tooltipKey.current)}</p>
          {nextModeBlocked ? (
            <p>{i18n.t("options.translation.preference.translationMode.microsoftNotSupported")}</p>
          ) : (
            <p>{actionLabel}</p>
          )}
          {!nextModeBlocked && shortcutParts.length > 0 && (
            <KbdGroup className="mt-1.5">
              {shortcutParts.map((part) => (
                <Kbd key={part}>{part}</Kbd>
              ))}
            </KbdGroup>
          )}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}
