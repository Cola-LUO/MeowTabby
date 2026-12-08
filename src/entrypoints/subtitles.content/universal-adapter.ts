import type { ControlsConfig, PlatformConfig } from "@/entrypoints/subtitles.content/platforms"
import type { AnalyticsSurface, FeatureUsageContext } from "@/types/analytics"
import type { SubtitlesPlatform } from "@/types/config/subtitles"
import type { SubtitlesSource } from "@/utils/constants/subtitles"
import type { SubtitlesFetcher } from "@/utils/subtitles/fetchers/types"
import type { SubtitlesVideoContext } from "@/utils/subtitles/processor/translator"
import type { SubtitlesFragment } from "@/utils/subtitles/types"
import { toastManager } from "@/components/ui/base-ui/toast"
import { ANALYTICS_FEATURE, ANALYTICS_SURFACE } from "@/types/analytics"
import { createFeatureUsageContext, trackFeatureUsed } from "@/utils/analytics"
import { classifyResolvedProvider, UNKNOWN_FEATURE_PROVIDER } from "@/utils/analytics-provider"
import { getLocalConfig } from "@/utils/config/storage"
import {
  HIDE_NATIVE_CAPTIONS_STYLE_ID,
  NAVIGATION_HANDLER_DELAY,
  SUBTITLES_SOURCE,
  TRANSLATE_BUTTON_CONTAINER_ID,
} from "@/utils/constants/subtitles"
import { getDocumentDescription } from "@/utils/content/metadata"
import { resolveLanguageCodeFromLocale } from "@/utils/content/page-language"
import { waitForElement } from "@/utils/dom/wait-for-element"
import { i18n } from "@/utils/i18n"
import { canProviderRefGenerateText } from "@/utils/providers/provider-ref"
import { resolveProviderRefForCapability } from "@/utils/providers/provider-registry"
import { removeReactShadowHost } from "@/utils/react-shadow-host/create-shadow-host"
import { NoSubtitlesError, ToastSubtitlesError, VideoNotFoundError } from "@/utils/subtitles/errors"
import { optimizeSubtitles } from "@/utils/subtitles/processor/optimizer"
import {
  buildSubtitlesSummaryContextHash,
  resolveSubtitlesProviderRef,
  fetchSubtitlesSummary,
} from "@/utils/subtitles/processor/translator"
import { downloadSubtitlesAsSrt } from "@/utils/subtitles/srt"
import { showSubtitlesErrorToast } from "@/utils/subtitles/toast"
import { recordTranslationUse } from "@/utils/usage-statistics"
import {
  adPlayingAtom,
  currentTimeMsAtom,
  sourceTrackAtom,
  subtitlesPositionAtom,
  subtitlesSettingsPanelOpenAtom,
  subtitlesSettingsPanelViewAtom,
  subtitlesSourceAtom,
  subtitlesStore,
} from "./atoms"
import { renderSubtitlesTranslateButton } from "./renderer/render-translate-button"
import { SegmentationPipeline } from "./segmentation-pipeline"
import { SubtitlesScheduler } from "./subtitles-scheduler"
import { TranslatedSubtitlesDownloader } from "./translated-subtitles-downloader"
import { TranslationCoordinator } from "./translation-coordinator"
import { ROOT_VIEW } from "./ui/subtitles-settings-panel/views"

type SubtitlesToggleSource = "manual" | "auto" | "shortcut"

const TOGGLE_SOURCE_SURFACE: Record<SubtitlesToggleSource, AnalyticsSurface> = {
  manual: ANALYTICS_SURFACE.VIDEO_SUBTITLES,
  auto: ANALYTICS_SURFACE.VIDEO_SUBTITLES_AUTO,
  shortcut: ANALYTICS_SURFACE.SHORTCUT,
}

/**
 * Sites where most videos have no captions: auto-start on one of those leaves
 * no loading pill or error behind, and the toggle falls back to off.
 */
const QUIET_AUTO_START_PLATFORMS: ReadonlySet<SubtitlesPlatform> = new Set(["xcom", "bilibili"])

interface SubtitlesStartOptions {
  analyticsContext?: FeatureUsageContext
  /** Stay silent when the video has no subtitles; see `QUIET_AUTO_START_PLATFORMS`. */
  quiet?: boolean
}

type SubtitlesFetcherFactories = {
  native: () => SubtitlesFetcher
  /**
   * 扩展点：AI 转录字幕源已下线，当前没有任何平台注册此 fetcher。
   * 保留该槽位以便将来接入自建转录服务。
   */
  ai?: () => SubtitlesFetcher
}

export interface SubtitlesProvidersAdapter {
  readonly embedded: boolean | undefined
  readonly containerShrinkRatio: ((container: HTMLElement) => number | null) | undefined
  getControlsConfig: () => ControlsConfig | undefined
  toggleSubtitlesManually: (enabled: boolean) => void
  toggleSubtitlesByShortcut: (enabled: boolean) => void
  downloadSourceSubtitles: () => Promise<void>
  downloadTranslatedSubtitles: () => Promise<void>
}

export class UniversalVideoAdapter implements SubtitlesProvidersAdapter {
  private config: PlatformConfig
  private subtitlesScheduler: SubtitlesScheduler | null = null
  private fetchers: SubtitlesFetcherFactories
  private source: SubtitlesSource = SUBTITLES_SOURCE.NATIVE
  private fetcher: SubtitlesFetcher
  private switchOperationId = 0
  private navigationReinitTimeoutId: ReturnType<typeof setTimeout> | null = null
  private hasPendingNavigationReset = false
  private trackChangeRefreshPromise: Promise<void> | null = null

  private sourceSubtitles: SubtitlesFragment[] = []
  private sourceProcessedSubtitles: SubtitlesFragment[] = []
  private sourceVideoId: string | null = null

  private sessionSubtitles: SubtitlesFragment[] = []
  private sessionProcessedFragments: SubtitlesFragment[] = []
  private sessionVideoId: string | null = null

  private isNativeSubtitlesHidden = false
  private segmentationPipeline: SegmentationPipeline | null = null
  private translationCoordinator: TranslationCoordinator | null = null
  private translatedSubtitlesDownloader: TranslatedSubtitlesDownloader | null = null
  private subtitlesSummaryContextHash: string | null = null
  private adObserver: MutationObserver | null = null
  private observedAdPlayer: HTMLElement | null = null
  private navigationVideoId: string | null

  get embedded() {
    return this.config.embedded
  }

  get containerShrinkRatio() {
    return this.config.containerShrinkRatio
  }

  get videoIdChanged() {
    const currentVideoId = this.config.getVideoId?.() ?? null
    const knownVideoId = this.navigationVideoId ?? this.sessionVideoId ?? this.sourceVideoId
    return knownVideoId !== null && currentVideoId !== knownVideoId
  }

  constructor({
    config,
    fetchers,
  }: {
    config: PlatformConfig
    fetchers: SubtitlesFetcherFactories
  }) {
    this.config = config
    this.navigationVideoId = config.getVideoId?.() ?? null
    this.fetchers = fetchers
    this.fetcher = fetchers.native()
  }

  private destroyed = false
  private playerGeneration = 0
  private firstPlayController: AbortController | null = null

  async initialize() {
    if (this.destroyed) return
    this.initializeTranslatedSubtitlesDownloader()
    void this.restorePosition()
    await this.attachPlayer()
    if (!this.destroyed) this.setupNavigationListeners()
  }

  private async attachPlayer() {
    const generation = this.playerGeneration
    void this.renderTranslateButton()

    await this.initializeScheduler()
    // Left or reset while it waited: the init that follows the player starts subtitles.
    if (this.isPlayerSuperseded(generation)) return
    this.setupAdObserver()
    await this.tryAutoStartSubtitles()
  }

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    this.switchOperationId++
    this.playerGeneration++
    this.cancelFirstPlayStart()
    const { events } = this.config
    if (events.navigateStart)
      window.removeEventListener(events.navigateStart, this.handleNavigationStart)
    if (events.navigateFinish)
      window.removeEventListener(events.navigateFinish, this.handleNavigationFinish)
    this.clearVisibleStateForNavigation()
    this.clearRuntimeSession()
    this.clearSourceCache()
    this.fetcher.cleanup()
    this.removeTranslateButton()
  }

  private removeTranslateButton() {
    const button = document.getElementById(TRANSLATE_BUTTON_CONTAINER_ID)
    if (button) removeReactShadowHost(button)
  }

  private isPlayerSuperseded(generation: number) {
    return this.destroyed || generation !== this.playerGeneration
  }

  private isSuperseded(operationId: number) {
    return this.destroyed || operationId !== this.switchOperationId
  }

  getControlsConfig(): ControlsConfig | undefined {
    return this.config.controls
  }

  getVideoElement = () => this.subtitlesScheduler?.getVideoElement() ?? null

  toggleSubtitlesManually = (enabled: boolean) => {
    this.toggleSubtitlesWithSource(enabled, "manual")
  }

  toggleSubtitlesByShortcut = (enabled: boolean) => {
    this.toggleSubtitlesWithSource(enabled, "shortcut")
  }

  async handleSourceTrackChanged(): Promise<void> {
    if (!this.trackChangeRefreshPromise) {
      this.trackChangeRefreshPromise = this.refreshSourceTrackIfNeeded().finally(() => {
        this.trackChangeRefreshPromise = null
      })
    }

    await this.trackChangeRefreshPromise
  }

  downloadSourceSubtitles = async () => {
    await this.getOrLoadSourceSubtitles()

    await downloadSubtitlesAsSrt({
      subtitles: this.sourceProcessedSubtitles,
      pageTitle: document.title || "",
      videoId: this.config.getVideoId?.(),
    })
  }

  downloadTranslatedSubtitles = async () => {
    this.initializeTranslatedSubtitlesDownloader()
    await this.translatedSubtitlesDownloader!.download()
  }

  private initializeTranslatedSubtitlesDownloader() {
    this.translatedSubtitlesDownloader ??= new TranslatedSubtitlesDownloader(
      () => this.fetcher,
      this.config,
    )
  }

  private async restorePosition() {
    const config = await getLocalConfig()
    if (this.destroyed) return
    const position = config?.videoSubtitles?.position
    if (position) {
      subtitlesStore.set(subtitlesPositionAtom, { ...position })
    }
  }

  private resetForNavigation() {
    this.cancelFirstPlayStart()
    this.switchOperationId++
    this.playerGeneration++
    this.clearNavigationReinitTimeout()
    this.teardownAdObserver()
    this.destroyScheduler()
    this.clearRuntimeSession()
    this.clearSourceCache()
    this.fetcher.cleanup()
    subtitlesStore.set(subtitlesSourceAtom, SUBTITLES_SOURCE.NATIVE)
    subtitlesStore.set(subtitlesSettingsPanelOpenAtom, false)
    subtitlesStore.set(subtitlesSettingsPanelViewAtom, ROOT_VIEW)
    this.showNativeSubtitles()
    this.navigationVideoId = this.config.getVideoId?.() ?? null
    void this.restorePosition()
  }

  private destroyScheduler() {
    this.subtitlesScheduler?.reset()
    this.subtitlesScheduler?.stop()
    this.subtitlesScheduler = null
  }

  private async initializeScheduler() {
    const generation = this.playerGeneration
    const video = (await waitForElement(
      this.config.selectors.video,
      (el) => !!el.closest(this.config.selectors.playerContainer),
    )) as HTMLVideoElement | null

    if (this.isPlayerSuperseded(generation)) return
    if (!video) {
      toastManager.add({ type: "error", title: i18n.t("subtitles.errors.videoNotFound") })
      return
    }

    this.subtitlesScheduler = new SubtitlesScheduler({ videoElement: video })
    this.subtitlesScheduler.start()
    this.subtitlesScheduler.hide()
  }

  private async getOrLoadSourceSubtitles(): Promise<SubtitlesFragment[]> {
    const operationId = this.switchOperationId
    const currentVideoId = this.config.getVideoId?.() ?? null
    // Asking the fetcher can cost a round trip to the page, so skip it when nothing is cached.
    const hasCachedSource = this.sourceVideoId === currentVideoId && this.sourceSubtitles.length > 0
    const useSameTrack = hasCachedSource && (await this.fetcher.shouldUseSameTrack())
    if (!this.isCurrentOperation(operationId)) return []

    if (useSameTrack) {
      return this.sourceSubtitles
    }

    const hasSubtitles = await this.fetcher.hasAvailableSubtitles()
    if (!this.isCurrentOperation(operationId)) return []
    if (!hasSubtitles) {
      throw new NoSubtitlesError()
    }

    const subtitles = await this.fetcher.fetch()
    if (!this.isCurrentOperation(operationId)) return []
    if (subtitles.length === 0) {
      throw new NoSubtitlesError()
    }

    this.sourceVideoId = currentVideoId
    this.sourceSubtitles = subtitles
    this.sourceProcessedSubtitles = this.buildSourceProcessedSubtitles(subtitles)

    return subtitles
  }

  private buildSourceProcessedSubtitles(rawSubtitles: SubtitlesFragment[]): SubtitlesFragment[] {
    if (this.fetcher.isPreSegmented?.()) return rawSubtitles
    const sourceLanguage = this.fetcher.getSourceLanguage()
    return optimizeSubtitles(rawSubtitles, sourceLanguage)
  }

  private clearSourceProcessedSubtitles() {
    this.sourceProcessedSubtitles = []
  }

  private clearSourceCache() {
    this.sourceSubtitles = []
    this.clearSourceProcessedSubtitles()
    this.sourceVideoId = null
  }

  private clearRuntimeSession() {
    this.translationCoordinator?.stop()
    this.segmentationPipeline?.stop()
    this.translationCoordinator = null
    this.segmentationPipeline = null
    this.sessionSubtitles = []
    this.sessionProcessedFragments = []
    this.sessionVideoId = null
    this.subtitlesSummaryContextHash = null
    subtitlesStore.set(sourceTrackAtom, [])
  }

  private clearVisibleStateForNavigation() {
    this.switchOperationId++
    this.cancelFirstPlayStart()
    this.clearNavigationReinitTimeout()
    this.teardownAdObserver()
    this.translatedSubtitlesDownloader?.dispose()
    this.destroyScheduler()
    this.translationCoordinator?.stop()
    this.segmentationPipeline?.stop()
    subtitlesStore.set(subtitlesSettingsPanelOpenAtom, false)
    subtitlesStore.set(subtitlesSettingsPanelViewAtom, ROOT_VIEW)
    this.showNativeSubtitles()
  }

  private clearNavigationReinitTimeout() {
    if (this.navigationReinitTimeoutId !== null) {
      clearTimeout(this.navigationReinitTimeoutId)
      this.navigationReinitTimeoutId = null
    }
  }

  private setupNavigationListeners() {
    const { events } = this.config

    if (events.navigateStart) {
      window.addEventListener(events.navigateStart, this.handleNavigationStart)
    }

    if (events.navigateFinish) {
      window.addEventListener(events.navigateFinish, this.handleNavigationFinish)
    }
  }

  private handleNavigationStart = () => {
    if (!this.videoIdChanged) {
      return
    }

    this.hasPendingNavigationReset = true
    this.clearVisibleStateForNavigation()
  }

  private handleNavigationFinish = () => {
    if (!this.hasPendingNavigationReset) {
      return
    }

    this.clearNavigationReinitTimeout()
    this.navigationReinitTimeoutId = setTimeout(() => {
      this.navigationReinitTimeoutId = null
      void this.handleNavigation()
    }, NAVIGATION_HANDLER_DELAY)
  }

  notifyNavigation() {
    if (this.destroyed) return
    this.hasPendingNavigationReset = true
    this.clearVisibleStateForNavigation()

    this.clearNavigationReinitTimeout()
    this.navigationReinitTimeoutId = setTimeout(() => {
      this.navigationReinitTimeoutId = null
      void this.handleNavigation()
    }, NAVIGATION_HANDLER_DELAY)
  }

  /** The page left the player for one with no video: stop its work and start nothing. */
  notifyLeave() {
    if (this.destroyed) return
    this.switchOperationId++
    this.playerGeneration++
    this.trackChangeRefreshPromise = null
    this.hasPendingNavigationReset = false
    this.clearVisibleStateForNavigation()
    // No reset follows to drop the session, and a toggle would resume it on a player that is gone.
    this.clearRuntimeSession()
    // Its controls may stay hidden or vanish; the next player gets a button of its own.
    this.removeTranslateButton()
  }

  private async handleNavigation() {
    // A -> B -> A still needs to restore the state torn down at navigation start.
    if (!this.hasPendingNavigationReset || this.destroyed) {
      return
    }

    this.hasPendingNavigationReset = false
    this.resetForNavigation()
    await this.attachPlayer()
  }

  private setupAdObserver() {
    if (!this.config.isAdPlaying) {
      return
    }

    this.teardownAdObserver()

    const player = document.querySelector<HTMLElement>(this.config.selectors.playerContainer)
    if (!player) {
      subtitlesStore.set(adPlayingAtom, false)
      return
    }

    this.observedAdPlayer = player
    this.syncAdPlayingState()

    this.adObserver = new MutationObserver(() => {
      this.syncAdPlayingState()
    })
    this.adObserver.observe(player, { attributes: true, attributeFilter: ["class"] })
  }

  private teardownAdObserver() {
    this.adObserver?.disconnect()
    this.adObserver = null
    this.observedAdPlayer = null
    subtitlesStore.set(adPlayingAtom, false)
  }

  private syncAdPlayingState() {
    const isAdPlaying = this.config.isAdPlaying
    if (!isAdPlaying) {
      return
    }

    const player =
      this.observedAdPlayer ??
      document.querySelector<HTMLElement>(this.config.selectors.playerContainer)

    const playing = !!player && isAdPlaying(player)
    const wasPlaying = subtitlesStore.get(adPlayingAtom)
    if (playing === wasPlaying) {
      return
    }

    subtitlesStore.set(adPlayingAtom, playing)

    // Resync content time when the ad ends so the next cue is correct immediately.
    if (!playing) {
      this.subtitlesScheduler?.resyncFromVideo()
      this.translationCoordinator?.requestTick()
    }
  }

  private async renderTranslateButton() {
    const controlsBar = this.config.selectors.controlsBar
    if (!controlsBar) {
      return
    }

    const generation = this.playerGeneration
    const container = await waitForElement(controlsBar)
    if (this.isPlayerSuperseded(generation)) return
    if (!container) {
      if (!this.config.embedded) {
        toastManager.add({
          type: "error",
          title: i18n.t("subtitles.errors.controlsBarNotFound"),
        })
      }
      return
    }

    const existingButton = container.querySelector<HTMLElement>(`#${TRANSLATE_BUTTON_CONTAINER_ID}`)
    if (existingButton) {
      removeReactShadowHost(existingButton)
    }

    const toggleButton = renderSubtitlesTranslateButton({
      adapter: this,
      height: this.config.translateButtonHeight,
    })

    if (this.config.embedded) {
      container.appendChild(toggleButton)
    } else {
      container.insertBefore(toggleButton, container.firstChild)
    }
  }

  private async tryAutoStartSubtitles() {
    const generation = this.playerGeneration
    const config = await getLocalConfig()
    if (this.isPlayerSuperseded(generation)) return
    const autoStart = config?.videoSubtitles?.autoStart?.[this.config.platform] ?? false

    if (!autoStart) return

    if (this.config.embedded) {
      const video = this.subtitlesScheduler?.getVideoElement()
      if (!video) return

      if (video.paused) {
        this.cancelFirstPlayStart()
        this.firstPlayController = new AbortController()
        video.addEventListener("playing", () => this.toggleSubtitlesWithSource(true, "auto"), {
          once: true,
          signal: this.firstPlayController.signal,
        })
        return
      }
    }

    this.toggleSubtitlesWithSource(true, "auto")
  }

  // A choice the reader makes before the first play outranks the automatic start.
  private cancelFirstPlayStart() {
    this.firstPlayController?.abort()
    this.firstPlayController = null
  }

  private toggleSubtitlesWithSource(enabled: boolean, source: SubtitlesToggleSource) {
    if (this.destroyed) return
    if (source !== "auto") this.cancelFirstPlayStart()
    this.handleToggleSubtitles(enabled, {
      analyticsContext: enabled
        ? createFeatureUsageContext(
            ANALYTICS_FEATURE.VIDEO_SUBTITLES,
            TOGGLE_SOURCE_SURFACE[source],
          )
        : undefined,
      // Only an automatic start goes quiet: a reader who asked still hears why nothing came.
      quiet: source === "auto" && QUIET_AUTO_START_PLATFORMS.has(this.config.platform),
    })
  }

  private handleToggleSubtitles(enabled: boolean, options: SubtitlesStartOptions = {}) {
    if (enabled) {
      void this.switchSubtitlesFetcher(SUBTITLES_SOURCE.NATIVE, options)
    } else {
      this.switchOperationId++
      this.subtitlesScheduler?.hide()
      this.showNativeSubtitles()
      this.translationCoordinator?.stop()
    }
  }

  private async switchSubtitlesFetcher(
    next: SubtitlesSource,
    options: SubtitlesStartOptions = {},
  ): Promise<void> {
    const make = this.fetchers[next]
    if (!make || this.destroyed) {
      return
    }

    const operationId = ++this.switchOperationId

    if (next !== this.source) {
      this.fetcher.cleanup()
      this.source = next
      subtitlesStore.set(subtitlesSourceAtom, next)
      this.fetcher = make()
      this.clearSourceCache()
      this.clearRuntimeSession()
    }

    // Showing first would flash the toggle ON on every captionless video.
    if (options.quiet) {
      // Nobody asked for an automatic start, so one that cannot reach the video stays quiet too.
      const hasSubtitles = await this.fetcher.hasAvailableSubtitles().catch(() => false)
      // The check can wait seconds for cues; a toggle or a navigation since then starts its own.
      if (this.isSuperseded(operationId) || this.hasPendingNavigationReset) return
      if (!hasSubtitles) {
        this.handleToggleSubtitles(false)
        return
      }
    }

    this.subtitlesScheduler?.start()
    this.subtitlesScheduler?.show()
    this.hideNativeSubtitles()

    await this.startTranslation(options)
    // A newer switch or a navigation invalidated this run; anything acting on
    // the result below would touch a session that is no longer current.
    if (operationId !== this.switchOperationId) {
      return
    }
  }

  private async refreshSourceTrackIfNeeded(): Promise<void> {
    const scheduler = this.subtitlesScheduler
    if (!scheduler || !scheduler.isActive()) {
      return
    }

    const useSameTrack = await this.fetcher.shouldUseSameTrack()
    if (useSameTrack) {
      return
    }

    this.clearRuntimeSession()
    this.clearSourceCache()
    this.fetcher.cleanup()
    scheduler.reset()
    scheduler.setState("loading")

    await this.startTranslation()
  }

  private showNativeSubtitles() {
    this.fetcher.showNativeSubtitles?.()
    if (!this.isNativeSubtitlesHidden) {
      return
    }

    const style = document.getElementById(HIDE_NATIVE_CAPTIONS_STYLE_ID)
    style?.remove()
    this.isNativeSubtitlesHidden = false
  }

  private hideNativeSubtitles() {
    this.fetcher.hideNativeSubtitles?.()
    if (this.isNativeSubtitlesHidden || !this.config.selectors.nativeSubtitles) {
      return
    }

    if (document.getElementById(HIDE_NATIVE_CAPTIONS_STYLE_ID)) {
      this.isNativeSubtitlesHidden = true
      return
    }

    const style = document.createElement("style")
    style.id = HIDE_NATIVE_CAPTIONS_STYLE_ID
    style.textContent = `
      ${this.config.selectors.nativeSubtitles},
      ${this.config.selectors.nativeSubtitles} * {
        display: none !important;
        opacity: 0 !important;
        visibility: hidden !important;
      }
    `
    document.head.appendChild(style)
    this.isNativeSubtitlesHidden = true
  }

  private isCurrentOperation(operationId: number) {
    return !this.destroyed && operationId === this.switchOperationId
  }

  private async startTranslation({ analyticsContext, quiet = false }: SubtitlesStartOptions = {}) {
    const operationId = this.switchOperationId
    let providerAnalytics = UNKNOWN_FEATURE_PROVIDER

    try {
      const analyticsConfig = await getLocalConfig()
      if (!this.isCurrentOperation(operationId)) return false
      // Resolve through the capability registry, not providersConfig: Built-in
      // AI is synthesized by the registry and is never a row there, so the
      // lookup returned undefined and every hosted subtitle run was reported as
      // provider "unknown" — the one metric that would size hosted adoption.
      providerAnalytics = classifyResolvedProvider(
        analyticsConfig
          ? resolveProviderRefForCapability(
              "videoSubtitles",
              analyticsConfig.providersConfig,
              analyticsConfig.videoSubtitles.providerId,
            )
          : null,
      )
      const currentVideoId = this.config.getVideoId?.() ?? ""
      const hasCurrentSession =
        this.sessionProcessedFragments.length > 0 && this.sessionVideoId === currentVideoId
      this.sessionVideoId = currentVideoId

      // Only a running session can be resumed, so a fresh start skips the track check.
      const useSameTrack = hasCurrentSession && (await this.fetcher.shouldUseSameTrack())
      if (!this.isCurrentOperation(operationId)) return false

      if (useSameTrack) {
        // Translated sessions create a coordinator; passthrough sessions only cache rendered fragments.
        if (this.translationCoordinator) {
          // Clear failed states to allow retry on resume
          if (analyticsConfig) this.translationCoordinator.applyConfig(analyticsConfig)
          this.translationCoordinator.clearFailed()
          this.segmentationPipeline?.clearFailedStarts()
          if (analyticsContext) void recordTranslationUse()
          this.translationCoordinator.start()
        } else {
          this.subtitlesScheduler?.supplementSubtitles(this.sessionProcessedFragments)
          this.subtitlesScheduler?.setState("idle")
        }
        if (analyticsContext) {
          void trackFeatureUsed({
            ...analyticsContext,
            ...providerAnalytics,
            outcome: "success",
          })
        }
        return true
      }

      this.clearRuntimeSession()
      this.sessionVideoId = currentVideoId
      this.subtitlesScheduler?.reset()

      // A quiet start stays invisible until there is something to show.
      if (!quiet) {
        this.subtitlesScheduler?.setState("loading")
      }

      await this.getOrLoadSourceSubtitles()
      if (!this.isCurrentOperation(operationId)) return false
      this.sessionSubtitles = this.sourceSubtitles

      const skipTranslation = await this.shouldSkipTranslationForCurrentTrack()
      if (!this.isCurrentOperation(operationId)) return false
      if (skipTranslation) {
        this.processPassthroughSubtitles()
      } else {
        if (analyticsContext) void recordTranslationUse()
        await this.processTranslatedSubtitles()
        if (!this.isCurrentOperation(operationId)) return false
      }
      if (analyticsContext) {
        void trackFeatureUsed({
          ...analyticsContext,
          ...providerAnalytics,
          outcome: "success",
        })
      }
      return true
    } catch (error) {
      if (!this.isCurrentOperation(operationId)) return false
      // Not a failure: the video has none, or an automatic start lost it. Skipping analytics
      // too, since on a quiet site this is most videos and nothing actually ran.
      if (quiet && (error instanceof NoSubtitlesError || error instanceof VideoNotFoundError)) {
        if (operationId === this.switchOperationId) {
          this.handleToggleSubtitles(false)
        }
        return false
      }

      if (analyticsContext) {
        void trackFeatureUsed({
          ...analyticsContext,
          ...providerAnalytics,
          outcome: "failure",
        })
      }

      // A deliberate teardown — a superseded switch or a navigation — not a
      // failure the user should read about. Its message is the literal string
      // "Aborted", which would otherwise be painted onto the player untranslated.
      if (error instanceof DOMException && error.name === "AbortError") {
        return false
      }

      const errorMessage = error instanceof Error ? error.message : String(error)

      if (error instanceof ToastSubtitlesError) {
        // The loading state has no auto-hide of its own (unlike "error"), so
        // the toast branch has to clear it — otherwise the loading pill stays
        // on the player forever after a wall.
        this.subtitlesScheduler?.setState("idle")
        showSubtitlesErrorToast(errorMessage, error.action)
      } else {
        this.subtitlesScheduler?.setState("error", {
          message: this.config.silentErrors ? "" : errorMessage,
        })
      }
      return false
    }
  }

  private async shouldSkipTranslationForCurrentTrack(): Promise<boolean> {
    const config = await getLocalConfig()
    const targetLanguage = config?.language.targetCode
    const sourceLanguage = resolveLanguageCodeFromLocale(this.fetcher.getSourceLanguage())

    if (!targetLanguage || !sourceLanguage) {
      return false
    }

    return sourceLanguage === targetLanguage
  }

  private processPassthroughSubtitles() {
    this.sessionProcessedFragments = this.sourceProcessedSubtitles.map((fragment) => ({
      ...fragment,
      translation: fragment.text,
    }))
    this.publishSourceTrack(this.sourceProcessedSubtitles)
    this.subtitlesScheduler?.supplementSubtitles(this.sessionProcessedFragments)
    this.subtitlesScheduler?.setState("idle")
  }

  private publishSourceTrack(fragments: SubtitlesFragment[]) {
    // timeupdate may not have fired yet (paused / enable mid-video); keep display time fresh.
    const video = this.subtitlesScheduler?.getVideoElement()
    if (video) {
      subtitlesStore.set(currentTimeMsAtom, video.currentTime * 1000)
    }
    subtitlesStore.set(sourceTrackAtom, [...fragments])
  }

  private replaceSourceTrackWindow(
    windowStartMs: number,
    windowEndMs: number,
    nextFragments: SubtitlesFragment[],
  ) {
    const previous = subtitlesStore.get(sourceTrackAtom)
    // Drop any cue that overlaps the window (not just cues whose start falls inside it).
    // Half-open: keep if end <= windowStart || start >= windowEnd.
    const kept = previous.filter(
      (fragment) => fragment.end <= windowStartMs || fragment.start >= windowEndMs,
    )
    const next = [...kept, ...nextFragments].sort((a, b) => a.start - b.start)
    this.publishSourceTrack(next)
  }

  private async processTranslatedSubtitles() {
    const operationId = this.switchOperationId
    const scheduler = this.subtitlesScheduler
    if (!scheduler) return

    const config = await getLocalConfig()
    if (!this.isCurrentOperation(operationId)) return

    const useAiSegmentation = !!config?.videoSubtitles?.aiSegmentation

    const sessionFragments = [...this.sourceProcessedSubtitles]

    // Source track for display fallback; scheduler only receives translated cues
    // later. Published before the provider resolve below, which none of this
    // depends on: for a hosted provider that resolve can reach the network, and
    // this is the only path that puts captions on screen for the translated
    // flow — so sequencing it second made the original captions wait on a round
    // trip they never needed, and a hung request (backgroundFetch carries no
    // timeout) left the player in "loading" showing nothing at all.
    this.publishSourceTrack(sessionFragments)

    // Resolved once per session; the cache key needs the same identity the
    // background will use, and a hosted ref costs one status fetch here rather
    // than one per fragment.
    const providerRef = config ? await resolveSubtitlesProviderRef(config, "videoSubtitles") : null
    if (!this.isCurrentOperation(operationId)) return
    this.sessionProcessedFragments = sessionFragments

    const videoContext: SubtitlesVideoContext = {
      videoTitle: document.title || "",
      videoDescription: getDocumentDescription(document),
      subtitlesTextContent: this.sessionSubtitles.map((f) => f.text).join(""),
    }

    if (useAiSegmentation) {
      this.segmentationPipeline = new SegmentationPipeline({
        baselineFragments: this.sourceProcessedSubtitles,
        rawFragments: this.sessionSubtitles,
        getVideoElement: () => this.subtitlesScheduler?.getVideoElement() ?? null,
        getSourceLanguage: () => this.fetcher.getSourceLanguage(),
        // The session ref covers segmentation too: both subtitle routes gate on
        // the same hosted feature, and per-block re-resolution would cost a
        // hostedAi.status round trip per look-ahead window.
        providerRef: providerRef && canProviderRefGenerateText(providerRef) ? providerRef : null,
        preSegmented: this.fetcher.isPreSegmented?.(),
        onChunkSegmented: (chunk, nextFragments) => {
          if (chunk.length === 0 || !chunk[0]) return
          const chunkStart = chunk[0].start
          const chunkEnd = chunk.at(-1)!.end
          this.replaceSourceTrackWindow(chunkStart, chunkEnd, nextFragments)
          // Drop identity-changed/spanning translations; keep translations for unchanged cues
          // so preSegmented (and partial AI recuts) do not wipe work then skip re-translate.
          scheduler.reconcileTranslatedCuesAfterRecut(chunkStart, chunkEnd, nextFragments)
          this.translationCoordinator?.noteFragmentListChanged()
        },
      })
    }

    this.translationCoordinator = new TranslationCoordinator({
      getFragments: () =>
        this.segmentationPipeline
          ? this.segmentationPipeline.processedFragments
          : this.sessionProcessedFragments,
      getVideoElement: () => scheduler.getVideoElement(),
      getCurrentState: () => scheduler.getState(),
      segmentationPipeline: this.segmentationPipeline,
      onTranslated: (fragments) => scheduler.supplementSubtitles(fragments),
      onStateChange: (state, data) => scheduler.setState(state, data),
    })
    if (config) this.translationCoordinator.applyConfig(config)
    this.translationCoordinator.start(videoContext)
    const summaryContextHash = buildSubtitlesSummaryContextHash(
      videoContext,
      providerRef ?? undefined,
    )
    this.subtitlesSummaryContextHash = summaryContextHash ?? null

    void fetchSubtitlesSummary(videoContext).then((summary) => {
      if (!this.isCurrentOperation(operationId) || !summaryContextHash) {
        return
      }

      if (this.subtitlesSummaryContextHash !== summaryContextHash) {
        return
      }

      videoContext.summary = summary
    })
  }
}
