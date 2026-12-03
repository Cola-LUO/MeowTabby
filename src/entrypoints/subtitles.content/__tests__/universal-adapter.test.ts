import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { OverlaySubtitlesError, ToastSubtitlesError } from "@/utils/subtitles/errors"
import { adPlayingAtom, currentTimeMsAtom, sourceTrackAtom, subtitlesStore } from "../atoms"
import { TranslationCoordinator } from "../translation-coordinator"
import { UniversalVideoAdapter } from "../universal-adapter"

const mocks = vi.hoisted(() => ({
  getLocalConfig: vi.fn<(...args: any[]) => any>(),
  buildSubtitlesSummaryContextHash: vi.fn<(...args: any[]) => any>(() => null),
  fetchSubtitlesSummary: vi.fn<(...args: any[]) => any>().mockResolvedValue(undefined),
  translateSubtitles: vi.fn<(...args: any[]) => any>(),
  resolveSubtitlesProviderRef: vi.fn<(...args: any[]) => any>(),
  showSubtitlesErrorToast: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/subtitles/toast", () => ({
  showSubtitlesErrorToast: mocks.showSubtitlesErrorToast,
}))

vi.mock("@/utils/config/storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/utils/config/storage")>()
  return {
    ...actual,
    getLocalConfig: mocks.getLocalConfig,
  }
})

vi.mock("@/utils/subtitles/processor/translator", () => ({
  buildSubtitlesSummaryContextHash: mocks.buildSubtitlesSummaryContextHash,
  resolveSubtitlesProviderRef: mocks.resolveSubtitlesProviderRef,
  fetchSubtitlesSummary: mocks.fetchSubtitlesSummary,
  translateSubtitles: mocks.translateSubtitles,
}))

function createAdapter(fetchResult: Array<{ text: string; start: number; end: number }>) {
  const subtitlesFetcher = {
    fetch: vi.fn<(...args: any[]) => any>().mockResolvedValue(fetchResult),
    cleanup: vi.fn<(...args: any[]) => any>(),
    shouldUseSameTrack: vi.fn<(...args: any[]) => any>().mockResolvedValue(false),
    getSourceLanguage: () => "en",
    hasAvailableSubtitles: vi.fn<(...args: any[]) => any>().mockResolvedValue(true),
  }

  const adapter = new UniversalVideoAdapter({
    config: {
      selectors: {
        video: "video",
        playerContainer: ".player",
        controlsBar: ".controls",
        nativeSubtitles: ".native-subtitles",
      },
      events: {},
    },
    fetchers: {
      native: () => subtitlesFetcher,
    },
  })

  return { adapter, subtitlesFetcher }
}

function attachScheduler(adapter: UniversalVideoAdapter, active: boolean, currentTime = 0) {
  const subtitlesScheduler = {
    isActive: vi.fn<(...args: any[]) => any>(() => active),
    reset: vi.fn<(...args: any[]) => any>(),
    stop: vi.fn<(...args: any[]) => any>(),
    setState: vi.fn<(...args: any[]) => any>(),
    supplementSubtitles: vi.fn<(...args: any[]) => any>(),
    reconcileTranslatedCuesAfterRecut: vi.fn<(...args: any[]) => any>(),
    resyncFromVideo: vi.fn<(...args: any[]) => any>(),
    getVideoElement: vi.fn<(...args: any[]) => any>(() => ({ currentTime })),
    getState: vi.fn<(...args: any[]) => any>(() => "idle"),
  }

  ;(adapter as any).subtitlesScheduler = subtitlesScheduler
  return subtitlesScheduler
}

describe("universalVideoAdapter", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    subtitlesStore.set(sourceTrackAtom, [])
    subtitlesStore.set(currentTimeMsAtom, 0)
    vi.stubGlobal("document", {
      title: "Test video",
      getElementById: vi.fn<(...args: any[]) => any>(() => null),
      querySelector: vi.fn<(...args: any[]) => any>(() => null),
    })
    mocks.getLocalConfig.mockResolvedValue({
      language: {},
      providersConfig: [],
      videoSubtitles: {
        aiSegmentation: false,
        providerId: null,
      },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    subtitlesStore.set(adPlayingAtom, false)
    vi.unstubAllGlobals()
  })

  it("tracks ad state and resyncs subtitles when an ad ends", () => {
    const { adapter } = createAdapter([])
    const scheduler = attachScheduler(adapter, true)
    const requestTick = vi.fn<(...args: any[]) => any>()
    ;(adapter as any).translationCoordinator = { requestTick }

    let playing = true
    const player = {} as HTMLElement
    vi.stubGlobal("document", {
      title: "Test video",
      getElementById: vi.fn<(...args: any[]) => any>(() => null),
      querySelector: vi.fn<(selector: string) => Element | null>(() => player),
    })
    ;(adapter as any).config.isAdPlaying = vi.fn<() => boolean>(() => playing)

    let observerCallback!: MutationCallback
    const observe = vi.fn<(...args: any[]) => any>()
    const disconnect = vi.fn<(...args: any[]) => any>()
    class FakeMutationObserver {
      constructor(callback: MutationCallback) {
        observerCallback = callback
      }

      observe = observe
      disconnect = disconnect
    }
    vi.stubGlobal("MutationObserver", FakeMutationObserver)

    ;(adapter as any).setupAdObserver()

    expect(subtitlesStore.get(adPlayingAtom)).toBe(true)
    expect(observe).toHaveBeenCalledWith(player, {
      attributes: true,
      attributeFilter: ["class"],
    })

    playing = false
    observerCallback([], {} as MutationObserver)

    expect(subtitlesStore.get(adPlayingAtom)).toBe(false)
    expect(scheduler.resyncFromVideo).toHaveBeenCalledTimes(1)
    expect(requestTick).toHaveBeenCalledTimes(1)

    playing = true
    observerCallback([], {} as MutationObserver)
    ;(adapter as any).teardownAdObserver()

    expect(disconnect).toHaveBeenCalledTimes(1)
    expect(subtitlesStore.get(adPlayingAtom)).toBe(false)
  })

  it("keeps raw source subtitles and rebuilds processed source subtitles", async () => {
    const subtitles = [
      { text: "I agree.", start: 0, end: 500 },
      { text: "It is true.", start: 500, end: 1000 },
      { text: "We can do this.", start: 1000, end: 1500 },
      { text: "Let's ship now.", start: 1500, end: 2000 },
    ]
    const { adapter } = createAdapter(subtitles)

    await (adapter as any).getOrLoadSourceSubtitles()

    expect((adapter as any).sourceSubtitles).toEqual(subtitles)
    expect((adapter as any).sourceProcessedSubtitles).toEqual([
      {
        text: "I agree. It is true. We can do this. Let's ship now.",
        start: 0,
        end: 2000,
      },
    ])
  })

  it("reloads subtitles when the source track changes while translation is enabled", async () => {
    const { adapter, subtitlesFetcher } = createAdapter([{ text: "hello", start: 0, end: 500 }])

    const subtitlesScheduler = attachScheduler(adapter, true)

    const clearRuntimeSessionSpy = vi.spyOn(adapter as any, "clearRuntimeSession")
    const clearSourceCacheSpy = vi.spyOn(adapter as any, "clearSourceCache")
    const startTranslationSpy = vi
      .spyOn(adapter as any, "startTranslation")
      .mockResolvedValue(undefined)

    await adapter.handleSourceTrackChanged()

    expect(subtitlesFetcher.shouldUseSameTrack).toHaveBeenCalledTimes(1)
    expect(clearRuntimeSessionSpy).toHaveBeenCalledTimes(1)
    expect(clearSourceCacheSpy).toHaveBeenCalledTimes(1)
    expect(subtitlesFetcher.cleanup).toHaveBeenCalledTimes(1)
    expect(subtitlesScheduler.reset).toHaveBeenCalledTimes(1)
    expect(subtitlesScheduler.setState).toHaveBeenCalledWith("loading")
    expect(startTranslationSpy).toHaveBeenCalledTimes(1)
  })

  it("ignores source track changes when translation is disabled", async () => {
    const { adapter, subtitlesFetcher } = createAdapter([{ text: "hello", start: 0, end: 500 }])

    attachScheduler(adapter, false)
    const startTranslationSpy = vi
      .spyOn(adapter as any, "startTranslation")
      .mockResolvedValue(undefined)

    await adapter.handleSourceTrackChanged()

    expect(subtitlesFetcher.shouldUseSameTrack).not.toHaveBeenCalled()
    expect(startTranslationSpy).not.toHaveBeenCalled()
  })

  it("does not reload subtitles when the selected track is unchanged", async () => {
    const { adapter, subtitlesFetcher } = createAdapter([{ text: "hello", start: 0, end: 500 }])

    const subtitlesScheduler = attachScheduler(adapter, true)
    vi.mocked(subtitlesFetcher.shouldUseSameTrack).mockResolvedValue(true)

    const startTranslationSpy = vi
      .spyOn(adapter as any, "startTranslation")
      .mockResolvedValue(undefined)

    await adapter.handleSourceTrackChanged()

    expect(subtitlesFetcher.shouldUseSameTrack).toHaveBeenCalledTimes(1)
    expect(subtitlesFetcher.cleanup).not.toHaveBeenCalled()
    expect(subtitlesScheduler.reset).not.toHaveBeenCalled()
    expect(subtitlesScheduler.setState).not.toHaveBeenCalled()
    expect(startTranslationSpy).not.toHaveBeenCalled()
  })

  it("delegates translated subtitle downloads to the downloader", async () => {
    const { adapter } = createAdapter([])
    const downloader = {
      download: vi.fn<(...args: any[]) => any>().mockResolvedValue(undefined),
      dispose: vi.fn<(...args: any[]) => any>(),
    }
    ;(adapter as any).translatedSubtitlesDownloader = downloader

    await adapter.downloadTranslatedSubtitles()

    expect(downloader.download).toHaveBeenCalledTimes(1)
  })

  it("returns false from startTranslation when the fetcher fails", async () => {
    const { adapter, subtitlesFetcher } = createAdapter([{ text: "x", start: 0, end: 1 }])
    subtitlesFetcher.fetch.mockRejectedValue(new Error("boom"))
    attachScheduler(adapter, true)

    await expect((adapter as any).startTranslation()).resolves.toBe(false)
  })

  // The loading state has no auto-hide of its own, so a refusal that only
  // raises a toast has to clear it, or the pill stays pinned to the player.
  it("clears the loading state when the refusal is a toast", async () => {
    const { adapter, subtitlesFetcher } = createAdapter([])
    subtitlesFetcher.fetch.mockRejectedValue(
      new ToastSubtitlesError("subtitles.errors.noSubtitlesFound"),
    )
    const scheduler = attachScheduler(adapter, true)

    await expect((adapter as any).startTranslation()).resolves.toBe(false)

    expect(scheduler.setState).toHaveBeenLastCalledWith("idle")
    expect(mocks.showSubtitlesErrorToast).toHaveBeenCalledWith(
      "subtitles.errors.noSubtitlesFound",
      undefined,
    )
  })

  // Nothing on the player would explain a toast pinned to a button, so every
  // subtitles refusal stays docked in the page corner.
  it("leaves a toast error docked in the page corner", async () => {
    const { adapter, subtitlesFetcher } = createAdapter([])
    subtitlesFetcher.fetch.mockRejectedValue(
      new ToastSubtitlesError("subtitles.errors.noSubtitlesFound"),
    )
    attachScheduler(adapter, true)

    await expect((adapter as any).startTranslation()).resolves.toBe(false)

    expect(mocks.showSubtitlesErrorToast).toHaveBeenCalledWith(
      "subtitles.errors.noSubtitlesFound",
      undefined,
    )
  })

  // A superseded switch or a navigation rejects with DOMException("Aborted"),
  // whose message is not user copy and must never be painted on the player.
  it("stays silent when the run was aborted", async () => {
    const { adapter, subtitlesFetcher } = createAdapter([])
    subtitlesFetcher.fetch.mockRejectedValue(new DOMException("Aborted", "AbortError"))
    const scheduler = attachScheduler(adapter, true)

    await expect((adapter as any).startTranslation()).resolves.toBe(false)

    expect(mocks.showSubtitlesErrorToast).not.toHaveBeenCalled()
    expect(scheduler.setState).not.toHaveBeenCalledWith("error", expect.anything())
  })

  // The overlay path already replaces the loading state and auto-hides itself;
  // resetting it here would wipe the message the user needs to read.
  it("keeps rendering overlay errors on the player instead of toasting them", async () => {
    const { adapter, subtitlesFetcher } = createAdapter([])
    subtitlesFetcher.fetch.mockRejectedValue(
      new OverlaySubtitlesError("subtitles.errors.aiServiceUnavailable"),
    )
    const scheduler = attachScheduler(adapter, true)

    await expect((adapter as any).startTranslation()).resolves.toBe(false)

    expect(scheduler.setState).toHaveBeenLastCalledWith("error", {
      message: "subtitles.errors.aiServiceUnavailable",
    })
    expect(mocks.showSubtitlesErrorToast).not.toHaveBeenCalled()
  })

  it("disposes translated subtitle download state when navigation starts", () => {
    const { adapter } = createAdapter([])
    const downloader = {
      download: vi.fn<(...args: any[]) => any>(),
      dispose: vi.fn<(...args: any[]) => any>(),
    }
    ;(adapter as any).translatedSubtitlesDownloader = downloader
    attachScheduler(adapter, false)

    ;(adapter as any).clearVisibleStateForNavigation()

    expect(downloader.dispose).toHaveBeenCalledTimes(1)
  })

  it("publishes source track without seeding untranslated cues into the scheduler", async () => {
    const subtitles = [
      { text: "I agree.", start: 0, end: 500 },
      { text: "It is true.", start: 500, end: 1000 },
    ]
    const { adapter } = createAdapter(subtitles)
    const subtitlesScheduler = attachScheduler(adapter, true)

    mocks.getLocalConfig.mockResolvedValue({
      language: { targetCode: "zh-CN" },
      providersConfig: [],
      videoSubtitles: {
        aiSegmentation: false,
        providerId: null,
      },
    })

    await (adapter as any).getOrLoadSourceSubtitles()
    ;(adapter as any).sessionSubtitles = (adapter as any).sourceSubtitles

    const startSpy = vi
      .spyOn(TranslationCoordinator.prototype, "start")
      .mockImplementation(() => undefined)

    await (adapter as any).processTranslatedSubtitles()

    const sourceTrack = subtitlesStore.get(sourceTrackAtom)
    expect(sourceTrack.length).toBeGreaterThan(0)
    expect(sourceTrack.every((f) => f.translation === undefined)).toBe(true)

    // Scheduler must not receive untranslated seeds; only coordinator will push translations later.
    expect(subtitlesScheduler.supplementSubtitles).not.toHaveBeenCalled()
    expect(startSpy).toHaveBeenCalled()

    startSpy.mockRestore()
  })

  it("publishes the source track without waiting on the provider resolve", async () => {
    const { adapter } = createAdapter([{ text: "hello", start: 0, end: 1000 }])
    attachScheduler(adapter, true)

    await (adapter as any).getOrLoadSourceSubtitles()
    ;(adapter as any).sessionSubtitles = (adapter as any).sourceSubtitles

    const startSpy = vi
      .spyOn(TranslationCoordinator.prototype, "start")
      .mockImplementation(() => undefined)

    // A hosted resolve reaches the network, and backgroundFetch carries no
    // timeout — so a dead connection never settles this. The original captions
    // need nothing from it, and this is the only path that puts captions on
    // screen for the translated flow: ordering it after the resolve left the
    // player in "loading" showing nothing at all.
    // Once, not permanently: clearAllMocks between tests drops calls but keeps
    // implementations, so a never-settling mockReturnValue would hang the next
    // test instead of this one.
    mocks.resolveSubtitlesProviderRef.mockReturnValueOnce(new Promise(() => {}))

    void (adapter as any).processTranslatedSubtitles()
    await Promise.resolve()
    await Promise.resolve()

    expect(subtitlesStore.get(sourceTrackAtom).length).toBeGreaterThan(0)

    startSpy.mockRestore()
  })

  it("syncs currentTimeMsAtom from the video when publishing the source track", async () => {
    const { adapter } = createAdapter([{ text: "hello", start: 0, end: 1000 }])
    attachScheduler(adapter, true, 42.5)

    await (adapter as any).getOrLoadSourceSubtitles()
    ;(adapter as any).sessionSubtitles = (adapter as any).sourceSubtitles

    const startSpy = vi
      .spyOn(TranslationCoordinator.prototype, "start")
      .mockImplementation(() => undefined)

    await (adapter as any).processTranslatedSubtitles()

    expect(subtitlesStore.get(currentTimeMsAtom)).toBe(42_500)

    startSpy.mockRestore()
  })

  it("replaceSourceTrackWindow drops cues that overlap the window by interval", () => {
    const { adapter } = createAdapter([])
    attachScheduler(adapter, true)

    // Spans into the replace window even though its start is before windowStart.
    subtitlesStore.set(sourceTrackAtom, [
      { text: "overlap", start: 0, end: 1500 },
      { text: "after", start: 2000, end: 3000 },
    ])

    ;(adapter as any).replaceSourceTrackWindow(1000, 2000, [
      { text: "recut", start: 1000, end: 2000 },
    ])

    expect(subtitlesStore.get(sourceTrackAtom)).toEqual([
      { text: "recut", start: 1000, end: 2000 },
      { text: "after", start: 2000, end: 3000 },
    ])
  })
  it("销毁后模型解析才返回时，不重新创建旧视频翻译任务", async () => {
    const { adapter } = createAdapter([{ text: "old", start: 0, end: 1000 }])
    attachScheduler(adapter, true)
    let releaseProvider!: (value: unknown) => void
    mocks.resolveSubtitlesProviderRef.mockReturnValueOnce(
      new Promise((resolve) => {
        releaseProvider = resolve
      }),
    )
    const start = vi.spyOn(TranslationCoordinator.prototype, "start").mockImplementation(() => {})
    const task = (adapter as any).processTranslatedSubtitles()
    await Promise.resolve()
    await Promise.resolve()
    adapter.destroy()
    releaseProvider(null)
    await task
    expect(start).not.toHaveBeenCalled()
    expect((adapter as any).translationCoordinator).toBeNull()
    expect(subtitlesStore.get(sourceTrackAtom)).toEqual([])
  })
})
