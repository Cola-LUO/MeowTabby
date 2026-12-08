import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  NAVIGATION_HANDLER_DELAY,
  SUBTITLES_SOURCE,
  TRANSLATE_BUTTON_CONTAINER_ID,
} from "@/utils/constants/subtitles"
import {
  NoSubtitlesError,
  OverlaySubtitlesError,
  ToastSubtitlesError,
  VideoNotFoundError,
} from "@/utils/subtitles/errors"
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
  addToast: vi.fn<(...args: any[]) => any>(),
  waitForElement: vi.fn<(...args: any[]) => any>(),
  removeReactShadowHost: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: { add: mocks.addToast },
}))

vi.mock("@/utils/dom/wait-for-element", () => ({
  waitForElement: mocks.waitForElement,
}))

vi.mock("@/utils/react-shadow-host/create-shadow-host", () => ({
  createReactShadowHost: vi.fn<(...args: any[]) => any>(),
  removeReactShadowHost: mocks.removeReactShadowHost,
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
      platform: "youtube",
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
    vi.useRealTimers()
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

  it("auto-starts subtitles when this platform's switch is on", async () => {
    const { adapter } = createAdapter([{ text: "hello", start: 0, end: 500 }])
    attachScheduler(adapter, false)
    mocks.getLocalConfig.mockResolvedValue({
      videoSubtitles: {
        autoStart: { youtube: true, xcom: false, netflix: false, bilibili: false },
      },
    })
    const toggleSpy = vi
      .spyOn(adapter as any, "toggleSubtitlesWithSource")
      .mockImplementation(() => undefined)

    await (adapter as any).tryAutoStartSubtitles()

    expect(toggleSpy).toHaveBeenCalledExactlyOnceWith(true, "auto")
  })

  it("ignores the switches of other platforms", async () => {
    const { adapter } = createAdapter([{ text: "hello", start: 0, end: 500 }])
    attachScheduler(adapter, false)
    mocks.getLocalConfig.mockResolvedValue({
      videoSubtitles: { autoStart: { youtube: false, xcom: true, netflix: true, bilibili: true } },
    })
    const toggleSpy = vi
      .spyOn(adapter as any, "toggleSubtitlesWithSource")
      .mockImplementation(() => undefined)

    await (adapter as any).tryAutoStartSubtitles()

    expect(toggleSpy).not.toHaveBeenCalled()
  })

  // Netflix answers the track check with a round trip to the page, which can take seconds.
  it("starts a fresh load without waiting on the fetcher's track check", async () => {
    const { adapter, subtitlesFetcher } = createAdapter([{ text: "x", start: 0, end: 1 }])
    subtitlesFetcher.shouldUseSameTrack.mockReturnValue(new Promise(() => {}))
    subtitlesFetcher.fetch.mockRejectedValue(new Error("boom"))
    attachScheduler(adapter, true)

    void (adapter as any).startTranslation()

    await vi.waitFor(() => expect(subtitlesFetcher.fetch).toHaveBeenCalledTimes(1))
  })

  describe("quiet auto-start on X and Bilibili", () => {
    function attachStartableScheduler(adapter: UniversalVideoAdapter) {
      let active = false
      const scheduler = {
        ...attachScheduler(adapter, false),
        isActive: vi.fn<() => boolean>(() => active),
        start: vi.fn<(...args: any[]) => any>(),
        show: vi.fn<(...args: any[]) => any>(() => {
          active = true
        }),
        hide: vi.fn<(...args: any[]) => any>(() => {
          active = false
        }),
      }
      ;(adapter as any).subtitlesScheduler = scheduler
      return scheduler
    }

    function setUpVideoWithoutSubtitles() {
      const { adapter, subtitlesFetcher } = createAdapter([])
      ;(adapter as any).config.platform = "xcom"
      // X hides its own captions through the text tracks, not a selector.
      delete (adapter as any).config.selectors.nativeSubtitles
      subtitlesFetcher.hasAvailableSubtitles.mockResolvedValue(false)
      const scheduler = attachStartableScheduler(adapter)
      const autoStart = () =>
        (adapter as any).switchSubtitlesFetcher(SUBTITLES_SOURCE.NATIVE, { quiet: true })
      return { adapter, scheduler, subtitlesFetcher, autoStart }
    }

    it("turns back off without a word when the video has no subtitles", async () => {
      const { scheduler, autoStart } = setUpVideoWithoutSubtitles()

      await autoStart()

      // Never shown, so the toggle does not flash ON while the video is checked.
      expect(scheduler.show).not.toHaveBeenCalled()
      expect(scheduler.setState).not.toHaveBeenCalledWith("loading", expect.anything())
      expect(scheduler.setState).not.toHaveBeenCalledWith("error", expect.anything())
      expect(scheduler.isActive()).toBe(false)
    })

    it("stays quiet when a subtitle track turns out to be empty", async () => {
      const { scheduler, subtitlesFetcher, autoStart } = setUpVideoWithoutSubtitles()
      subtitlesFetcher.hasAvailableSubtitles.mockResolvedValue(true)

      await autoStart()

      expect(scheduler.setState).not.toHaveBeenCalledWith("error", expect.anything())
      expect(scheduler.isActive()).toBe(false)
    })

    it("stays quiet when the check cannot reach the video", async () => {
      const { scheduler, subtitlesFetcher, autoStart } = setUpVideoWithoutSubtitles()
      subtitlesFetcher.hasAvailableSubtitles.mockRejectedValue(
        new OverlaySubtitlesError("video not found"),
      )

      await autoStart()

      expect(scheduler.show).not.toHaveBeenCalled()
      expect(scheduler.setState).not.toHaveBeenCalledWith("error", expect.anything())
      expect(scheduler.isActive()).toBe(false)
    })

    it("stays quiet when the video goes missing after the check", async () => {
      const { scheduler, subtitlesFetcher, autoStart } = setUpVideoWithoutSubtitles()
      subtitlesFetcher.hasAvailableSubtitles
        .mockResolvedValueOnce(true)
        .mockRejectedValueOnce(new VideoNotFoundError())

      await autoStart()

      expect(scheduler.setState).not.toHaveBeenCalledWith("error", expect.anything())
      expect(scheduler.isActive()).toBe(false)
    })

    it("tells a reader who asked that the video cannot be reached", async () => {
      const { adapter, scheduler, subtitlesFetcher } = setUpVideoWithoutSubtitles()
      subtitlesFetcher.hasAvailableSubtitles.mockRejectedValue(
        new OverlaySubtitlesError("video not found"),
      )

      await (adapter as any).switchSubtitlesFetcher(SUBTITLES_SOURCE.NATIVE)

      expect(scheduler.setState).toHaveBeenCalledWith("error", { message: "video not found" })
    })

    it("turns on once the check finds subtitles", async () => {
      const { adapter, scheduler, subtitlesFetcher, autoStart } = setUpVideoWithoutSubtitles()
      subtitlesFetcher.hasAvailableSubtitles.mockResolvedValue(true)
      const startTranslationSpy = vi
        .spyOn(adapter as any, "startTranslation")
        .mockResolvedValue(true)

      await autoStart()

      expect(scheduler.show).toHaveBeenCalled()
      expect(startTranslationSpy).toHaveBeenCalledWith({ quiet: true })
    })

    it("keeps a start the reader made while the check ran", async () => {
      const { adapter, scheduler, subtitlesFetcher, autoStart } = setUpVideoWithoutSubtitles()
      const check = Promise.withResolvers<boolean>()
      subtitlesFetcher.hasAvailableSubtitles.mockReturnValueOnce(check.promise)
      vi.spyOn(adapter as any, "startTranslation").mockResolvedValue(true)

      const quietStart = autoStart()
      await (adapter as any).switchSubtitlesFetcher(SUBTITLES_SOURCE.NATIVE)
      check.resolve(false)
      await quietStart

      expect(scheduler.hide).not.toHaveBeenCalled()
      expect(scheduler.isActive()).toBe(true)
    })

    it("drops a check that comes back after a navigation began", async () => {
      vi.useFakeTimers()
      const { adapter, subtitlesFetcher, autoStart } = setUpVideoWithoutSubtitles()
      const check = Promise.withResolvers<boolean>()
      subtitlesFetcher.hasAvailableSubtitles.mockReturnValue(check.promise)
      const startTranslationSpy = vi.spyOn(adapter as any, "startTranslation")

      const switching = autoStart()
      adapter.notifyNavigation()
      check.resolve(true)
      await switching

      expect(startTranslationSpy).not.toHaveBeenCalled()
    })

    it("only goes quiet for an automatic start", () => {
      const { adapter } = setUpVideoWithoutSubtitles()
      const switchSpy = vi
        .spyOn(adapter as any, "switchSubtitlesFetcher")
        .mockResolvedValue(undefined)

      ;(adapter as any).toggleSubtitlesWithSource(true, "auto")
      adapter.toggleSubtitlesManually(true)

      expect(switchSpy.mock.calls.map((call) => (call[1] as any).quiet)).toEqual([true, false])
    })

    it("still tells a reader who asked that the video has none", async () => {
      const { adapter, scheduler } = setUpVideoWithoutSubtitles()

      await (adapter as any).switchSubtitlesFetcher(SUBTITLES_SOURCE.NATIVE)

      expect(scheduler.setState).toHaveBeenCalledWith("error", {
        message: new NoSubtitlesError().message,
      })
      expect(scheduler.isActive()).toBe(true)
    })
  })

  describe("notifyLeave", () => {
    it("stops the video it was showing when the page leaves the player", () => {
      const { adapter } = createAdapter([{ text: "hello", start: 0, end: 500 }])
      const subtitlesScheduler = attachScheduler(adapter, true)
      const showNativeSubtitlesSpy = vi.spyOn(adapter as any, "showNativeSubtitles")

      adapter.notifyLeave()

      expect(subtitlesScheduler.stop).toHaveBeenCalled()
      expect(showNativeSubtitlesSpy).toHaveBeenCalled()
    })

    it("starts nothing again when the page leaves before a navigation resets", async () => {
      vi.useFakeTimers()
      const { adapter } = createAdapter([{ text: "hello", start: 0, end: 500 }])
      attachScheduler(adapter, true)
      const handleNavigationSpy = vi.spyOn(adapter as any, "handleNavigation")

      adapter.notifyNavigation()
      adapter.notifyLeave()
      await vi.advanceTimersByTimeAsync(NAVIGATION_HANDLER_DELAY)

      expect(handleNavigationSpy).not.toHaveBeenCalled()
    })

    it("backs out of a start still checking for subtitles when the page leaves the player", async () => {
      const { adapter, subtitlesFetcher } = createAdapter([{ text: "hello", start: 0, end: 500 }])
      attachScheduler(adapter, false)
      const check = Promise.withResolvers<boolean>()
      subtitlesFetcher.hasAvailableSubtitles.mockReturnValue(check.promise)
      const startTranslationSpy = vi.spyOn(adapter as any, "startTranslation")

      const switching = (adapter as any).switchSubtitlesFetcher(SUBTITLES_SOURCE.NATIVE, {
        quiet: true,
      })
      adapter.notifyLeave()
      check.resolve(true)
      await switching

      expect(startTranslationSpy).not.toHaveBeenCalled()
    })

    it("builds no session for a start the page leaves while the provider resolves", async () => {
      const { adapter } = createAdapter([{ text: "hello", start: 0, end: 500 }])
      attachScheduler(adapter, true)
      await (adapter as any).getOrLoadSourceSubtitles()
      ;(adapter as any).sessionSubtitles = (adapter as any).sourceSubtitles
      const startSpy = vi
        .spyOn(TranslationCoordinator.prototype, "start")
        .mockImplementation(() => undefined)
      const provider = Promise.withResolvers<null>()
      mocks.resolveSubtitlesProviderRef.mockReturnValueOnce(provider.promise)

      const processing = (adapter as any).processTranslatedSubtitles()
      adapter.notifyLeave()
      provider.resolve(null)
      await processing

      expect(startSpy).not.toHaveBeenCalled()
      expect((adapter as any).translationCoordinator).toBeNull()

      startSpy.mockRestore()
    })

    it("backs out of a start whose track loads after the page leaves the player", async () => {
      const { adapter, subtitlesFetcher } = createAdapter([])
      attachScheduler(adapter, true)
      const track = Promise.withResolvers<Array<{ text: string; start: number; end: number }>>()
      subtitlesFetcher.fetch.mockReturnValueOnce(track.promise)
      const processSpy = vi.spyOn(adapter as any, "processTranslatedSubtitles")

      const starting = (adapter as any).startTranslation()
      await vi.waitFor(() => expect(subtitlesFetcher.fetch).toHaveBeenCalled())
      adapter.notifyLeave()
      track.resolve([{ text: "hello", start: 0, end: 500 }])

      await expect(starting).resolves.toBe(false)
      expect(processSpy).not.toHaveBeenCalled()
    })

    it("drops the session of the video it leaves", () => {
      const { adapter } = createAdapter([{ text: "hello", start: 0, end: 500 }])
      attachScheduler(adapter, true)
      const coordinator = { stop: vi.fn<() => void>() }
      ;(adapter as any).translationCoordinator = coordinator
      ;(adapter as any).sessionProcessedFragments = [{ text: "hello", start: 0, end: 500 }]
      subtitlesStore.set(sourceTrackAtom, [{ text: "hello", start: 0, end: 500 }])

      adapter.notifyLeave()

      expect(coordinator.stop).toHaveBeenCalled()
      expect((adapter as any).translationCoordinator).toBeNull()
      expect((adapter as any).sessionProcessedFragments).toEqual([])
      expect(subtitlesStore.get(sourceTrackAtom)).toEqual([])
    })

    it("takes the translate button off when the page leaves the player", () => {
      const { adapter } = createAdapter([])
      const button = {} as HTMLElement
      vi.stubGlobal("document", {
        title: "Test video",
        querySelector: vi.fn<(...args: any[]) => any>(() => null),
        getElementById: vi.fn<(id: string) => HTMLElement | null>((id) =>
          id === TRANSLATE_BUTTON_CONTAINER_ID ? button : null,
        ),
      })

      adapter.notifyLeave()

      expect(mocks.removeReactShadowHost).toHaveBeenCalledWith(button)
    })

    describe("an init still waiting on a player the page left", () => {
      function fakeVideo() {
        return {
          addEventListener: vi.fn<(...args: any[]) => any>(),
          removeEventListener: vi.fn<(...args: any[]) => any>(),
          currentTime: 0,
          readyState: 4,
        }
      }

      // Holds the video lookup until the returned call finds the video; other lookups find nothing.
      function holdVideoLookup() {
        const lookup = Promise.withResolvers<unknown>()
        mocks.waitForElement.mockImplementation((selector: string) =>
          selector === "video" ? lookup.promise : Promise.resolve(null),
        )
        return () => lookup.resolve(fakeVideo())
      }

      afterEach(() => {
        mocks.waitForElement.mockReset()
      })

      it("builds no scheduler and reports nothing missing", async () => {
        const { adapter } = createAdapter([])
        const lookup = Promise.withResolvers<unknown>()
        mocks.waitForElement.mockReturnValueOnce(lookup.promise)

        const waiting = (adapter as any).initializeScheduler()
        adapter.notifyLeave()
        lookup.resolve(null)
        await waiting

        expect(mocks.addToast).not.toHaveBeenCalled()
        expect((adapter as any).subtitlesScheduler).toBeNull()
      })

      it("leaves the scheduler to the init after a navigation reset", async () => {
        const { adapter } = createAdapter([])
        const oldLookup = Promise.withResolvers<unknown>()
        const newLookup = Promise.withResolvers<unknown>()
        mocks.waitForElement
          .mockReturnValueOnce(oldLookup.promise)
          .mockReturnValueOnce(newLookup.promise)
        const oldVideo = fakeVideo()
        const newVideo = fakeVideo()

        const first = (adapter as any).initializeScheduler()
        ;(adapter as any).resetForNavigation()
        const second = (adapter as any).initializeScheduler()
        oldLookup.resolve(oldVideo)
        newLookup.resolve(newVideo)
        await Promise.all([first, second])

        expect(oldVideo.addEventListener).not.toHaveBeenCalled()
        expect((adapter as any).subtitlesScheduler.getVideoElement()).toBe(newVideo)
      })

      it("leaves the auto-start to the init that follows the player back", async () => {
        const { adapter } = createAdapter([])
        const findVideo = holdVideoLookup()
        const autoStartSpy = vi.spyOn(adapter as any, "tryAutoStartSubtitles")

        const initializing = adapter.initialize()
        adapter.notifyLeave()
        findVideo()
        await initializing

        expect(autoStartSpy).not.toHaveBeenCalled()
        expect(mocks.addToast).not.toHaveBeenCalled()
      })

      it("still listens for navigations after the page left it", async () => {
        const { adapter } = createAdapter([])
        ;(adapter as any).config.events = {
          navigateStart: "nav-start",
          navigateFinish: "nav-finish",
        }
        const addEventListener = vi.fn<(...args: any[]) => any>()
        vi.stubGlobal("window", { addEventListener })
        const findVideo = holdVideoLookup()

        const initializing = adapter.initialize()
        adapter.notifyLeave()
        findVideo()
        await initializing

        expect(addEventListener.mock.calls.map(([type]) => type)).toEqual([
          "nav-start",
          "nav-finish",
        ])
      })

      it("starts nothing for a navigation the page left before its video came", async () => {
        const { adapter } = createAdapter([])
        const findVideo = holdVideoLookup()
        const autoStartSpy = vi.spyOn(adapter as any, "tryAutoStartSubtitles")
        ;(adapter as any).hasPendingNavigationReset = true

        const navigating = (adapter as any).handleNavigation()
        adapter.notifyLeave()
        findVideo()
        await navigating

        expect(autoStartSpy).not.toHaveBeenCalled()
        expect((adapter as any).subtitlesScheduler).toBeNull()
      })

      it("starts nothing when the page leaves while it reads the config", async () => {
        const { adapter } = createAdapter([])
        const configRead = Promise.withResolvers<unknown>()
        mocks.getLocalConfig.mockReturnValueOnce(configRead.promise)
        const toggleSpy = vi
          .spyOn(adapter as any, "toggleSubtitlesWithSource")
          .mockImplementation(() => undefined)

        const starting = (adapter as any).tryAutoStartSubtitles()
        adapter.notifyLeave()
        configRead.resolve({ videoSubtitles: { autoStart: { youtube: true } } })
        await starting

        expect(toggleSpy).not.toHaveBeenCalled()
      })
    })
  })
})
