// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { storage } from "#imports"
import { CONFIG_STORAGE_KEY } from "@/utils/constants/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { TranslationCoordinator } from "../translation-coordinator"

const mocks = vi.hoisted(() => ({
  translate: vi.fn<(...args: any[]) => any>(),
  getConfig: vi.fn<(...args: any[]) => any>(),
}))
vi.mock("@/utils/subtitles/processor/translator", () => ({
  translateSubtitles: mocks.translate,
}))
vi.mock("@/utils/config/storage", () => ({ getLocalConfig: mocks.getConfig }))

const coordinators: TranslationCoordinator[] = []
function setUp(fragments = [{ text: "hello", start: 0, end: 2000 }]) {
  const video = document.createElement("video")
  const onTranslated = vi.fn<(...args: any[]) => any>()
  let state = "idle" as "idle" | "loading" | "error"
  const onStateChange = vi.fn<(...args: any[]) => any>((next: typeof state) => {
    state = next
  })
  const coordinator = new TranslationCoordinator({
    getFragments: () => fragments,
    getVideoElement: () => video,
    getCurrentState: () => state,
    segmentationPipeline: null,
    onTranslated,
    onStateChange,
  })
  coordinators.push(coordinator)
  return { coordinator, video, onTranslated, onStateChange }
}

beforeEach(() => {
  vi.useFakeTimers()
  mocks.translate.mockReset()
  mocks.getConfig.mockResolvedValue(DEFAULT_CONFIG)
})
afterEach(() => {
  coordinators.splice(0).forEach((coordinator) => coordinator.stop())
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe("字幕失败恢复", () => {
  it("临时失败的字幕在10秒后重新请求，无需手动重开字幕", async () => {
    mocks.translate
      .mockRejectedValueOnce(new Error("临时网络错误"))
      .mockImplementation(async (batch) =>
        batch.map((cue: object) => ({ ...cue, translation: "你好" })),
      )
    const { coordinator, onTranslated } = setUp()
    coordinator.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.translate).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(10_000)

    expect(mocks.translate).toHaveBeenCalledTimes(2)
    expect(onTranslated).toHaveBeenCalledWith([expect.objectContaining({ translation: "你好" })])
  })
  it("预取窗口内的字幕可分批提交，跳转不等待旧批次返回", async () => {
    mocks.translate.mockImplementation(() => new Promise(() => {}))
    const fragments = [
      ...Array.from({ length: 15 }, (_, i) => ({
        text: `line ${i}`,
        start: i * 2000,
        end: i * 2000 + 1000,
      })),
      { text: "new position", start: 60_000, end: 62_000 },
    ]
    const { coordinator, video } = setUp(fragments)
    coordinator.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.translate).toHaveBeenCalledTimes(3)

    video.currentTime = 60
    video.dispatchEvent(new Event("seeked"))
    await vi.advanceTimersByTimeAsync(0)

    expect(mocks.translate).toHaveBeenCalledTimes(4)
    expect(mocks.translate.mock.calls[3]?.[0]).toEqual([fragments[15]])
  })

  it("部分行失败只重试失败行，不重新翻译成功行", async () => {
    const fragments = [
      { text: "hello", start: 0, end: 1000 },
      { text: "world", start: 1000, end: 2000 },
    ]
    mocks.translate
      .mockImplementationOnce(async (batch, _context, _config, onFailed) => {
        onFailed?.([batch[1]], new Error("临时失败"))
        return batch.map((cue: object, index: number) => ({
          ...cue,
          translation: index === 0 ? "你好" : "",
        }))
      })
      .mockImplementation(async (batch) =>
        batch.map((cue: object) => ({ ...cue, translation: "世界" })),
      )
    const { coordinator } = setUp(fragments)
    coordinator.start()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(mocks.translate).toHaveBeenCalledTimes(2)
    expect(mocks.translate.mock.calls[1]?.[0]).toEqual([fragments[1]])
  })

  it("鉴权失败停止自动请求，继续播放后可以重新尝试", async () => {
    const error = Object.assign(new Error("Key无效"), { statusCode: 401 })
    mocks.translate
      .mockRejectedValueOnce(error)
      .mockImplementation(async (batch) =>
        batch.map((cue: object) => ({ ...cue, translation: "恢复" })),
      )
    const { coordinator, video, onTranslated } = setUp()
    Object.defineProperty(video, "paused", { configurable: true, value: false })
    coordinator.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(mocks.translate).toHaveBeenCalledTimes(1)

    video.dispatchEvent(new Event("play"))
    await vi.advanceTimersByTimeAsync(500)

    expect(mocks.translate).toHaveBeenCalledTimes(2)
    expect(onTranslated).toHaveBeenCalledWith([expect.objectContaining({ translation: "恢复" })])
  })

  it("失败处理中重新断句后，不把旧字幕错误留给新字幕", async () => {
    let releaseConfig!: (value: typeof DEFAULT_CONFIG) => void
    mocks.getConfig.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseConfig = resolve
        }),
    )
    mocks.translate
      .mockRejectedValueOnce(new Error("旧字幕失败"))
      .mockImplementation(() => new Promise(() => {}))
    const fragments = [{ text: "old", start: 0, end: 2000 }]
    const { coordinator, onStateChange, onTranslated } = setUp(fragments)
    coordinator.start()
    await vi.advanceTimersByTimeAsync(0)
    fragments.splice(0, 1, { text: "new", start: 0, end: 1000 })
    coordinator.noteFragmentListChanged()
    releaseConfig(DEFAULT_CONFIG)
    await vi.advanceTimersByTimeAsync(0)
    expect(onStateChange).not.toHaveBeenCalledWith("error", expect.anything())
    expect(onTranslated.mock.calls.flatMap((call) => call[0])).not.toContainEqual(
      expect.objectContaining({ text: "old" }),
    )
  })

  it("更换字幕服务商后，暂停的视频也能立即重试被搁置的字幕", async () => {
    await storage.setItem(`local:${CONFIG_STORAGE_KEY}`, DEFAULT_CONFIG)
    mocks.translate
      .mockRejectedValueOnce(Object.assign(new Error("Key无效"), { statusCode: 401 }))
      .mockImplementation(async (batch) =>
        batch.map((cue: object) => ({ ...cue, translation: "恢复" })),
      )
    const { coordinator, onTranslated } = setUp()
    coordinator.start()
    await vi.advanceTimersByTimeAsync(0)
    await storage.setItem(`local:${CONFIG_STORAGE_KEY}`, {
      ...DEFAULT_CONFIG,
      videoSubtitles: { ...DEFAULT_CONFIG.videoSubtitles, providerId: "read-frog-free-ai" },
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.translate).toHaveBeenCalledTimes(2)
    expect(onTranslated).toHaveBeenCalledWith([expect.objectContaining({ translation: "恢复" })])
  })

  it("旧失败处理的配置读取晚到时，不覆盖重试成功的新译文", async () => {
    let releaseConfig!: (value: typeof DEFAULT_CONFIG) => void
    mocks.getConfig.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseConfig = resolve
        }),
    )
    mocks.translate
      .mockRejectedValueOnce(new Error("临时错误"))
      .mockImplementation(async (batch) =>
        batch.map((cue: object) => ({ ...cue, translation: "新译文" })),
      )
    const { coordinator, onTranslated } = setUp()
    coordinator.start()
    await vi.advanceTimersByTimeAsync(0)
    coordinator.retryFailed()
    await vi.advanceTimersByTimeAsync(0)
    releaseConfig(DEFAULT_CONFIG)
    await vi.advanceTimersByTimeAsync(0)
    expect(onTranslated.mock.calls.at(-1)?.[0]).toEqual([
      expect.objectContaining({ translation: "新译文" }),
    ])
  })
  it("连续拖动进度条只请求最终落点，避免中间位置浪费请求", async () => {
    mocks.translate.mockImplementation(() => new Promise(() => {}))
    const fragments = [
      ...Array.from({ length: 5 }, (_, i) => ({
        text: `line ${i}`,
        start: i * 2000,
        end: i * 2000 + 1000,
      })),
      { text: "middle", start: 60_000, end: 62_000 },
      { text: "final", start: 90_000, end: 92_000 },
    ]
    const { coordinator, video } = setUp(fragments)
    coordinator.start()
    await vi.advanceTimersByTimeAsync(0)
    video.currentTime = 60
    video.dispatchEvent(new Event("seeking"))
    video.currentTime = 90
    video.dispatchEvent(new Event("seeking"))
    await vi.advanceTimersByTimeAsync(199)
    expect(mocks.translate).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(mocks.translate).toHaveBeenCalledTimes(2)
    expect(mocks.translate.mock.calls[1]?.[0]).toEqual([fragments[6]])
  })

  it("旧服务商晚到的失败不搁置已经切换后的新服务商", async () => {
    await storage.setItem(`local:${CONFIG_STORAGE_KEY}`, DEFAULT_CONFIG)
    let rejectOld!: (error: Error) => void
    mocks.translate
      .mockRejectedValueOnce(Object.assign(new Error("旧Key错误"), { statusCode: 401 }))
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectOld = reject
          }),
      )
      .mockImplementation(async (batch) =>
        batch.map((cue: object) => ({ ...cue, translation: "新服务商译文" })),
      )
    const fragments = Array.from({ length: 6 }, (_, i) => ({
      text: `line ${i}`,
      start: i * 1000,
      end: i * 1000 + 900,
    }))
    const { coordinator, onStateChange } = setUp(fragments)
    coordinator.start()
    await vi.advanceTimersByTimeAsync(0)
    await storage.setItem(`local:${CONFIG_STORAGE_KEY}`, {
      ...DEFAULT_CONFIG,
      videoSubtitles: { ...DEFAULT_CONFIG.videoSubtitles, providerId: "read-frog-free-ai" },
    })
    await vi.advanceTimersByTimeAsync(0)
    onStateChange.mockClear()
    rejectOld(Object.assign(new Error("旧请求晚到的401"), { statusCode: 401 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(onStateChange).not.toHaveBeenCalledWith("error", expect.anything())
  })

  it("十秒重试已经发出后，播放恢复不再重复提交同一字幕", async () => {
    mocks.translate.mockRejectedValue(new Error("临时错误"))
    const { coordinator, video } = setUp()
    Object.defineProperty(video, "paused", { configurable: true, value: false })
    coordinator.start()
    await vi.advanceTimersByTimeAsync(9800)
    video.dispatchEvent(new Event("play"))
    await vi.advanceTimersByTimeAsync(200)
    expect(mocks.translate).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(300)
    expect(mocks.translate).toHaveBeenCalledTimes(2)
  })
})
