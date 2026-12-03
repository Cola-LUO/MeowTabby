// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import subtitles from "../index"

const mocks = vi.hoisted(() => ({
  config: vi.fn<(...args: any[]) => any>(),
  bootstrap: vi.fn<(...args: any[]) => any>(),
  sendMessage: vi.fn<(...args: any[]) => any>(),
}))
vi.mock("@/utils/config/storage", () => ({ getLocalConfig: mocks.config }))
vi.mock("@/utils/message", () => ({ sendMessage: mocks.sendMessage }))
vi.mock("../runtime", () => ({ bootstrapSubtitlesRuntime: mocks.bootstrap }))

beforeEach(() => {
  vi.clearAllMocks()
  delete window.__MEOWTABBY_SUBTITLES_INJECTED__
})
afterEach(() => vi.unstubAllGlobals())

describe("字幕遵守站点禁用", () => {
  it("当前页面在黑名单时不启动字幕", async () => {
    mocks.config.mockResolvedValue({
      ...DEFAULT_CONFIG,
      siteControl: {
        mode: "blacklist",
        blacklistPatterns: ["neutral-test.example"],
        whitelistPatterns: [],
      },
    })
    await subtitles.main({ onInvalidated: vi.fn<(...args: any[]) => any>() } as never)
    expect(mocks.bootstrap).not.toHaveBeenCalled()
    expect(window.__MEOWTABBY_SUBTITLES_INJECTED__).toBe(false)
  })
  it("父页面被禁用时，内嵌YouTube字幕也不启动", async () => {
    vi.stubGlobal("window", { location: { href: "https://www.youtube.com/embed/video" }, top: {} })
    mocks.sendMessage.mockResolvedValue("https://blocked.example/article")
    mocks.config.mockResolvedValue({
      ...DEFAULT_CONFIG,
      siteControl: {
        mode: "blacklist",
        blacklistPatterns: ["blocked.example"],
        whitelistPatterns: [],
      },
    })
    await subtitles.main({ onInvalidated: vi.fn<(...args: any[]) => any>() } as never)
    expect(mocks.bootstrap).not.toHaveBeenCalled()
  })

  it("白名单父页面允许其内嵌视频，不要求重复把YouTube加入白名单", async () => {
    vi.stubGlobal("window", { location: { href: "https://www.youtube.com/embed/video" }, top: {} })
    mocks.sendMessage.mockResolvedValue("https://allowed.example/article")
    mocks.config.mockResolvedValue({
      ...DEFAULT_CONFIG,
      siteControl: {
        mode: "whitelist",
        blacklistPatterns: [],
        whitelistPatterns: ["allowed.example"],
      },
    })
    await subtitles.main({ onInvalidated: vi.fn<(...args: any[]) => any>() } as never)
    expect(mocks.bootstrap).toHaveBeenCalledOnce()
  })
})
