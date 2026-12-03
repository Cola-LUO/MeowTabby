import type { SegmentationPipeline } from "./segmentation-pipeline"
import type { Config } from "@/types/config/config"
import type { BatchQueueConfig } from "@/types/config/translate"
import type { SubtitlesVideoContext } from "@/utils/subtitles/processor/translator"
import type { StateData, SubtitlesFragment, SubtitlesState } from "@/utils/subtitles/types"
import { storage } from "#imports"
import { configSchema } from "@/types/config/config"
import { isLLMProviderConfig } from "@/types/config/provider"
import { getLocalConfig } from "@/utils/config/storage"
import { CONFIG_STORAGE_KEY } from "@/utils/constants/config"
import { TRANSLATE_LOOK_AHEAD_MS, TRANSLATION_BATCH_SIZE } from "@/utils/constants/subtitles"
import { HostedAiProviderUnavailableError } from "@/utils/providers/provider-ref"
import { resolveProviderRefForCapability } from "@/utils/providers/provider-registry"
import { isPermanentRequestError } from "@/utils/request/retry-policy"
import { effectiveLookAheadMs } from "@/utils/subtitles/lookahead"
import { translateSubtitles } from "@/utils/subtitles/processor/translator"
import { adPlayingAtom, subtitlesStore } from "./atoms"

export interface TranslationCoordinatorOptions {
  getFragments: () => SubtitlesFragment[]
  getVideoElement: () => HTMLVideoElement | null
  getCurrentState: () => SubtitlesState
  segmentationPipeline: SegmentationPipeline | null
  onTranslated: (fragments: SubtitlesFragment[]) => void
  onStateChange: (state: SubtitlesState, data?: Omit<StateData, "state">) => void
}

function fragmentIdentity(fragment: Pick<SubtitlesFragment, "end" | "text">): string {
  return `${fragment.end}\0${fragment.text}`
}

export class TranslationCoordinator {
  private translatingStarts = new Set<number>()
  private translatedStarts = new Set<number>()
  private failedStarts = new Set<number>()
  private failedErrors = new Map<number, unknown>()
  /** Identity of the cue (end+text) associated with a booked start. */
  private knownIdentities = new Map<number, string>()
  /** False after stop(); blocks chained ticks and in-flight result application. */
  private active = false
  /** Bumped on stop() so in-flight batches cannot apply after stop/start. */
  private runId = 0
  private lastEmittedState: SubtitlesState = "idle"
  private videoContext: SubtitlesVideoContext = { videoTitle: "", subtitlesTextContent: "" }
  private listenersAttached = false
  private retryTimers = new Set<ReturnType<typeof setTimeout>>()
  private held = false
  private playRetryTimer: ReturnType<typeof setTimeout> | undefined
  private seekSettleTimer: ReturnType<typeof setTimeout> | undefined
  private unwatchConfig: (() => void) | null = null
  private batchLimits: BatchQueueConfig = {
    maxItemsPerBatch: TRANSLATION_BATCH_SIZE,
    maxCharactersPerBatch: Number.POSITIVE_INFINITY,
  }

  private getFragments: () => SubtitlesFragment[]
  private getVideoElement: () => HTMLVideoElement | null
  private getCurrentState: () => SubtitlesState
  private segmentationPipeline: SegmentationPipeline | null
  private onTranslated: (fragments: SubtitlesFragment[]) => void
  private onStateChange: (state: SubtitlesState, data?: Omit<StateData, "state">) => void

  constructor(options: TranslationCoordinatorOptions) {
    this.getFragments = options.getFragments
    this.getVideoElement = options.getVideoElement
    this.getCurrentState = options.getCurrentState
    this.segmentationPipeline = options.segmentationPipeline
    this.onTranslated = options.onTranslated
    this.onStateChange = options.onStateChange
  }

  start(videoContext?: SubtitlesVideoContext) {
    if (videoContext !== undefined) {
      this.videoContext = videoContext
    }

    const video = this.getVideoElement()
    if (!video) return

    this.active = true
    this.attachVideoListeners(video)
    if (!this.unwatchConfig) {
      this.unwatchConfig = storage.watch<Config>(
        `local:${CONFIG_STORAGE_KEY}`,
        (next, previous) => {
          const parsed = configSchema.safeParse(next)
          if (!parsed.success) return
          this.applyConfig(parsed.data)
          const selected = (config: Config) =>
            config.providersConfig.find(
              (provider) => provider.id === config.videoSubtitles.providerId,
            )
          if (
            parsed.data.videoSubtitles.providerId !== previous?.videoSubtitles.providerId ||
            JSON.stringify(selected(parsed.data)) !==
              (previous ? JSON.stringify(selected(previous)) : undefined)
          ) {
            this.retryFailed()
          }
        },
      )
    }

    if (this.segmentationPipeline) {
      this.segmentationPipeline.start()
    }

    this.handleTranslationTick()
  }

  stop() {
    this.active = false
    this.runId += 1
    // 使旧请求失效，重新开启时可以立即提交当前字幕。
    this.translatingStarts.clear()
    this.clearRetryTimers()
    this.detachVideoListeners()
    this.unwatchConfig?.()
    this.unwatchConfig = null
    this.segmentationPipeline?.stop()
  }

  /** Kick a nearby pass without waiting for the next timeupdate (e.g. after an ad). */
  requestTick() {
    if (!this.active) return
    this.handleTranslationTick()
  }

  reset() {
    this.active = false
    this.runId += 1
    this.detachVideoListeners()
    this.unwatchConfig?.()
    this.unwatchConfig = null
    this.clearRetryTimers()
    this.translatingStarts.clear()
    this.translatedStarts.clear()
    this.failedStarts.clear()
    this.failedErrors.clear()
    this.held = false
    this.knownIdentities.clear()
    this.lastEmittedState = "idle"
    this.videoContext = { videoTitle: "", subtitlesTextContent: "" }
  }

  private attachVideoListeners(video: HTMLVideoElement) {
    if (this.listenersAttached) return
    video.addEventListener("timeupdate", this.handleTranslationTick)
    video.addEventListener("seeked", this.handleTranslationTick)
    video.addEventListener("seeking", this.handleSeeking)
    video.addEventListener("play", this.handlePlay)
    globalThis.document?.addEventListener("visibilitychange", this.handleVisibilityChange)
    if (this.segmentationPipeline) {
      video.addEventListener("seeked", this.handleSeek)
    }
    this.listenersAttached = true
  }

  private detachVideoListeners() {
    clearTimeout(this.seekSettleTimer)
    this.seekSettleTimer = undefined
    clearTimeout(this.playRetryTimer)
    this.playRetryTimer = undefined
    if (!this.listenersAttached) return
    const video = this.getVideoElement()
    if (video) {
      video.removeEventListener("timeupdate", this.handleTranslationTick)
      video.removeEventListener("seeked", this.handleTranslationTick)
      video.removeEventListener("seeked", this.handleSeek)
      video.removeEventListener("seeking", this.handleSeeking)
      video.removeEventListener("play", this.handlePlay)
    }
    this.listenersAttached = false
    globalThis.document?.removeEventListener("visibilitychange", this.handleVisibilityChange)
  }

  clearFailed() {
    this.held = false
    this.failedStarts.clear()
    this.failedErrors.clear()
    this.clearRetryTimers()
  }

  applyConfig(config: Config) {
    const provider = resolveProviderRefForCapability(
      "videoSubtitles",
      config.providersConfig,
      config.videoSubtitles.providerId,
    )
    this.batchLimits =
      provider && (provider.kind === "system" || isLLMProviderConfig(provider.config))
        ? config.videoSubtitles.batchQueueConfig
        : {
            maxItemsPerBatch: TRANSLATION_BATCH_SIZE,
            maxCharactersPerBatch: Number.POSITIVE_INFINITY,
          }
  }

  retryFailed() {
    this.runId++
    this.translatingStarts.clear()
    this.clearFailed()
    this.lastEmittedState = "idle"
    this.onStateChange("idle")
    this.requestTick()
  }

  private handleVisibilityChange = () => {
    if (document.visibilityState === "visible" && (this.held || this.failedStarts.size > 0)) {
      this.retryFailed()
    }
  }

  private handlePlay = () => {
    if (!this.held && this.failedStarts.size === 0) return
    clearTimeout(this.playRetryTimer)
    this.playRetryTimer = setTimeout(() => {
      this.playRetryTimer = undefined
      if (this.active && !this.getVideoElement()?.paused) this.retryFailed()
    }, 500)
  }

  private clearRetryTimers() {
    this.retryTimers.forEach(clearTimeout)
    this.retryTimers.clear()
  }

  private handleSeeking = () => {
    clearTimeout(this.seekSettleTimer)
    this.seekSettleTimer = setTimeout(() => {
      this.seekSettleTimer = undefined
      this.requestTick()
    }, 200)
    this.handleTranslationTick()
  }

  /**
   * Drop bookkeeping for starts that no longer exist, or whose cue identity
   * (end+text) changed after AI re-segmentation — same start can be a recut line.
   */
  noteFragmentListChanged() {
    if (!this.active) return

    const byStart = new Map(this.getFragments().map((fragment) => [fragment.start, fragment]))

    this.invalidateStaleStarts(this.translatedStarts, byStart)
    this.invalidateStaleStarts(this.translatingStarts, byStart)
    this.invalidateStaleStarts(this.failedStarts, byStart)

    this.handleTranslationTick()
  }

  private invalidateStaleStarts(starts: Set<number>, byStart: Map<number, SubtitlesFragment>) {
    for (const start of [...starts]) {
      const current = byStart.get(start)
      if (!current) {
        starts.delete(start)
        this.failedErrors.delete(start)
        this.knownIdentities.delete(start)
        continue
      }

      const known = this.knownIdentities.get(start)
      if (known !== undefined && known !== fragmentIdentity(current)) {
        starts.delete(start)
        this.failedErrors.delete(start)
        this.knownIdentities.delete(start)
      }
    }
  }

  private rememberIdentity(fragment: SubtitlesFragment) {
    this.knownIdentities.set(fragment.start, fragmentIdentity(fragment))
  }

  private handleTranslationTick = () => {
    if (!this.active || this.held) return
    // Ad timeline can freeze or jump; do not translate against main-video cues mid-ad.
    if (subtitlesStore.get(adPlayingAtom)) return

    const video = this.getVideoElement()
    if (!video) return

    const currentTimeMs = video.currentTime * 1000
    const fragments = this.getFragments()

    this.updateLoadingStateAt(currentTimeMs, fragments)
    if (this.seekSettleTimer !== undefined) return

    if (
      this.segmentationPipeline &&
      !this.segmentationPipeline.isRunning &&
      this.segmentationPipeline.hasUnprocessedChunks()
    ) {
      this.segmentationPipeline.restart()
    }

    const lookAheadMs = effectiveLookAheadMs(TRANSLATE_LOOK_AHEAD_MS, video.playbackRate)
    const pending = fragments.filter(
      (fragment) =>
        !this.translatedStarts.has(fragment.start) &&
        !this.translatingStarts.has(fragment.start) &&
        !this.failedStarts.has(fragment.start) &&
        fragment.start >= currentTimeMs - 5000,
    )
    // 窗口决定何时发起请求，批次继续向后填满；HTTP并发由后台队列控制。
    while (pending.length > 0 && pending[0]!.start <= currentTimeMs + lookAheadMs) {
      const batch: SubtitlesFragment[] = []
      let characters = 0
      while (pending.length > 0 && batch.length < this.batchLimits.maxItemsPerBatch) {
        if (
          batch.length > 0 &&
          characters + pending[0]!.text.length > this.batchLimits.maxCharactersPerBatch
        )
          break
        const fragment = pending.shift()!
        batch.push(fragment)
        characters += fragment.text.length
      }
      void this.translateBatch(batch, currentTimeMs)
    }
  }

  private async translateBatch(batch: SubtitlesFragment[], currentTimeMs: number) {
    if (!this.active) return
    clearTimeout(this.playRetryTimer)
    this.playRetryTimer = undefined
    const runId = this.runId
    batch.forEach((f) => {
      this.translatingStarts.add(f.start)
      this.rememberIdentity(f)
    })

    try {
      const failures: { fragments: SubtitlesFragment[]; error: Error }[] = []
      const translated = await translateSubtitles(
        batch,
        this.videoContext,
        undefined,
        (fragments, error) => {
          failures.push({ fragments, error })
        },
      )
      if (!this.active || runId !== this.runId) {
        return
      }

      // Only accept results whose cue identity still matches the current fragment list.
      const failed = new Set(
        failures.flatMap(({ fragments }) => fragments.map((fragment) => fragment.start)),
      )
      const stillValid = this.filterIdentityValid(translated).filter(
        (fragment) => !failed.has(fragment.start),
      )

      stillValid.forEach((f) => {
        this.translatingStarts.delete(f.start)
        this.translatedStarts.add(f.start)
        this.rememberIdentity(f)
      })
      // Starts that disappeared or were recut mid-request should not stay "translating".
      this.releaseBatch(batch)
      this.onTranslated(stillValid)
      for (const failure of failures) {
        await this.recordFailure(failure.fragments, failure.error, runId)
      }

      const latestTimeMs = this.getCurrentVideoTimeMs(currentTimeMs)
      const latestFragments = this.getFragments()
      this.updateLoadingStateAt(latestTimeMs, latestFragments)
    } catch (error) {
      if (!this.active || runId !== this.runId) {
        return
      }

      this.releaseBatch(batch)
      await this.recordFailure(batch, error, runId)
    } finally {
      // Only the current generation may clear the lock / chain another tick.
      if (runId === this.runId) {
        if (this.active) {
          this.handleTranslationTick()
        }
      }
    }
  }

  private releaseBatch(batch: SubtitlesFragment[]) {
    batch.forEach((fragment) => {
      if (this.knownIdentities.get(fragment.start) === fragmentIdentity(fragment)) {
        this.translatingStarts.delete(fragment.start)
      }
    })
  }

  private async recordFailure(batch: SubtitlesFragment[], error: unknown, runId: number) {
    const valid = this.filterIdentityValid(batch)
    valid.forEach((fragment) => {
      this.failedStarts.add(fragment.start)
      this.failedErrors.set(fragment.start, error)
      this.rememberIdentity(fragment)
    })
    if (valid.length === 0) return
    const permanent =
      error instanceof HostedAiProviderUnavailableError || isPermanentRequestError(error)
    if (permanent) this.held = true
    const config = await getLocalConfig()
    if (!this.active || runId !== this.runId) return
    const current = this.filterIdentityValid(valid)
    if (current.length === 0) return
    this.onTranslated(
      current.map((fragment) => ({
        ...fragment,
        translation:
          config?.videoSubtitles.style.displayMode === "translationOnly" ? fragment.text : "",
      })),
    )
    this.updateLoadingStateAt(this.getCurrentVideoTimeMs(0), this.getFragments())
    if (permanent) return
    const retryTimer = setTimeout(() => {
      this.retryTimers.delete(retryTimer)
      if (!this.active || runId !== this.runId) return
      current.forEach((fragment) => {
        if (this.knownIdentities.get(fragment.start) === fragmentIdentity(fragment)) {
          this.failedStarts.delete(fragment.start)
          this.failedErrors.delete(fragment.start)
        }
      })
      this.requestTick()
    }, 10_000)
    this.retryTimers.add(retryTimer)
  }

  private getCurrentVideoTimeMs(fallbackTimeMs: number): number {
    const video = this.getVideoElement()
    if (!video) {
      return fallbackTimeMs
    }
    return video.currentTime * 1000
  }

  /** Keep only cues whose start+end+text still match the live fragment list. */
  private filterIdentityValid(fragments: SubtitlesFragment[]): SubtitlesFragment[] {
    const byStart = new Map(this.getFragments().map((fragment) => [fragment.start, fragment]))
    return fragments.filter((fragment) => {
      const current = byStart.get(fragment.start)
      return !!current && current.end === fragment.end && current.text === fragment.text
    })
  }

  private findActiveCue(timeMs: number, fragments: SubtitlesFragment[]): SubtitlesFragment | null {
    return fragments.find((f) => f.start <= timeMs && f.end > timeMs) ?? null
  }

  private isCueResolved(startMs: number): boolean {
    return this.translatedStarts.has(startMs) || this.failedStarts.has(startMs)
  }

  private updateLoadingStateAt(timeMs: number, fragments: SubtitlesFragment[]) {
    if (this.held && this.failedErrors.size > 0) {
      const error = this.failedErrors.values().next().value
      this.lastEmittedState = "error"
      this.onStateChange("error", {
        message: error instanceof Error ? error.message : String(error),
        persistent: true,
      })
      return
    }
    const activeCue = this.findActiveCue(timeMs, fragments)

    if (activeCue && this.failedErrors.has(activeCue.start)) {
      const error = this.failedErrors.get(activeCue.start)
      this.lastEmittedState = "error"
      this.onStateChange("error", {
        message: error instanceof Error ? error.message : String(error),
      })
      return
    }

    if (activeCue) {
      const nextState: SubtitlesState = this.isCueResolved(activeCue.start) ? "idle" : "loading"
      if (nextState === this.lastEmittedState) return
      this.lastEmittedState = nextState
      this.onStateChange(nextState)
      return
    }

    // Gap / music intro / before first cue: never keep the corner loading badge up.
    // Adapter may have set "loading" before fragments were ready; lastEmittedState can
    // still be "idle" while the scheduler state remains "loading" — always clear it.
    if (this.lastEmittedState === "idle" && this.getCurrentState() !== "loading") {
      return
    }
    this.lastEmittedState = "idle"
    this.onStateChange("idle")
  }

  private handleSeek = () => {
    this.segmentationPipeline?.restart()
  }
}
