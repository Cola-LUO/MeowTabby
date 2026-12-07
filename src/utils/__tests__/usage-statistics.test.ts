import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const getSelf = vi.hoisted(() =>
  vi.fn<() => Promise<{ installType: string; updateUrl?: string }>>(),
)
vi.mock("wxt/browser", () => ({ browser: { management: { getSelf } } }))
vi.mock("@/utils/message", () => ({ sendMessage: vi.fn<() => void>() }))

const chromeStore = "https://clients2.google.com/service/update2/crx"
const edgeStore = "https://edge.microsoft.com/extensionwebstorebase/v1/crx"

describe("store usage statistics eligibility", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubEnv("BROWSER", "chrome")
    vi.stubEnv("PROD", true)
    vi.stubEnv("WXT_STORE_RELEASE", "true")
    getSelf.mockReset()
  })

  afterEach(() => vi.unstubAllEnvs())

  it.each([
    { browser: "chrome", updateUrl: chromeStore },
    { browser: "edge", updateUrl: edgeStore },
  ])("includes a $browser store release with a normal install", async ({ browser, updateUrl }) => {
    vi.stubEnv("BROWSER", browser)
    getSelf.mockResolvedValue({ installType: "normal", updateUrl })
    const { isStoreUsageStatisticsAvailable } = await import("@/utils/usage-statistics")
    expect(await isStoreUsageStatisticsAvailable()).toBe(true)
  })

  it.each([
    { installType: "development", updateUrl: chromeStore },
    { installType: "sideload", updateUrl: chromeStore },
    { installType: "admin", updateUrl: chromeStore },
    { installType: "normal", updateUrl: "https://example.test/update.xml" },
    { installType: "normal" },
  ])("excludes $installType installs without both store checks", async (info) => {
    getSelf.mockResolvedValue(info)
    const { isStoreUsageStatisticsAvailable } = await import("@/utils/usage-statistics")
    expect(await isStoreUsageStatisticsAvailable()).toBe(false)
  })

  it.each(["development", "ordinary production"])("excludes a %s build", async (kind) => {
    if (kind === "development") vi.stubEnv("PROD", false)
    else vi.stubEnv("WXT_STORE_RELEASE", undefined)
    const { isStoreUsageStatisticsAvailable } = await import("@/utils/usage-statistics")
    expect(await isStoreUsageStatisticsAvailable()).toBe(false)
    expect(getSelf).not.toHaveBeenCalled()
  })
})
