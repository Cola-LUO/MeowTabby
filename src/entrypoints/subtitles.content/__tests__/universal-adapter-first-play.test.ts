// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { UniversalVideoAdapter } from "../universal-adapter"

vi.mock("@/utils/config/storage", () => ({
  getLocalConfig: async () => ({
    ...DEFAULT_CONFIG,
    videoSubtitles: {
      ...DEFAULT_CONFIG.videoSubtitles,
      autoStart: { ...DEFAULT_CONFIG.videoSubtitles.autoStart, youtube: true },
    },
  }),
}))
vi.mock("../renderer/render-translate-button", () => ({
  renderSubtitlesTranslateButton: () => document.createElement("div"),
}))
const adapters: UniversalVideoAdapter[] = []
beforeEach(() => {
  document.body.innerHTML = '<div class="player"><video></video><div class="controls"></div></div>'
})
afterEach(() => {
  adapters.splice(0).forEach((adapter) => adapter.destroy())
  vi.restoreAllMocks()
})

describe("嵌入视频首次自动开启", () => {
  it("用户在首次播放前关闭字幕后，不被自动开启覆盖", async () => {
    const adapter = new UniversalVideoAdapter({
      config: {
        platform: "youtube",
        embedded: true,
        selectors: {
          video: "video",
          playerContainer: ".player",
          controlsBar: ".controls",
          nativeSubtitles: ".native-subtitles",
        },
        events: {},
      },
      fetchers: {
        native: () => ({
          fetch: vi.fn<(...args: any[]) => any>(),
          cleanup: vi.fn<(...args: any[]) => any>(),
          hasAvailableSubtitles: async () => true,
          shouldUseSameTrack: async () => false,
          getSourceLanguage: () => "en",
        }),
      },
    })
    adapters.push(adapter)
    const start = vi.spyOn(adapter as any, "startTranslation").mockResolvedValue(true)
    await adapter.initialize()
    adapter.toggleSubtitlesManually(false)
    document.querySelector("video")!.dispatchEvent(new Event("playing"))
    await Promise.resolve()
    await Promise.resolve()
    expect(start).not.toHaveBeenCalled()
  })
  it("销毁后控件才出现时，不再创建旧播放器按钮", async () => {
    document.querySelector(".controls")!.remove()
    const adapter = new UniversalVideoAdapter({
      config: {
        platform: "youtube",
        embedded: true,
        selectors: {
          video: "video",
          playerContainer: ".player",
          controlsBar: ".controls",
          nativeSubtitles: ".native-subtitles",
        },
        events: {},
      },
      fetchers: {
        native: () => ({
          fetch: vi.fn<(...args: any[]) => any>(),
          cleanup: vi.fn<(...args: any[]) => any>(),
          hasAvailableSubtitles: async () => true,
          shouldUseSameTrack: async () => false,
          getSourceLanguage: () => "en",
        }),
      },
    })
    adapters.push(adapter)
    const renderer = await import("../renderer/render-translate-button")
    const render = vi.spyOn(renderer, "renderSubtitlesTranslateButton")
    await adapter.initialize()
    adapter.destroy()
    const controls = document.createElement("div")
    controls.className = "controls"
    document.querySelector(".player")!.appendChild(controls)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(render).not.toHaveBeenCalled()
  })
})
