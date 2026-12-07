import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { markStatisticsInstallation, setupUsageStatistics } from "../usage-statistics"

const mocks = vi.hoisted(() => ({
  storage: new Map<string, unknown>(),
  handlers: new Map<string, (message: never) => Promise<void>>(),
  fetch: vi.fn<typeof fetch>(),
  setUninstallURL: vi.fn<(url: string) => Promise<void>>(),
  available: vi.fn<() => Promise<boolean>>(),
}))

vi.mock("wxt/browser", () => ({
  browser: {
    runtime: {
      getURL: (path: string) => `chrome-extension://test${path}`,
      setUninstallURL: mocks.setUninstallURL,
    },
  },
}))

vi.mock("wxt/utils/storage", () => ({
  storage: {
    getItem: async (key: string) => mocks.storage.get(key) ?? null,
    setItem: async (key: string, value: unknown) => void mocks.storage.set(key, value),
    removeItem: async (key: string) => void mocks.storage.delete(key),
  },
}))

vi.mock("@/env", () => ({ env: { WXT_BILLING_API_URL: "https://billing.test" } }))
vi.mock("@/utils/message", () => ({
  onMessage: (name: string, run: (message: never) => Promise<void>) =>
    mocks.handlers.set(name, run),
}))
vi.mock("@/utils/usage-statistics", () => ({
  isStoreUsageStatisticsAvailable: mocks.available,
  USAGE_STATISTICS_CONSENT: "local:usageStatisticsConsent",
}))

async function send(
  name: string,
  data?: boolean,
  senderUrl = "chrome-extension://test/options.html",
) {
  const handler = mocks.handlers.get(name)
  if (!handler) throw new Error(`Missing handler: ${name}`)
  await handler({ data, sender: { url: senderUrl } } as never)
}

describe("extension usage statistics", () => {
  beforeEach(() => {
    mocks.storage.clear()
    mocks.handlers.clear()
    mocks.setUninstallURL.mockReset().mockResolvedValue(undefined)
    mocks.available.mockReset().mockResolvedValue(true)
    mocks.fetch.mockReset().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal("fetch", mocks.fetch)
    void setupUsageStatistics()
  })

  afterEach(() => vi.unstubAllGlobals())

  it("waits for explicit consent even if the legacy preference was enabled", async () => {
    mocks.storage.set("local:analyticsEnabled", true)
    await markStatisticsInstallation()
    await send("recordTranslationUse")
    await expect(send("setUsageStatisticsConsent", true, "https://example.test")).rejects.toThrow(
      "Usage statistics can only be changed in extension settings",
    )
    expect(mocks.fetch).not.toHaveBeenCalled()
    expect(mocks.setUninstallURL).not.toHaveBeenCalled()

    await send("setUsageStatisticsConsent", true)
    await send("recordTranslationUse")
    const bodies = mocks.fetch.mock.calls.map(([, request]) => {
      if (typeof request?.body !== "string") throw new Error("Expected a JSON report")
      return JSON.parse(request.body)
    })
    expect(bodies).toEqual([
      { release_channel: "store", event_type: "install", install_id: expect.any(String) },
      {
        release_channel: "store",
        event_type: "translation",
        install_id: bodies[0].install_id,
        event_id: expect.any(String),
      },
    ])
    expect(mocks.setUninstallURL).toHaveBeenCalledWith(
      `https://billing.test/v1/extension-events/uninstalled#store:${bodies[0].install_id}`,
    )

    await send("setUsageStatisticsConsent", false)
    await send("recordTranslationUse")
    expect(mocks.fetch).toHaveBeenCalledTimes(2)
    expect(mocks.setUninstallURL).toHaveBeenLastCalledWith("")
  })

  it("aborts a pending upload when the user switches statistics off", async () => {
    await send("setUsageStatisticsConsent", true)
    mocks.fetch.mockImplementationOnce(
      async (_url, options) =>
        await new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(options.signal?.reason), {
            once: true,
          })
        }),
    )
    const report = send("recordTranslationUse")
    await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1))
    await send("setUsageStatisticsConsent", false)
    await report
    expect(mocks.fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
  })

  it("blocks existing development consent and clears the old uninstall URL", async () => {
    mocks.available.mockResolvedValue(false)
    mocks.storage.set("local:usageStatisticsConsent", true)
    mocks.storage.set("local:usageStatisticsInstallId", "legacy-install")
    await markStatisticsInstallation()
    expect(await setupUsageStatistics()).toBe(false)

    await send("setUsageStatisticsConsent", true)
    await send("recordTranslationUse")
    await vi.waitFor(() => expect(mocks.storage.has("local:usageStatisticsInstallId")).toBe(false))
    expect(mocks.setUninstallURL).toHaveBeenCalledExactlyOnceWith("")
    expect(mocks.fetch).not.toHaveBeenCalled()
  })
})
