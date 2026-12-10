import type { ExtensionBannerItem, UpdatesFeed } from "@/utils/updates/feed"
import { Icon } from "@iconify/react"
import { IconArrowUpRight, IconChevronLeft, IconChevronRight } from "@tabler/icons-react"
import { useAtomValue } from "jotai"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import meowLogo from "@/assets/icons/meowtabby.png?url"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/base-ui/popover"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/base-ui/sidebar"
import { usageStatisticsPromptStatusAtom } from "@/utils/atoms/analytics"
import { i18n } from "@/utils/i18n"
import {
  extractExtensionBannerItems,
  fetchUpdatesFeed,
  markUpdateIdsSeen,
  readCachedUpdatesFeed,
  readSeenUpdateIds,
  resolveUpdateLang,
  UPDATES_PAGE_URL,
} from "@/utils/updates/feed"
import { commandPaletteOpenAtom } from "../command-palette/atoms"
import coverStyles from "./whats-new-cover.module.css"

const CAROUSEL_INTERVAL_MS = 6000

function DefaultAnnouncementCover() {
  return (
    <div className={coverStyles.cover}>
      <p className={coverStyles.wordmark}>
        Meow<span>Tabby</span>
      </p>
      <div className={coverStyles.stage} aria-hidden="true">
        <img src={meowLogo} alt="MeowTabby" />
        <span className={coverStyles.spark} />
        <span className={`${coverStyles.spark} ${coverStyles.sparkSmall}`} />
      </div>
    </div>
  )
}

export function WhatsNewFooter() {
  const [open, setOpen] = useState(false)
  const [autoOpened, setAutoOpened] = useState(false)
  const [paused, setPaused] = useState(false)
  const [feed, setFeed] = useState<UpdatesFeed | null>(() => readCachedUpdatesFeed())
  const [seenIds, setSeenIds] = useState<string[]>(() => readSeenUpdateIds())
  const [activeIndex, setActiveIndex] = useState(0)
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({})
  const [isVisible, setIsVisible] = useState(
    () => typeof document === "undefined" || document.visibilityState === "visible",
  )

  const deferredByStatsPromptRef = useRef(false)
  const hasAutoOpenedThisMountRef = useRef(false)

  const commandPaletteOpen = useAtomValue(commandPaletteOpenAtom)
  const statsPromptStatus = useAtomValue(usageStatisticsPromptStatusAtom)
  const { isMobile, openMobile } = useSidebar()
  const sidebarVisible = !isMobile || openMobile

  useEffect(() => {
    const controller = new AbortController()
    void fetchUpdatesFeed(controller.signal).then((fresh) => {
      if (fresh) {
        setFeed(fresh)
      }
    })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (typeof document === "undefined") return undefined
    const handleVisibilityChange = () => {
      setIsVisible(document.visibilityState === "visible")
    }
    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange)
  }, [])

  useEffect(() => {
    if (statsPromptStatus === "open") {
      deferredByStatsPromptRef.current = true
    }
  }, [statsPromptStatus])

  const lang = resolveUpdateLang()

  const fallbackItem = useMemo<ExtensionBannerItem>(
    () => ({
      id: "fallback",
      title: i18n.t("options.whatsNew.title"),
      summary: i18n.t("options.whatsNew.description"),
      imageAlt: "MeowTabby",
      url: UPDATES_PAGE_URL,
      autoOpen: false,
    }),
    [],
  )

  const remoteItems = useMemo(() => extractExtensionBannerItems(feed, lang), [feed, lang])
  const items = useMemo(
    () => (remoteItems.length > 0 ? remoteItems : [fallbackItem]),
    [remoteItems, fallbackItem],
  )

  const seenIdSet = useMemo(() => new Set(seenIds), [seenIds])
  const unreadCount = useMemo(
    () => remoteItems.filter((item) => !seenIdSet.has(item.id)).length,
    [remoteItems, seenIdSet],
  )
  const hasUnread = unreadCount > 0

  const markSeen = useCallback((ids: readonly string[]) => {
    if (ids.length === 0) return
    setSeenIds(markUpdateIdsSeen(ids))
  }, [])

  const safeIndex = activeIndex < items.length ? activeIndex : 0
  const currentItem = items[safeIndex] ?? fallbackItem
  const hasMultiple = items.length > 1

  useEffect(() => {
    if (
      open ||
      hasAutoOpenedThisMountRef.current ||
      !isVisible ||
      !sidebarVisible ||
      commandPaletteOpen ||
      statsPromptStatus !== "closed" ||
      deferredByStatsPromptRef.current ||
      remoteItems.length === 0
    ) {
      return
    }

    const targetIndex = remoteItems.findIndex((item) => item.autoOpen && !seenIdSet.has(item.id))
    const targetItem = targetIndex >= 0 ? remoteItems[targetIndex] : undefined
    if (!targetItem) return

    hasAutoOpenedThisMountRef.current = true
    setActiveIndex(targetIndex)
    setAutoOpened(true)
    setOpen(true)
    markSeen([targetItem.id])
  }, [
    open,
    isVisible,
    sidebarVisible,
    commandPaletteOpen,
    statsPromptStatus,
    remoteItems,
    seenIdSet,
    markSeen,
  ])

  useEffect(() => {
    if (!open || !isVisible || remoteItems.length === 0) return
    const displayed = remoteItems[safeIndex]
    if (displayed && !seenIdSet.has(displayed.id)) {
      markSeen([displayed.id])
    }
  }, [open, isVisible, remoteItems, safeIndex, seenIdSet, markSeen])

  useEffect(() => {
    if (!open || !hasMultiple || paused || !isVisible) return undefined
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % items.length)
    }, CAROUSEL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [open, hasMultiple, paused, isVisible, items.length])

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      const firstUnreadIndex = remoteItems.findIndex((item) => !seenIdSet.has(item.id))
      if (firstUnreadIndex !== -1) {
        setActiveIndex(firstUnreadIndex)
      }
      setAutoOpened(false)
      if (remoteItems.length > 0) {
        markSeen(remoteItems.map((item) => item.id))
      }
    } else {
      setAutoOpened(false)
    }
    setOpen(nextOpen)
  }

  const triggerTitle = i18n.t("options.whatsNew.trigger")
  const tagLabel =
    currentItem.tag ||
    (currentItem.autoOpen ? i18n.t("options.whatsNew.importantTag") : triggerTitle)
  const showRemoteImage = Boolean(currentItem.image && !failedImages[currentItem.image])

  const goPrev = () => {
    setActiveIndex((prev) => (prev - 1 + items.length) % items.length)
  }

  const goNext = () => {
    setActiveIndex((prev) => (prev + 1) % items.length)
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <SidebarMenu>
        <SidebarMenuItem>
          <PopoverTrigger
            render={<SidebarMenuButton aria-label={triggerTitle} tooltip={triggerTitle} />}
          >
            <span className="relative inline-flex shrink-0">
              <Icon icon="fluent:clipboard-chat-empty-24-regular" />
              {hasUnread && (
                <span
                  data-testid="whats-new-unread-dot"
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-0.5 -right-0.5 size-2 rounded-full bg-destructive ring-2 ring-sidebar"
                />
              )}
            </span>
            <span className="min-w-0 flex-1 truncate">{triggerTitle}</span>
            {hasUnread && (
              <span
                data-testid="whats-new-unread-badge"
                aria-hidden="true"
                className="inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full bg-destructive/12 px-1.5 text-[10.5px] leading-none font-semibold text-destructive tabular-nums group-data-[collapsible=icon]:hidden dark:bg-destructive/20"
              >
                {unreadCount}
              </span>
            )}
          </PopoverTrigger>
        </SidebarMenuItem>
      </SidebarMenu>

      <PopoverContent
        align="start"
        side="top"
        sideOffset={8}
        positionMethod="fixed"
        initialFocus={!autoOpened}
        className="w-[min(24rem,calc(100vw-2rem))] gap-3 p-3"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <a
          href={currentItem.url}
          target="_blank"
          rel="noopener noreferrer"
          className="group flex flex-col gap-3 rounded-lg transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <div className={coverStyles.frame}>
            {showRemoteImage ? (
              <img
                src={currentItem.image}
                alt={currentItem.imageAlt}
                className="block size-full bg-muted/30 object-cover object-center"
                onError={() => {
                  const src = currentItem.image
                  if (!src) return
                  setFailedImages((prev) => ({ ...prev, [src]: true }))
                }}
              />
            ) : (
              <DefaultAnnouncementCover />
            )}
          </div>

          <div className="space-y-1.5 px-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-foreground transition-colors group-hover:text-primary">
                {currentItem.title}
              </span>
              <IconArrowUpRight
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
              />
            </div>
            <p className="text-sm leading-relaxed hyphens-manual text-muted-foreground">
              {currentItem.summary.replace(/(?<=[a-z])(?=[a-z])/gi, "\u00AD")}
            </p>
          </div>
        </a>

        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-border/60 pt-2">
          <div className="min-w-0 justify-self-start">
            <span
              data-testid="whats-new-tag"
              className={
                currentItem.autoOpen
                  ? "inline-flex max-w-full items-center truncate rounded-full bg-[linear-gradient(135deg,#FFC44D_0%,#FFA01A_100%)] px-2 py-0.5 text-[11px] leading-tight font-semibold text-[#262629]"
                  : "inline-flex max-w-full items-center truncate rounded-full bg-muted px-2 py-0.5 text-[11px] leading-tight font-medium text-muted-foreground"
              }
            >
              {tagLabel}
            </span>
          </div>

          <div className="justify-self-center">
            {hasMultiple && (
              <div className="flex items-center gap-1.5">
                {items.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={`${idx + 1} / ${items.length}`}
                    onClick={() => setActiveIndex(idx)}
                    className={
                      idx === safeIndex
                        ? "h-1.5 w-4 rounded-full bg-foreground transition-all"
                        : "size-1.5 rounded-full bg-muted-foreground/35 transition-all hover:bg-muted-foreground/60"
                    }
                  />
                ))}
              </div>
            )}
          </div>

          <div className="justify-self-end">
            {hasMultiple && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Previous"
                  onClick={goPrev}
                  className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <IconChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next"
                  onClick={goNext}
                  className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <IconChevronRight className="size-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
