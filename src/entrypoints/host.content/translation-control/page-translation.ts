import type { FeatureUsageContext } from "@/types/analytics"
import type { Config } from "@/types/config/config"
import type { TranslationMode } from "@/types/config/translate"
import debounce from "debounce"
import { toastManager } from "@/components/ui/base-ui/toast"
import { ANALYTICS_FEATURE, ANALYTICS_SURFACE } from "@/types/analytics"
import { isLLMProviderConfig } from "@/types/config/provider"
import { createFeatureUsageContext, trackFeatureUsed } from "@/utils/analytics"
import {
  BUILT_IN_AI_FEATURE_PROVIDER,
  classifyProviderConfig,
  UNKNOWN_FEATURE_PROVIDER,
} from "@/utils/analytics-provider"
import { getLocalConfig } from "@/utils/config/storage"
import {
  CONTENT_WRAPPER_CLASS,
  REACT_SHADOW_HOST_CLASS,
  SPINNER_CLASS,
} from "@/utils/constants/dom-labels"
import {
  GIANT_PARAGRAPH_MAX_SPLIT_DEPTH,
  GIANT_PARAGRAPH_SPLIT_MIN_VIEWPORT_PX,
  GIANT_PARAGRAPH_SPLIT_VIEWPORT_MULTIPLIER,
} from "@/utils/constants/translate"
import { getRandomUUID } from "@/utils/crypto-polyfill"
import {
  hasNoWalkAncestor,
  isHTMLElement,
  isWalkBlockedElement as isWalkBlockedElementFilter,
} from "@/utils/host/dom/filter"
import { deepQueryAllSelector, deepQueryTopLevelSelector } from "@/utils/host/dom/find"
import { walkAndLabelElement, walkAndLabelElementChunked } from "@/utils/host/dom/traversal"
import {
  findStaleBilingualLayoutSource,
  findStaleTranslationOnlyAnchor,
  getBilingualTranslationStateForWrapper,
  wasCharacterDataChangeExtensionDriven,
  wasNodeRemovedByExtension,
} from "@/utils/host/translate/core/translation-state"
import { canSplitParagraphIntoDescendants } from "@/utils/host/translate/dom/paragraph-segmentation"
import {
  removeAllTranslatedWrapperNodes,
  translateNodes,
  translateNodesBilingualMode,
  translateWalkedElement,
} from "@/utils/host/translate/node-manipulation"
import { validateTranslationConfigAndToast } from "@/utils/host/translate/translate-text"
import { translateTextForPageTitle } from "@/utils/host/translate/translate-variants"
import {
  beginPageTranslationSession,
  endPageTranslationSession,
  setPageTranslationSessionProviderRef,
} from "@/utils/host/translate/translation-session"
import { cleanupNodeSiteRuleCSSIfUnused } from "@/utils/host/translate/ui/node-site-rule-css"
import { cancelSpinnerAnimation } from "@/utils/host/translate/ui/spinner"
import { ensureSiteRuleCSS, removeSiteRuleCSS } from "@/utils/host/translate/ui/style-injector"
import { getOrCreateWebPageContext } from "@/utils/host/translate/webpage-context"
import { logger } from "@/utils/logger"
import { sendMessage } from "@/utils/message"
import {
  checkProviderAvailability,
  isSystemProviderRef,
  resolvePageTranslationProvider,
  resolvePageTranslationProviderOrNull,
} from "@/utils/providers/provider-ref"
import { canEnterTranslationOnlyMode } from "@/utils/providers/translation-only-gate"
import { removeReactShadowHost } from "@/utils/react-shadow-host/create-shadow-host"
import { isTranslationCancelledError } from "@/utils/request/cancellation"
import { createWorkPacer } from "@/utils/scheduler"
import { getEffectiveSiteRule } from "@/utils/site-rules/effective"
import { recordTranslationUse } from "@/utils/usage-statistics"

type SimpleIntersectionOptions = Omit<IntersectionObserverInit, "threshold"> & {
  threshold?: number
}

type DebouncedRetry = (() => void) & { clear: () => void }

interface RetranslationBudget {
  windowStart: number
  passes: number
}

/**
 * Whether IntersectionObserver can see `element` at all. A `display: contents`
 * element generates no box: its rect is 0×0 and the observer reports it once
 * as not intersecting, then never again.
 */
function hasBox(element: Element): boolean {
  return element.getClientRects().length > 0
}

/**
 * The boxes a box-less element is rendered through: its nearest descendants
 * that have a box, reached through box-less descendants only, shadow roots
 * included (a `display: contents` custom element renders its shadow tree).
 */
function collectRenderedBoxes(element: Element, boxes: Element[] = []): Element[] {
  for (const child of [...element.children, ...(element.shadowRoot?.children ?? [])]) {
    if (hasBox(child)) boxes.push(child)
    else collectRenderedBoxes(child, boxes)
  }
  return boxes
}

/** The parent element, continuing from the top of a shadow root to its host. */
function parentElementAcrossShadow(element: Element): Element | null {
  const root = element.getRootNode()
  return element.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
}

/**
 * Whether `element` is box-less because it, or an ancestor below its nearest
 * rendered one, is `display: none`: a closed menu a site rule opened to the
 * walk (`walkHiddenSelectors`), where it gets a box of its own once the site
 * shows it. A `display: contents` element never gets one, open or closed, so
 * it does not count.
 */
function isInHiddenRegion(element: Element): boolean {
  if (window.getComputedStyle(element).display === "contents") return false
  for (
    let current: Element | null = element;
    current && !hasBox(current);
    current = parentElementAcrossShadow(current)
  ) {
    if (window.getComputedStyle(current).display === "none") return true
  }
  return false
}

/**
 * The box a box-less element's content is laid out in: its nearest ancestor
 * that has a box, through shadow roots (a plain-text unit at the top of one is
 * laid out in its host).
 */
function findLayoutBox(element: Element): Element | null {
  for (
    let ancestor = parentElementAcrossShadow(element);
    ancestor;
    ancestor = parentElementAcrossShadow(ancestor)
  ) {
    if (hasBox(ancestor)) return ancestor
  }
  return null
}

/**
 * How tall everything laid out in `box` is. A scroll container's own box is
 * only its viewport, but all the units inside it are taken together when it
 * intersects, so its scroll extent is what has to fit a split-sized unit.
 */
function layoutExtent(box: Element): number {
  return Math.max(box.getBoundingClientRect().height, box.scrollHeight)
}

/**
 * Height used by the giant-unit split. A box-less unit is measured across the
 * boxes it renders through, counting what each lays out (a scrolling list
 * inside it holds its whole history); its own 0×0 rect would let a tall one
 * pass as short and translate whole on the first intersection (#1881). Units
 * with a box keep their own height, zero included.
 */
function renderedHeight(unit: HTMLElement): number {
  const { height } = unit.getBoundingClientRect()
  if (height > 0 || hasBox(unit)) return height

  let top = Infinity
  let bottom = -Infinity
  for (const box of collectRenderedBoxes(unit)) {
    const rect = box.getBoundingClientRect()
    top = Math.min(top, rect.top)
    bottom = Math.max(bottom, rect.top + layoutExtent(box))
  }
  return bottom > top ? bottom - top : 0
}

/** The tallest unit translated in one go; taller ones are split first (#1881). */
function maxUnitHeight(): number {
  return (
    Math.max(window.innerHeight, GIANT_PARAGRAPH_SPLIT_MIN_VIEWPORT_PX) *
    GIANT_PARAGRAPH_SPLIT_VIEWPORT_MULTIPLIER
  )
}

/** The same cap across, for content laid out side by side. */
function maxUnitWidth(): number {
  return (
    Math.max(window.innerWidth, GIANT_PARAGRAPH_SPLIT_MIN_VIEWPORT_PX) *
    GIANT_PARAGRAPH_SPLIT_VIEWPORT_MULTIPLIER
  )
}

/**
 * Whether everything laid out in `box` may be taken in one go when it
 * intersects. Its scroll extent counts in both directions: a short list can
 * hold a long history, and a narrow one a long row.
 */
function layoutFitsSplitCap(box: Element): boolean {
  const rect = box.getBoundingClientRect()
  return (
    layoutExtent(box) <= maxUnitHeight() && Math.max(rect.width, box.scrollWidth) <= maxUnitWidth()
  )
}

interface IPageTranslationManager {
  /**
   * Indicates whether the page translation is currently active
   */
  readonly isActive: boolean

  /**
   * Starts the automatic page translation functionality
   * Registers observers, touch triggers and set storage
   */
  start: (analyticsContext?: FeatureUsageContext) => Promise<void>

  /**
   * Stops the automatic page translation functionality
   * Cleans up all observers and removes translated content and set storage.
   * Pass `userInitiated` when the stop comes from a user surface (shortcut,
   * touch gesture, popup/floating-button toggle) so the background records
   * the refusal and auto-translation stops re-enabling the page (#2011).
   */
  stop: (options?: { userInitiated?: boolean }) => void

  /**
   * Re-resolves the site rule for the current URL and swaps injected CSS in
   * place. Called on same-origin in-document route changes, where the live
   * session and wrappers stay mounted and the MutationObserver walks the new
   * route's DOM under the new URL's rule.
   *
   * Known tradeoff: site rules are path-scoped in more than CSS (selectors,
   * thresholds), and DOM that persists unchanged across the route keeps the
   * walk decisions made under the previous URL's rule. Accepted — the
   * alternative is the tear-down/re-walk flash this method exists to avoid.
   */
  refreshSiteRuleCSS: () => Promise<void>

  /**
   * Registers page translation triggers
   */
  registerPageTranslationTriggers: () => () => void
}

export class PageTranslationManager implements IPageTranslationManager {
  private static readonly MAX_DURATION = 500
  private static readonly MOVE_THRESHOLD = 30 * 30
  /** Max synchronous passes of the retranslation loop per invocation. */
  private static readonly MAX_REFRESH_PASSES = 3
  /** Rolling budget: at most MAX_PASSES_PER_WINDOW passes per source per window. */
  private static readonly RETRANSLATE_WINDOW_MS = 10_000
  private static readonly MAX_PASSES_PER_WINDOW = 6
  private static readonly RETRANSLATE_RETRY_DEBOUNCE_MS = 1_000
  private static readonly DEFAULT_INTERSECTION_OPTIONS: SimpleIntersectionOptions = {
    root: null,
    rootMargin: "600px",
    threshold: 0.1,
  }

  private isPageTranslating: boolean = false
  /** Non-null while a start() is between its guard and activation; see start(). */
  private pendingStart: symbol | null = null
  private requestedMode: TranslationMode | undefined
  private activeMode: TranslationMode | null = null
  private intersectionObserver: IntersectionObserver | null = null
  /**
   * Gates box-less units on the boxes they render through (see observeUnit).
   * Created for the first such unit, so most pages never get one.
   */
  private boxlessUnitObserver: IntersectionObserver | null = null
  /** Box-less units still waiting for one of their boxes to intersect. */
  private pendingBoxlessUnits = new WeakSet<HTMLElement>()
  private mutationObservers: MutationObserver[] = []
  private observedMutationRoots = new WeakSet<Node>()
  private walkId: string | null = null
  private intersectionOptions: IntersectionObserverInit
  private walkBlockedElementsCache = new WeakSet<HTMLElement>()
  private refreshingTranslatedSources = new WeakSet<HTMLElement>()
  private translatedSourceMutationVersions = new WeakMap<HTMLElement, number>()
  private retranslationBudgets = new WeakMap<HTMLElement, RetranslationBudget>()
  private retranslateRetries = new WeakMap<HTMLElement, DebouncedRetry>()
  // Strong and enumerable so stop() can cancel in-flight retries; entries are
  // removed when a retry fires, so the set only holds armed timers.
  private pendingRetranslateRetries = new Set<DebouncedRetry>()
  private translationSessionVersion = 0
  /** Pending initial chunked walk; mutation handling serializes behind it. */
  private initialWalkDone: Promise<void> | null = null
  private titleObserver: MutationObserver | null = null
  private lastSourceTitle: string | null = null
  private lastAppliedTranslatedTitle: string | null = null
  private titleRequestVersion = 0

  constructor(intersectionOptions: SimpleIntersectionOptions = {}) {
    if (intersectionOptions.threshold !== undefined) {
      if (intersectionOptions.threshold < 0 || intersectionOptions.threshold > 1) {
        throw new Error("IntersectionObserver threshold must be between 0 and 1")
      }
    }

    this.intersectionOptions = {
      ...PageTranslationManager.DEFAULT_INTERSECTION_OPTIONS,
      ...intersectionOptions,
    }
  }

  get isActive(): boolean {
    return this.isPageTranslating
  }

  get mode(): TranslationMode | null {
    return this.activeMode
  }

  get isStarting(): boolean {
    return this.pendingStart !== null
  }

  async start(analyticsContext?: FeatureUsageContext, mode?: TranslationMode): Promise<void> {
    if (this.isPageTranslating) {
      console.warn("PageTranslationManager is already active")
      return
    }
    if (this.pendingStart) {
      console.warn("PageTranslationManager start is already pending")
      return
    }

    // Claim the start slot for the whole pre-activation span: its awaits
    // (config read, availability gate) would otherwise let a second trigger
    // pass the isPageTranslating guard above and run a duplicate initial
    // walk. stop() clears the slot to cancel a still-pending start.
    const startToken = Symbol("page-translation-start")
    this.pendingStart = startToken
    this.requestedMode = mode
    try {
      await this.runStart(startToken, analyticsContext)
    } finally {
      if (this.pendingStart === startToken) {
        this.pendingStart = null
        this.requestedMode = undefined
      }
    }
  }

  private async runStart(
    startToken: symbol,
    analyticsContext?: FeatureUsageContext,
  ): Promise<void> {
    const trackedContext = window === window.top ? analyticsContext : undefined

    const config = await getLocalConfig()
    if (this.pendingStart !== startToken) {
      return
    }
    if (!config) {
      console.warn("Config is not initialized")
      if (trackedContext) {
        void trackFeatureUsed({
          ...trackedContext,
          ...UNKNOWN_FEATURE_PROVIDER,
          outcome: "failure",
        })
      }
      return
    }

    const requestedProviderConfig = resolvePageTranslationProviderOrNull(config)
    const providerAnalytics =
      requestedProviderConfig && isSystemProviderRef(requestedProviderConfig)
        ? BUILT_IN_AI_FEATURE_PROVIDER
        : classifyProviderConfig(requestedProviderConfig)

    if (
      !validateTranslationConfigAndToast({
        providersConfig: config.providersConfig,
        pageTranslation: config.pageTranslation,
        language: config.language,
      })
    ) {
      if (trackedContext) {
        void trackFeatureUsed({
          ...trackedContext,
          ...providerAnalytics,
          outcome: "failure",
        })
      }
      return
    }

    // The config validator above already rejects an unresolved provider. Keep the
    // explicit guard for type-safety and for malformed storage snapshots.
    if (!requestedProviderConfig) return

    const availability = await checkProviderAvailability(requestedProviderConfig, "pageTranslation")
    if (this.pendingStart !== startToken) {
      return
    }
    if (!availability.available) {
      toastManager.add({ type: "error", title: availability.message })
      if (trackedContext) {
        void trackFeatureUsed({
          ...trackedContext,
          ...providerAnalytics,
          outcome: "failure",
        })
      }
      return
    }

    try {
      const providerConfig = resolvePageTranslationProvider(config)

      // Activate before the notify round trip: once the flag is set, stop()
      // is authoritative for teardown, so a cancel arriving during any await
      // below tears the session down instead of racing a pending start. The
      // session-version checks after each await abort the rest of the setup
      // once such a teardown (or a newer session) has happened.
      this.isPageTranslating = true
      this.translationSessionVersion += 1
      const sessionVersion = this.translationSessionVersion

      beginPageTranslationSession()
      setPageTranslationSessionProviderRef(availability.providerRef)
      const mode = this.requestedMode ?? config.pageTranslation.mode
      this.activeMode =
        mode === "translationOnly" && !canEnterTranslationOnlyMode(config) ? "bilingual" : mode

      try {
        await sendMessage("setAndNotifyPageTranslationStateChangedByManager", {
          enabled: true,
          url: window.location.href,
        })
      } catch (error) {
        // Roll back the not-yet-visible activation locally (the notify
        // channel just failed, so there is no background state to correct);
        // without this the manager would stay "active" with no observers.
        if (this.translationSessionVersion === sessionVersion) {
          this.stopInternal({ notify: false })
        }
        throw error
      }
      if (this.translationSessionVersion !== sessionVersion) {
        return
      }

      const siteRule = getEffectiveSiteRule(config, window.location.href)
      if (siteRule.injectedCss) {
        void ensureSiteRuleCSS(document, siteRule.injectedCss)
      }

      // Must match the predicate `getWebPagePromptContext` uses to decide
      // whether it needs the context at all. Excluding system providers was
      // right while hosted runs sent no context; now that they do, skipping the
      // warm-up only moves the Defuddle full-document parse out of setup and
      // into the first translation call, where it blocks the first visible
      // paragraph and janks the main thread on a long page.
      await this.primeDocumentTitleContext(
        config.pageTranslation.enableAIContentAware &&
          (isSystemProviderRef(providerConfig) || isLLMProviderConfig(providerConfig)),
      )
      if (this.translationSessionVersion !== sessionVersion) {
        return
      }
      this.startDocumentTitleTracking()

      if (window === window.top) void recordTranslationUse()
      await this.startPageWalk(config)

      if (trackedContext) {
        void trackFeatureUsed({
          ...trackedContext,
          ...providerAnalytics,
          outcome: "success",
        })
      }
    } catch (error) {
      if (trackedContext) {
        void trackFeatureUsed({
          ...trackedContext,
          ...providerAnalytics,
          outcome: "failure",
        })
      }
      throw error
    }
  }

  stop(options?: { userInitiated?: boolean }): void {
    this.stopInternal({ notify: true, userInitiated: options?.userInitiated })
  }

  async setMode(mode: TranslationMode): Promise<void> {
    if (!this.isActive) {
      if (this.isStarting) this.requestedMode = mode
      return
    }
    this.requestedMode = mode
    if (mode === this.activeMode) return

    const sessionVersion = this.translationSessionVersion
    const config = await getLocalConfig()
    if (
      !config ||
      this.translationSessionVersion !== sessionVersion ||
      this.requestedMode !== mode
    ) {
      return
    }
    if (mode === this.activeMode) return
    if (mode === "translationOnly" && !canEnterTranslationOnlyMode(config)) return

    this.activeMode = mode
    // Startup reads the latest mode when it creates its first walk.
    if (!this.walkId) return
    this.resetPageWalk()
    removeAllTranslatedWrapperNodes()
    await this.startPageWalk(config)
  }

  private withActiveMode(config: Config): Config {
    const mode = this.activeMode
    if (!mode || mode === config.pageTranslation.mode) return config
    return { ...config, pageTranslation: { ...config.pageTranslation, mode } }
  }

  private async startPageWalk(config: Config): Promise<void> {
    const walkId = getRandomUUID()
    this.walkId = walkId
    this.intersectionObserver = new IntersectionObserver((entries, observer) => {
      if (this.walkId !== walkId) return
      const targets: HTMLElement[] = []
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        observer.unobserve(entry.target)
        if (isHTMLElement(entry.target) && !entry.target.closest(`.${CONTENT_WRAPPER_CLASS}`)) {
          targets.push(entry.target)
        }
      }
      this.translateIntersectedUnits(targets, walkId)
    }, this.intersectionOptions)

    // Observe before the sliced walk so we catch changes between slices.
    // The document root also survives routers that replace the body.
    this.observeMutations(document.documentElement)
    const initialWalk = this.observeTopLevelParagraphs(document.documentElement, config, {
      chunked: true,
    })
    this.initialWalkDone = initialWalk
    try {
      await initialWalk
    } finally {
      if (this.initialWalkDone === initialWalk) this.initialWalkDone = null
    }
  }

  async refreshSiteRuleCSS(): Promise<void> {
    // Never tear down wrappers / observers on a route change. A full
    // stop→start flash is what users see as "translations disappear then
    // reappear" on SPA clicks — and both Navigation API events fire
    // synchronously inside pushState, BEFORE the router swaps the DOM, so a
    // teardown here always hits the still-visible previous page. New route
    // content is walked via the existing MutationObserver instead.
    if (!this.isPageTranslating) return
    const config = await getLocalConfig()
    if (!config || !this.isPageTranslating) return

    const siteRule = getEffectiveSiteRule(config, window.location.href)
    if (siteRule.injectedCss) {
      // ensureSiteRuleCSS replaces the existing sheet's contents in place —
      // no remove-first, which would leave a gap with no site CSS applied
      // and flash layout on rules that exist to pin it (e.g. cnbc.com).
      void ensureSiteRuleCSS(document, siteRule.injectedCss)
    } else {
      removeSiteRuleCSS(document)
    }
  }

  private stopInternal({
    notify,
    userInitiated,
  }: {
    notify: boolean
    userInitiated?: boolean
  }): void {
    // Cancel a start() still awaiting its pre-activation gates: the manager
    // is not active yet, so the guard below would no-op this stop and the
    // pending start would activate translation after the user cancelled.
    this.pendingStart = null
    this.requestedMode = undefined

    if (!this.isPageTranslating) {
      console.warn("PageTranslationManager is already inactive")
      return
    }

    if (notify) {
      void sendMessage("setAndNotifyPageTranslationStateChangedByManager", {
        enabled: false,
        url: window.location.href,
        userInitiated,
      })
    }

    // Drain this session's queued/in-flight requests in the background —
    // without this, a long page keeps burning network/CPU/quota for minutes
    // after the user cancels (#1881). Fire-and-forget: the synchronous DOM
    // cleanup below finishes long before any rejection lands.
    const endedSessionId = endPageTranslationSession()
    if (endedSessionId) {
      void sendMessage("cancelPageTranslationRequests", { sessionId: endedSessionId }).catch(
        (error) => logger.warn("Failed to cancel pending translation requests", error),
      )
    }

    this.isPageTranslating = false
    this.activeMode = null
    this.translationSessionVersion += 1
    this.stopDocumentTitleTracking()
    this.resetPageWalk()

    removeSiteRuleCSS(document)
    removeAllTranslatedWrapperNodes()
    cleanupNodeSiteRuleCSSIfUnused(document)
  }

  private resetPageWalk(): void {
    this.walkId = null
    this.initialWalkDone = null
    this.walkBlockedElementsCache = new WeakSet()
    this.refreshingTranslatedSources = new WeakSet()
    this.translatedSourceMutationVersions = new WeakMap()
    this.pendingRetranslateRetries.forEach((retry) => retry.clear())
    this.pendingRetranslateRetries.clear()
    this.retranslateRetries = new WeakMap()
    this.retranslationBudgets = new WeakMap()

    if (this.intersectionObserver) {
      this.intersectionObserver.disconnect()
      this.intersectionObserver = null
    }
    if (this.boxlessUnitObserver) {
      this.boxlessUnitObserver.disconnect()
      this.boxlessUnitObserver = null
    }
    this.pendingBoxlessUnits = new WeakSet()
    this.mutationObservers.forEach((observer) => observer.disconnect())
    this.mutationObservers = []
    this.observedMutationRoots = new WeakSet()
  }

  registerPageTranslationTriggers(): () => void {
    let startTime = 0
    let startTouches: TouchList | null = null

    const reset = () => {
      startTime = 0
      startTouches = null
    }

    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 4) {
        startTime = performance.now()
        startTouches = e.touches
      } else {
        reset()
      }
    }

    const onMove = (e: TouchEvent) => {
      if (!startTouches) return
      if (e.touches.length !== 4) return reset()

      for (let i = 0; i < 4; i++) {
        const dx = e.touches[i]!.clientX - startTouches[i]!.clientX
        const dy = e.touches[i]!.clientY - startTouches[i]!.clientY
        if (dx * dx + dy * dy > PageTranslationManager.MOVE_THRESHOLD) return reset()
      }
    }

    const onEnd = () => {
      if (!startTouches) return
      if (performance.now() - startTime < PageTranslationManager.MAX_DURATION) {
        if (this.isPageTranslating) {
          this.stop({ userInitiated: true })
        } else {
          void this.start(
            createFeatureUsageContext(
              ANALYTICS_FEATURE.PAGE_TRANSLATION,
              ANALYTICS_SURFACE.TOUCH_GESTURE,
            ),
          )
        }
      }
      reset()
    }

    document.addEventListener("touchstart", onStart, { passive: true })
    document.addEventListener("touchmove", onMove, { passive: true })
    document.addEventListener("touchend", onEnd, { passive: true })
    document.addEventListener("touchcancel", reset, { passive: true })

    // Teardown: remove all touch listeners
    return () => {
      document.removeEventListener("touchstart", onStart)
      document.removeEventListener("touchmove", onMove)
      document.removeEventListener("touchend", onEnd)
      document.removeEventListener("touchcancel", reset)
    }
  }

  private shouldManageDocumentTitle(): boolean {
    return window === window.top
  }

  private async primeDocumentTitleContext(shouldPrimeWebPageContext: boolean): Promise<void> {
    if (!this.shouldManageDocumentTitle() || !shouldPrimeWebPageContext) {
      return
    }

    try {
      await getOrCreateWebPageContext()
    } catch (error) {
      logger.warn("Failed to prime webpage context before translating document title:", error)
    }
  }

  private startDocumentTitleTracking(): void {
    if (!this.shouldManageDocumentTitle()) {
      return
    }

    this.lastSourceTitle = document.title || ""
    this.lastAppliedTranslatedTitle = null
    this.titleRequestVersion = 0

    this.observeDocumentTitle()
    void this.syncDocumentTitle(this.lastSourceTitle)
  }

  private stopDocumentTitleTracking(): void {
    if (!this.shouldManageDocumentTitle()) {
      return
    }

    const currentTitle = document.title || ""
    if (currentTitle !== this.lastAppliedTranslatedTitle) {
      this.lastSourceTitle = currentTitle
    }

    if (this.titleObserver) {
      this.titleObserver.disconnect()
      this.titleObserver = null
    }

    this.titleRequestVersion++

    if (this.lastSourceTitle !== null && document.title !== this.lastSourceTitle) {
      document.title = this.lastSourceTitle
    }

    this.lastSourceTitle = null
    this.lastAppliedTranslatedTitle = null
  }

  private observeDocumentTitle(): void {
    if (!document.head) {
      return
    }

    if (this.titleObserver) {
      this.titleObserver.disconnect()
    }

    this.titleObserver = new MutationObserver(() => {
      this.handleDocumentTitleMutation()
    })

    this.titleObserver.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
    })
  }

  private handleDocumentTitleMutation(): void {
    if (!this.isPageTranslating || !this.shouldManageDocumentTitle()) {
      return
    }

    const currentTitle = document.title || ""

    if (currentTitle === this.lastSourceTitle) {
      return
    }

    if (currentTitle === this.lastAppliedTranslatedTitle) {
      return
    }

    this.lastSourceTitle = currentTitle
    void this.syncDocumentTitle(currentTitle)
  }

  private async syncDocumentTitle(sourceTitle: string): Promise<void> {
    if (!sourceTitle.trim() || !this.isPageTranslating || !this.shouldManageDocumentTitle()) {
      return
    }

    const requestVersion = ++this.titleRequestVersion

    try {
      const translatedTitle = await translateTextForPageTitle(sourceTitle)
      if (!this.isPageTranslating || requestVersion !== this.titleRequestVersion) {
        return
      }

      const nextTitle = translatedTitle || sourceTitle
      this.lastAppliedTranslatedTitle = nextTitle

      if (document.title === nextTitle) {
        return
      }

      document.title = nextTitle
    } catch (error) {
      // A cancelled session's title request rejecting is expected, not noise.
      if (isTranslationCancelledError(error)) return
      if (requestVersion === this.titleRequestVersion) {
        logger.warn("Failed to translate document title:", error)
      }
    }
  }

  private async observeTopLevelParagraphs(
    container: HTMLElement,
    existingConfig?: Config,
    options: { chunked?: boolean } = {},
  ): Promise<void> {
    const observer = this.intersectionObserver
    // Capture locals: this method awaits, and `this.walkId` may belong to a
    // newer session by the time an await resumes.
    const walkId = this.walkId
    if (!walkId || !observer) return

    const storedConfig = existingConfig ?? (await getLocalConfig())
    if (!storedConfig) {
      logger.error("Global config is not initialized")
      return
    }
    if (this.walkId !== walkId) return
    const config = this.withActiveMode(storedConfig)

    // Skip if container has an ancestor that should not be walked into
    if (hasNoWalkAncestor(container, config)) return

    const onBlockedElement = (element: HTMLElement) => {
      this.walkBlockedElementsCache.add(element)
    }
    if (options.chunked) {
      const result = await walkAndLabelElementChunked(container, walkId, config, {
        onBlockedElement,
        shouldContinue: () => this.isPageTranslating && this.walkId === walkId,
      })
      if (result === null || this.walkId !== walkId) return
    } else {
      walkAndLabelElement(container, walkId, config, { onBlockedElement })
    }

    // if container itself has paragraph and the id
    if (
      container.hasAttribute("data-read-frog-paragraph") &&
      container.getAttribute("data-read-frog-walked") === walkId
    ) {
      this.observeParagraphUnit(container, walkId, config, 0)
      return
    }

    const paragraphs = this.collectParagraphElementsDeep(container, walkId)
    const topLevelParagraphs = paragraphs.filter((el) => {
      const ancestor = el.parentElement?.closest("[data-read-frog-paragraph]")
      // keep it if either:
      //  • no paragraph ancestor at all, or
      //  • the ancestor is *not* inside container
      return !ancestor || !container.contains(ancestor)
    })
    topLevelParagraphs.forEach((el) => this.observeParagraphUnit(el, walkId, config, 0))
  }

  /**
   * Observe a paragraph as one lazy-translation unit — unless it is so tall
   * that its first intersection would expand into (nearly) the whole page at
   * once. docs.docker.com labels its entire flat 185k-px <article> as ONE
   * paragraph (inline <em> dates are direct children), which defeated
   * viewport gating and enqueued 5k+ paragraphs instantly (#1881). Giant
   * paragraphs are split: their next-level descendant paragraphs are observed
   * individually instead.
   *
   * Known tradeoff: direct inline children of a split giant (e.g. those date
   * <em>s) are not covered by any observed unit and stay untranslated. Stray
   * standalone inlines in a >3-viewport flat container are rare, and
   * numeric-only text is skipped by the pipeline anyway.
   *
   * Exception: a newline-preserving flow container is never split into
   * inline descendants — see canSplitParagraphIntoDescendants.
   */
  private observeParagraphUnit(
    element: HTMLElement,
    walkId: string,
    config: Config,
    depth: number,
  ): void {
    const observer = this.intersectionObserver
    if (!observer) return

    if (depth >= GIANT_PARAGRAPH_MAX_SPLIT_DEPTH || renderedHeight(element) <= maxUnitHeight()) {
      this.observeUnit(observer, element, walkId)
      return
    }

    const innerTopLevelParagraphs = this.collectParagraphElementsDeep(element, walkId).filter(
      (paragraph) => {
        if (paragraph === element) return false
        const ancestor = paragraph.parentElement?.closest("[data-read-frog-paragraph]")
        // Keep only paragraphs whose nearest paragraph ancestor is the giant
        // itself (or that have none inside it, e.g. across shadow roots).
        return !ancestor || ancestor === element || !element.contains(ancestor)
      },
    )
    if (innerTopLevelParagraphs.length === 0) {
      // Unsplittable giant (no nested paragraphs) — observe it whole.
      this.observeUnit(observer, element, walkId)
      return
    }
    if (!canSplitParagraphIntoDescendants(element, innerTopLevelParagraphs, config)) {
      // A newline-preserving flow (X note tweet: pre-wrap div of inline
      // rich-text <span> paragraphs,
      // https://x.com/davidjpark96/status/1789773192435060737) must not be
      // split when the container-level virtual-paragraph plan can segment it
      // instead — per-span observation translates each span as one blob,
      // destroying the blank-line paragraph structure.
      // Both modes now have such a plan, but they need different things from
      // it, which is why the decision lives in canSplitParagraphIntoDescendants
      // rather than here: bilingual can interleave a wrapper at any boundary,
      // while translationOnly has to cut the units apart into whole nodes and
      // therefore keeps per-span observation for the plans it cannot express.
      this.observeUnit(observer, element, walkId)
      return
    }
    for (const paragraph of innerTopLevelParagraphs) {
      this.observeParagraphUnit(paragraph, walkId, config, depth + 1)
    }
  }

  /**
   * Hand one paragraph unit to the viewport gate.
   *
   * A unit with a box is observed directly, as before. A box-less unit
   * (`display: contents`; Telegram web wraps every message in one) can never
   * intersect, so it would never translate. It is gated on boxes instead:
   * preferably the box its content is laid out in, which covers all of it,
   * plain text included; when what that box lays out is larger than a
   * split-sized unit (a long column, a scrolling list or row), the unit's own
   * inner boxes. A unit with neither keeps the direct observation.
   *
   * A unit inside a closed menu is box-less too, but it is observed directly
   * like a rendered one: it intersects once the site shows it. Gating it on a
   * visible ancestor would translate every closed menu on the page up front,
   * ahead of the content on screen.
   */
  private observeUnit(observer: IntersectionObserver, unit: HTMLElement, walkId: string): void {
    if (hasBox(unit) || isInHiddenRegion(unit)) {
      // It may have been box-less when first registered; its old gate must not
      // translate it a second time.
      this.pendingBoxlessUnits.delete(unit)
      observer.observe(unit)
      return
    }
    const layoutBox = findLayoutBox(unit)
    const boxes =
      layoutBox && layoutFitsSplitCap(layoutBox) ? [layoutBox] : collectRenderedBoxes(unit)
    if (boxes.length === 0) {
      observer.observe(unit)
      return
    }
    this.pendingBoxlessUnits.add(unit)
    const boxlessUnitObserver = this.getBoxlessUnitObserver(walkId)
    for (const box of boxes) boxlessUnitObserver.observe(box)
  }

  /** Run a pending unit's registration again against the page as it is now. */
  private registerUnitAgain(unit: HTMLElement): void {
    if (this.intersectionObserver && this.walkId) {
      this.observeUnit(this.intersectionObserver, unit, this.walkId)
    }
  }

  private getBoxlessUnitObserver(walkId: string): IntersectionObserver {
    this.boxlessUnitObserver ??= new IntersectionObserver((entries, observer) => {
      if (this.walkId !== walkId) return
      const units: HTMLElement[] = []
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        observer.unobserve(entry.target)
        units.push(...this.takePendingUnitsAt(entry.target))
      }
      this.translateIntersectedUnits(units, walkId)
    }, this.intersectionOptions)
    return this.boxlessUnitObserver
  }

  /**
   * The pending box-less units an intersecting box speaks for: those it renders
   * part of (its ancestors) and those laid out inside it (its descendants; a
   * layout box is only watched when what it lays out fits a split-sized unit).
   * Both are read from the live DOM, through shadow roots, rather than from a
   * box→unit map recorded at observe time, so the answer stays right after the
   * site moves nodes or the walk re-registers one as a unit of its own.
   * delete() lets each unit go once.
   */
  private takePendingUnitsAt(box: Element): HTMLElement[] {
    const units: HTMLElement[] = []
    const take = (element: Element) => {
      if (
        isHTMLElement(element) &&
        this.pendingBoxlessUnits.delete(element) &&
        !element.closest(`.${CONTENT_WRAPPER_CLASS}`)
      ) {
        units.push(element)
      }
    }
    for (
      let element = parentElementAcrossShadow(box);
      element;
      element = parentElementAcrossShadow(element)
    ) {
      take(element)
    }
    // Every match, nested ones included: the box is unobserved after this, so a
    // pending unit left inside another one would have nothing left to fire it.
    // Taking them together is only safe while all of it fits a split-sized
    // unit; a box that grew past that since it was chosen (history loaded in
    // while it was off-screen) gives each unit a gate of its own instead.
    if (isHTMLElement(box)) {
      const inside = deepQueryAllSelector(box, (element) => this.pendingBoxlessUnits.has(element))
      if (layoutFitsSplitCap(box)) inside.forEach(take)
      else inside.forEach((unit) => this.registerUnitAgain(unit))
    }
    return units
  }

  /**
   * Removed subtrees are unobserved whether or not they held a pending unit, so
   * virtualized or re-rendered content does not stay observed after it is gone.
   */
  private unobserveRemovedGates(record: MutationRecord): void {
    const observer = this.boxlessUnitObserver
    if (!observer) return
    for (const node of record.removedNodes) {
      if (!isHTMLElement(node)) continue
      for (const removed of deepQueryAllSelector(node, () => true)) observer.unobserve(removed)
    }
  }

  private translateIntersectedUnits(units: HTMLElement[], walkId: string): void {
    if (units.length === 0) return
    void (async () => {
      // One config read per callback batch — a dense first intersection
      // can deliver hundreds of entries at once (#1881).
      const currentConfig = await getLocalConfig()
      if (!currentConfig) {
        logger.error("Global config is not initialized")
        return
      }
      if (this.walkId !== walkId) return
      // One shared pacer bounds the batch's synchronous expansion work;
      // the liveness check stops paced expansion promptly if the user
      // cancels mid-flight (#1881).
      const pacer = createWorkPacer()
      const isWalkCurrent = () => this.walkId === walkId
      const config = this.withActiveMode(currentConfig)
      for (const unit of units) {
        void translateWalkedElement(unit, walkId, config, false, pacer, isWalkCurrent)
      }
    })()
  }

  /**
   * Recursively collect elements with paragraph attributes from shadow roots and iframes
   */
  private collectParagraphElementsDeep(container: HTMLElement, walkId: string): HTMLElement[] {
    const result: HTMLElement[] = []

    const collectFromContainer = (root: HTMLElement | Document | ShadowRoot) => {
      const elements = root.querySelectorAll<HTMLElement>(
        `[data-read-frog-paragraph][data-read-frog-walked="${CSS.escape(walkId)}"]`,
      )
      result.push(...[...elements])
    }

    const traverseElement = (element: HTMLElement) => {
      if (element.shadowRoot) {
        collectFromContainer(element.shadowRoot)
        for (const child of element.shadowRoot.children) {
          if (child instanceof HTMLElement) {
            traverseElement(child)
          }
        }
      }

      for (const child of element.children) {
        if (child instanceof HTMLElement) {
          traverseElement(child)
        }
      }
    }

    collectFromContainer(container)
    traverseElement(container)

    return result
  }

  /**
   * Track the same blocked states that the traversal skips, so hidden accordion
   * panels can be re-walked when the site reveals an existing subtree.
   */
  private isWalkBlockedElement(element: HTMLElement, config: Config): boolean {
    return isWalkBlockedElementFilter(element, config)
  }

  /**
   * Handle attribute changes and only trigger observation
   * when element transitions from blocked to walkable.
   */
  private didChangeToWalkable(element: HTMLElement, config: Config): boolean {
    const wasWalkBlocked = this.walkBlockedElementsCache.has(element)
    const isWalkBlockedNow = this.isWalkBlockedElement(element, config)

    // Update cache with current state
    if (isWalkBlockedNow) {
      this.walkBlockedElementsCache.add(element)
    } else {
      this.walkBlockedElementsCache.delete(element)
    }

    return wasWalkBlocked && !isWalkBlockedNow
  }

  /**
   * Initialize walkability state for an element and its descendants
   */
  private addWalkBlockedElements(element: HTMLElement, config: Config): void {
    const walkBlockedElements = deepQueryTopLevelSelector(element, (el) =>
      this.isWalkBlockedElement(el, config),
    )
    walkBlockedElements.forEach((el) => this.walkBlockedElementsCache.add(el))
  }

  /**
   * Start observing mutations for a container and all its shadow roots
   */
  private observeMutations(container: HTMLElement): void {
    // Dynamic pages re-add the same subtrees repeatedly; without dedup every
    // re-added shadow host gained a duplicate subtree observer (#1831).
    if (!this.observedMutationRoots.has(container)) {
      this.observedMutationRoots.add(container)
      const mutationObserver = new MutationObserver((records) => {
        void this.handleMutationRecords(records)
      })

      mutationObserver.observe(container, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["style", "class", "hidden", "aria-hidden"],
      })

      this.mutationObservers.push(mutationObserver)
    }
    this.observeIsolatedDescendantsMutations(container)
  }

  private static readonly SELF_NODE_CLASSES = [
    CONTENT_WRAPPER_CLASS,
    REACT_SHADOW_HOST_CLASS,
    SPINNER_CLASS,
  ]

  private isExtensionUtilityNode(node: Node): boolean {
    return (
      isHTMLElement(node) &&
      PageTranslationManager.SELF_NODE_CLASSES.some((cls) => node.classList.contains(cls))
    )
  }

  /**
   * Mutations the extension itself causes (wrapper/spinner/error-UI churn) must
   * not re-enter the staleness/traversal pipeline, or every translation becomes
   * fuel for the next retranslation (#1831). Site-driven removals of our
   * wrappers stay classified as host mutations so they retranslate once.
   */
  private isSelfInflictedRecord(record: MutationRecord): boolean {
    // Wrapper classes/styles are set before insertion and data-read-frog-*
    // labels are not observed, so attribute records are never self-caused.
    if (record.type === "attributes") return false
    // In-place swaps/restores write the site's own text nodes (no wrapper
    // ancestor); classify by the exact value the extension last wrote.
    if (record.type === "characterData" && wasCharacterDataChangeExtensionDriven(record.target)) {
      return true
    }
    const targetElement = isHTMLElement(record.target) ? record.target : record.target.parentElement
    const wrapperElement = targetElement?.closest<HTMLElement>(`.${CONTENT_WRAPPER_CLASS}`)
    if (wrapperElement) {
      // In-wrapper churn is normally our own (#1831) — but a divergence from
      // the post-insertion snapshot means the SITE rewrote our wrapper content
      // (truncation scripts like CNBC's, #1918). Those records must reach the
      // staleness walk so the budgeted retranslation repairs the wrapper. The
      // null snapshot covers the construction window and error-UI wrappers,
      // keeping their churn classified self-inflicted exactly as before.
      const state = getBilingualTranslationStateForWrapper(wrapperElement)
      return !(
        state &&
        state.wrapperTextContent !== null &&
        wrapperElement.textContent !== state.wrapperTextContent
      )
    }
    if (record.type !== "childList") return false
    const added = [...record.addedNodes]
    const removed = [...record.removedNodes]
    if (added.length === 0 && removed.length === 0) return false
    return (
      added.every((node) => this.isExtensionUtilityNode(node)) &&
      removed.every((node) => this.isExtensionUtilityNode(node) && wasNodeRemovedByExtension(node))
    )
  }

  /**
   * When the SITE removes a subtree containing our error UI or spinners, none
   * of the extension's cleanup paths run: the React root never unmounts and
   * its window.matchMedia listener + store subscription pin the detached
   * subtree forever; infinite spinner animations likewise root their targets.
   */
  private cleanupDetachedTranslationArtifacts(removedNodes: NodeList): void {
    for (const node of removedNodes) {
      if (!isHTMLElement(node) || node.isConnected) continue
      if (wasNodeRemovedByExtension(node)) continue
      if (node.classList.contains(REACT_SHADOW_HOST_CLASS)) {
        removeReactShadowHost(node)
        continue
      }
      if (!node.firstElementChild) continue
      node
        .querySelectorAll<HTMLElement>(`.${REACT_SHADOW_HOST_CLASS}`)
        .forEach((host) => removeReactShadowHost(host))
      node
        .querySelectorAll<HTMLElement>(`.${SPINNER_CLASS}`)
        .forEach((spinner) => cancelSpinnerAnimation(spinner))
    }
  }

  private async handleMutationRecords(records: MutationRecord[]): Promise<void> {
    const walkId = this.walkId
    if (!walkId) return
    const hostRecords: MutationRecord[] = []
    for (const record of records) {
      if (record.type === "childList") {
        this.cleanupDetachedTranslationArtifacts(record.removedNodes)
      }
      if (!this.isSelfInflictedRecord(record)) hostRecords.push(record)
    }
    if (hostRecords.length === 0) return

    // Serialize traversal-driven handling behind the initial chunked walk so
    // a mutation-path sync walk never races the sliced startup walk over the
    // same subtree. Records are static snapshots, so deferring is safe; the
    // detached-artifact cleanup above already ran promptly.
    if (this.initialWalkDone) {
      await this.initialWalkDone
      if (this.walkId !== walkId) return
    }

    const staleTranslatedSources = new Set<HTMLElement>()
    for (const record of hostRecords) {
      const staleSource = findStaleBilingualLayoutSource(record.target)
      if (staleSource) staleTranslatedSources.add(staleSource)
      // In-place-swapped anchors (translationOnly): host re-renders such as an
      // expand/"show more" must retranslate, not stay in the source language.
      const staleAnchor = findStaleTranslationOnlyAnchor(record.target)
      if (staleAnchor) staleTranslatedSources.add(staleAnchor)
    }
    staleTranslatedSources.forEach((source) => {
      const nextVersion = (this.translatedSourceMutationVersions.get(source) ?? 0) + 1
      this.translatedSourceMutationVersions.set(source, nextVersion)
    })

    const needsTraversalHandling = hostRecords.some((record) => record.type !== "characterData")
    if (staleTranslatedSources.size === 0 && !needsTraversalHandling) return

    const storedConfig = await getLocalConfig()
    if (!storedConfig) {
      logger.error("Global config is not initialized")
      return
    }
    if (this.walkId !== walkId) return

    const config = this.withActiveMode(storedConfig)
    for (const rec of hostRecords) {
      if (rec.type === "childList") {
        this.unobserveRemovedGates(rec)
        rec.addedNodes.forEach((node) => {
          if (isHTMLElement(node)) {
            this.addWalkBlockedElements(node, config)
            void this.observeTopLevelParagraphs(node, config)
            this.observeIsolatedDescendantsMutations(node)
          }
        })
      } else if (this.isWalkabilityAttributeMutation(rec)) {
        const el = rec.target
        if (isHTMLElement(el) && this.didChangeToWalkable(el, config)) {
          void this.observeTopLevelParagraphs(el, config)
        }
      }
    }

    await Promise.all(
      [...staleTranslatedSources].map((source) =>
        this.retranslateChangedSource(source, config, walkId),
      ),
    )
  }

  private async retranslateChangedSource(
    source: HTMLElement,
    config: Config,
    walkId: string,
  ): Promise<void> {
    const isWalkCurrent = () => this.walkId === walkId
    const refreshingSources = this.refreshingTranslatedSources
    const mutationVersions = this.translatedSourceMutationVersions
    if (!isWalkCurrent() || !source.isConnected || refreshingSources.has(source)) {
      return
    }

    refreshingSources.add(source)
    let handledVersion = 0
    let passes = 0
    try {
      do {
        if (!this.consumeRetranslationBudget(source)) {
          // Budget exhausted: converge later instead of looping now (#1831).
          this.scheduleRetranslateRetry(source, walkId)
          return
        }
        passes += 1
        handledVersion = mutationVersions.get(source) ?? 0
        if (config.pageTranslation.mode === "translationOnly") {
          // Swapped-anchor staleness: translateNodes routes to the
          // translationOnly path, which restores surviving swaps first so the
          // provider sees current host text, then re-swaps. Keyed on the MODE,
          // not on anchor-state presence — a scheduled retry must never insert
          // bilingual wrappers into a translationOnly session.
          await translateNodes([source], walkId, false, config, false, false, isWalkCurrent)
        } else {
          walkAndLabelElement(source, walkId, config)
          await translateNodesBilingualMode(
            [source],
            walkId,
            config,
            false,
            false,
            false,
            isWalkCurrent,
          )
        }
      } while (
        isWalkCurrent() &&
        source.isConnected &&
        (mutationVersions.get(source) ?? 0) !== handledVersion &&
        passes < PageTranslationManager.MAX_REFRESH_PASSES
      )
      if (
        isWalkCurrent() &&
        source.isConnected &&
        (mutationVersions.get(source) ?? 0) !== handledVersion
      ) {
        // Still dirty after the pass cap — defer the follow-up.
        this.scheduleRetranslateRetry(source, walkId)
      }
    } finally {
      refreshingSources.delete(source)
      if (mutationVersions.get(source) === handledVersion) {
        mutationVersions.delete(source)
      }
    }
  }

  private consumeRetranslationBudget(source: HTMLElement): boolean {
    const now = Date.now()
    const budget = this.retranslationBudgets.get(source)
    if (!budget || now - budget.windowStart > PageTranslationManager.RETRANSLATE_WINDOW_MS) {
      this.retranslationBudgets.set(source, { windowStart: now, passes: 1 })
      return true
    }
    if (budget.passes >= PageTranslationManager.MAX_PASSES_PER_WINDOW) return false
    budget.passes += 1
    return true
  }

  private scheduleRetranslateRetry(source: HTMLElement, walkId: string): void {
    let retry = this.retranslateRetries.get(source)
    if (!retry) {
      const debounced = debounce(() => {
        this.pendingRetranslateRetries.delete(debounced)
        void this.runScheduledRetranslate(source, walkId)
      }, PageTranslationManager.RETRANSLATE_RETRY_DEBOUNCE_MS) as unknown as DebouncedRetry
      retry = debounced
      this.retranslateRetries.set(source, retry)
    }
    this.pendingRetranslateRetries.add(retry)
    retry()
  }

  private async runScheduledRetranslate(source: HTMLElement, walkId: string): Promise<void> {
    if (this.walkId !== walkId) return
    // No pending mutation version means the source converged in the meantime.
    if (this.translatedSourceMutationVersions.get(source) === undefined) return
    const storedConfig = await getLocalConfig()
    if (!storedConfig) return
    if (this.walkId !== walkId) return
    await this.retranslateChangedSource(source, this.withActiveMode(storedConfig), walkId)
  }

  private isWalkabilityAttributeMutation(record: MutationRecord): boolean {
    return (
      record.type === "attributes" &&
      (record.attributeName === "style" ||
        record.attributeName === "class" ||
        record.attributeName === "hidden" ||
        record.attributeName === "aria-hidden")
    )
  }

  /**
   * Recursively find and observe shadow roots and iframes in an element and its descendants
   * These can't be found as top level paragraph elements because isolated shadow roots and iframes are not
   * considered as part of the document.
   */
  private observeIsolatedDescendantsMutations(element: HTMLElement): void {
    // Check if this element has a shadow root
    if (element.shadowRoot) {
      for (const child of element.shadowRoot.children) {
        if (isHTMLElement(child)) {
          this.observeMutations(child)
        }
      }
    }

    // Recursively check children
    for (const child of element.children) {
      if (isHTMLElement(child)) {
        this.observeIsolatedDescendantsMutations(child)
      }
    }
  }
}
