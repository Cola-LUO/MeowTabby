import type { AnalyticsEventPayload } from "../analytics"
import type { FeatureUsageCache } from "../analytics-feature-cache"
import type { FeatureUsedEventProperties } from "@/types/analytics"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  createBackgroundAnalytics,
  filterAnalyticsPayload,
  resolveDistinctIdOverride,
} from "../analytics"

type MessageHandler<TData, TResult = void> = (message: {
  data: TData
}) => TResult | Promise<TResult>

const DEFAULT_FEATURE_PROVIDER = {
  provider: "openai",
  backend_kind: "llm",
} as const

describe("background analytics", () => {
  let trackFeatureUsedEventHandler: MessageHandler<FeatureUsedEventProperties> | undefined
  let storageGetItemMock = vi.fn<(key: string) => Promise<unknown>>()
  let storageSetItemMock = vi.fn<(key: string, value: unknown) => Promise<void>>()
  let getTargetLanguageMock = vi.fn<() => Promise<"cmn" | undefined>>()
  let fetchMock = vi.fn<typeof fetch>()
  let loggerWarnMock = vi.fn<(...args: unknown[]) => void>()

  function requireMessageHandler<TData>(
    handler: MessageHandler<TData> | undefined,
    name: string,
  ): MessageHandler<TData> {
    if (!handler) throw new Error(`Message handler not registered: ${name}`)
    return handler
  }

  function createAnalytics(overrides?: {
    apiBaseUrl?: string
    defaultAnalyticsEnabled?: boolean
    distinctIdOverride?: string
    featureUsageCache?: FeatureUsageCache
    getCurrentDate?: () => Date
  }) {
    const apiBaseUrl =
      overrides && "apiBaseUrl" in overrides ? overrides.apiBaseUrl : "https://billing.test"

    return createBackgroundAnalytics({
      apiBaseUrl,
      createDistinctId: () => "generated-install-id",
      defaultAnalyticsEnabled: overrides?.defaultAnalyticsEnabled ?? true,
      distinctIdOverride: overrides?.distinctIdOverride,
      extensionVersion: "1.0.0",
      featureUsageCache: overrides?.featureUsageCache,
      fetchFn: fetchMock,
      getCurrentDate: overrides?.getCurrentDate ?? (() => new Date("2026-07-14T12:00:00.000Z")),
      getStorageItem: storageGetItemMock,
      getTargetLanguage: getTargetLanguageMock,
      messageRegistrar: {
        registerTrackFeatureUsedEvent(handler) {
          trackFeatureUsedEventHandler = handler
        },
      },
      setStorageItem: storageSetItemMock,
      warn: (...args) => loggerWarnMock(...args),
    })
  }

  function getUploadedPayloads() {
    return fetchMock.mock.calls.map(([, init]) => {
      if (typeof init?.body !== "string") {
        throw new Error("Expected a JSON body")
      }
      return JSON.parse(init.body) as Record<string, unknown>
    })
  }

  function mockEnabledAnalyticsStorage() {
    storageGetItemMock.mockImplementation(async (key: string) => {
      if (key === "local:analyticsEnabled") {
        return true
      }
      if (key === "local:analyticsInstallId") {
        return "install-123"
      }
      return undefined
    })
  }

  function createMemoryFeatureUsageCache() {
    const lastReportedDays = new Map<string, string>()
    const cache: FeatureUsageCache = {
      getLastReportedDay: vi.fn<FeatureUsageCache["getLastReportedDay"]>(async (feature) =>
        lastReportedDays.get(feature),
      ),
      setLastReportedDay: vi.fn<FeatureUsageCache["setLastReportedDay"]>(async (feature, day) => {
        lastReportedDays.set(feature, day)
      }),
    }

    return { cache, lastReportedDays }
  }

  beforeEach(() => {
    trackFeatureUsedEventHandler = undefined
    storageGetItemMock = vi.fn<(key: string) => Promise<unknown>>()
    storageSetItemMock = vi
      .fn<(key: string, value: unknown) => Promise<void>>()
      .mockResolvedValue(undefined)
    getTargetLanguageMock = vi.fn<() => Promise<"cmn" | undefined>>().mockResolvedValue("cmn")
    fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }))
    loggerWarnMock = vi.fn<(...args: unknown[]) => void>()
  })

  it("registers a handler that uploads feature events to billing backend", async () => {
    storageGetItemMock.mockResolvedValueOnce(true).mockResolvedValueOnce("install-123")

    const { setupAnalyticsMessageHandlers } = createAnalytics()
    setupAnalyticsMessageHandlers()

    const handler = requireMessageHandler(trackFeatureUsedEventHandler, "trackFeatureUsedEvent")
    await handler({
      data: {
        feature: "page_translation",
        surface: "popup",
        outcome: "success",
        latency_ms: 1_500,
        ...DEFAULT_FEATURE_PROVIDER,
      },
    })

    expect(fetchMock).toHaveBeenCalledWith(
      "https://billing.test/v1/feature-events",
      expect.objectContaining({
        method: "POST",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json" },
      }),
    )
    expect(getUploadedPayloads()).toEqual([
      {
        event: "feature_used",
        install_id: "install-123",
        extension_version: "1.0.0",
        feature: "page_translation",
        surface: "popup",
        outcome: "success",
        latency_ms: 1_500,
        ...DEFAULT_FEATURE_PROVIDER,
        target_language: "cmn",
      },
    ])
    expect(storageSetItemMock).not.toHaveBeenCalled()
  })

  it("downgrades legacy feature messages without provider fields to unknown/unknown", async () => {
    storageGetItemMock.mockResolvedValueOnce(true).mockResolvedValueOnce("install-123")

    const { setupAnalyticsMessageHandlers } = createAnalytics()
    setupAnalyticsMessageHandlers()

    const handler = requireMessageHandler(trackFeatureUsedEventHandler, "trackFeatureUsedEvent")
    const legacyProperties = {
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 250,
    } as unknown as FeatureUsedEventProperties

    await handler({ data: legacyProperties })

    expect(getUploadedPayloads()).toEqual([
      {
        event: "feature_used",
        install_id: "install-123",
        extension_version: "1.0.0",
        ...legacyProperties,
        provider: "unknown",
        backend_kind: "unknown",
        target_language: "cmn",
      },
    ])
  })

  it("adds the configured target language to non-translation feature events", async () => {
    storageGetItemMock.mockResolvedValueOnce(true).mockResolvedValueOnce("install-123")

    const { captureFeatureUsedEventInBackground } = createAnalytics()
    await captureFeatureUsedEventInBackground({
      feature: "text_to_speech",
      surface: "tts_settings",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    })

    expect(getUploadedPayloads()).toEqual([
      {
        event: "feature_used",
        install_id: "install-123",
        extension_version: "1.0.0",
        feature: "text_to_speech",
        surface: "tts_settings",
        outcome: "success",
        latency_ms: 100,
        ...DEFAULT_FEATURE_PROVIDER,
        target_language: "cmn",
      },
    ])
  })

  it("keeps reporting repeated feature events when no cache is configured", async () => {
    mockEnabledAnalyticsStorage()
    const { captureFeatureUsedEventInBackground } = createAnalytics()
    const properties: FeatureUsedEventProperties = {
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    }

    await captureFeatureUsedEventInBackground(properties)
    await captureFeatureUsedEventInBackground(properties)

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("reports only the first event for a feature each Shanghai day", async () => {
    mockEnabledAnalyticsStorage()
    const { cache } = createMemoryFeatureUsageCache()
    const { captureFeatureUsedEventInBackground } = createAnalytics({
      featureUsageCache: cache,
    })

    await captureFeatureUsedEventInBackground({
      feature: "custom_ai_action",
      surface: "context_menu",
      outcome: "failure",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
      action_id: "dictionary",
      action_name: "Dictionary",
    })
    await captureFeatureUsedEventInBackground({
      feature: "custom_ai_action",
      surface: "selection_toolbar",
      outcome: "success",
      latency_ms: 200,
      ...DEFAULT_FEATURE_PROVIDER,
      action_id: "explain",
      action_name: "Explain",
    })

    expect(fetchMock).toHaveBeenCalledOnce()
    expect(getUploadedPayloads()).toEqual([
      {
        event: "feature_used",
        install_id: "install-123",
        extension_version: "1.0.0",
        feature: "custom_ai_action",
        surface: "context_menu",
        outcome: "failure",
        latency_ms: 100,
        ...DEFAULT_FEATURE_PROVIDER,
        action_id: "dictionary",
        action_name: "Dictionary",
        target_language: "cmn",
      },
    ])
    expect(cache.setLastReportedDay).toHaveBeenCalledOnce()
  })

  it("reports different features independently on the same day", async () => {
    mockEnabledAnalyticsStorage()
    const { cache } = createMemoryFeatureUsageCache()
    const { captureFeatureUsedEventInBackground } = createAnalytics({
      featureUsageCache: cache,
    })

    await captureFeatureUsedEventInBackground({
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    })
    await captureFeatureUsedEventInBackground({
      feature: "text_to_speech",
      surface: "tts_settings",
      outcome: "success",
      latency_ms: 200,
      ...DEFAULT_FEATURE_PROVIDER,
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(cache.setLastReportedDay).toHaveBeenCalledTimes(2)
  })

  it("records every note-suggestion funnel step on the same day, bypassing the daily cache", async () => {
    mockEnabledAnalyticsStorage()
    const { cache } = createMemoryFeatureUsageCache()
    const { captureFeatureUsedEventInBackground } = createAnalytics({
      featureUsageCache: cache,
    })

    await captureFeatureUsedEventInBackground({
      feature: "note_suggestion",
      surface: "selection_toolbar",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
      action_id: "suggestion_shown",
    })
    await captureFeatureUsedEventInBackground({
      feature: "note_suggestion",
      surface: "selection_toolbar",
      outcome: "success",
      latency_ms: 200,
      ...DEFAULT_FEATURE_PROVIDER,
      action_id: "suggestion_accepted",
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(cache.getLastReportedDay).not.toHaveBeenCalled()
    expect(cache.setLastReportedDay).not.toHaveBeenCalled()
  })

  it("reports a feature again after the Shanghai calendar day changes", async () => {
    mockEnabledAnalyticsStorage()
    const { cache } = createMemoryFeatureUsageCache()
    let currentDate = new Date("2026-07-13T15:59:59.999Z")
    const { captureFeatureUsedEventInBackground } = createAnalytics({
      featureUsageCache: cache,
      getCurrentDate: () => currentDate,
    })
    const properties: FeatureUsedEventProperties = {
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    }

    await captureFeatureUsedEventInBackground(properties)
    await captureFeatureUsedEventInBackground(properties)
    currentDate = new Date("2026-07-13T16:00:00.000Z")
    await captureFeatureUsedEventInBackground(properties)

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(cache.setLastReportedDay).toHaveBeenNthCalledWith(1, "page_translation", "2026-07-13")
    expect(cache.setLastReportedDay).toHaveBeenNthCalledWith(2, "page_translation", "2026-07-14")
  })

  it("serializes concurrent events for the same feature", async () => {
    mockEnabledAnalyticsStorage()
    const { cache } = createMemoryFeatureUsageCache()
    const { captureFeatureUsedEventInBackground } = createAnalytics({
      featureUsageCache: cache,
    })
    const properties: FeatureUsedEventProperties = {
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    }

    await Promise.all([
      captureFeatureUsedEventInBackground(properties),
      captureFeatureUsedEventInBackground(properties),
    ])

    expect(fetchMock).toHaveBeenCalledOnce()
    expect(cache.getLastReportedDay).toHaveBeenCalledTimes(2)
    expect(cache.setLastReportedDay).toHaveBeenCalledOnce()
  })

  it("uses persisted cache state after background analytics is recreated", async () => {
    mockEnabledAnalyticsStorage()
    const { cache } = createMemoryFeatureUsageCache()
    const properties: FeatureUsedEventProperties = {
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    }

    await createAnalytics({ featureUsageCache: cache }).captureFeatureUsedEventInBackground(
      properties,
    )
    await createAnalytics({ featureUsageCache: cache }).captureFeatureUsedEventInBackground(
      properties,
    )

    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it("continues reporting when the feature cache cannot be read", async () => {
    mockEnabledAnalyticsStorage()
    const featureUsageCache: FeatureUsageCache = {
      getLastReportedDay: vi
        .fn<FeatureUsageCache["getLastReportedDay"]>()
        .mockRejectedValue(new Error("read failed")),
      setLastReportedDay: vi
        .fn<FeatureUsageCache["setLastReportedDay"]>()
        .mockResolvedValue(undefined),
    }
    const { captureFeatureUsedEventInBackground } = createAnalytics({ featureUsageCache })

    await captureFeatureUsedEventInBackground({
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    })

    expect(fetchMock).toHaveBeenCalledOnce()
    expect(featureUsageCache.setLastReportedDay).toHaveBeenCalledOnce()
    expect(loggerWarnMock).toHaveBeenCalledWith(
      "[Analytics] Failed to read the daily feature usage cache",
      expect.any(Error),
    )
  })

  it("keeps a captured event when the feature cache cannot be written", async () => {
    mockEnabledAnalyticsStorage()
    const featureUsageCache: FeatureUsageCache = {
      getLastReportedDay: vi
        .fn<FeatureUsageCache["getLastReportedDay"]>()
        .mockResolvedValue(undefined),
      setLastReportedDay: vi
        .fn<FeatureUsageCache["setLastReportedDay"]>()
        .mockRejectedValue(new Error("write failed")),
    }
    const { captureFeatureUsedEventInBackground } = createAnalytics({ featureUsageCache })

    await captureFeatureUsedEventInBackground({
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    })

    expect(fetchMock).toHaveBeenCalledOnce()
    expect(loggerWarnMock).toHaveBeenCalledWith(
      "[Analytics] Failed to write the daily feature usage cache",
      expect.any(Error),
    )
  })

  it("does not cache a feature when upload fails", async () => {
    mockEnabledAnalyticsStorage()
    const { cache } = createMemoryFeatureUsageCache()
    fetchMock
      .mockRejectedValueOnce(new Error("network failed"))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    const { captureFeatureUsedEventInBackground } = createAnalytics({
      featureUsageCache: cache,
    })
    const properties: FeatureUsedEventProperties = {
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    }

    await captureFeatureUsedEventInBackground(properties)
    await captureFeatureUsedEventInBackground(properties)
    await captureFeatureUsedEventInBackground(properties)

    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(cache.setLastReportedDay).toHaveBeenCalledOnce()
  })

  it("does not upload when analytics is disabled", async () => {
    storageGetItemMock.mockResolvedValueOnce(false)

    const { captureFeatureUsedEventInBackground } = createAnalytics()
    await captureFeatureUsedEventInBackground({
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 1_500,
      ...DEFAULT_FEATURE_PROVIDER,
    })

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("does not write feature cache state when analytics is disabled", async () => {
    storageGetItemMock.mockResolvedValueOnce(false)
    const { cache } = createMemoryFeatureUsageCache()
    const { captureFeatureUsedEventInBackground } = createAnalytics({
      featureUsageCache: cache,
    })

    await captureFeatureUsedEventInBackground({
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    })

    expect(cache.getLastReportedDay).not.toHaveBeenCalled()
    expect(cache.setLastReportedDay).not.toHaveBeenCalled()
  })

  it("uses the runtime default when the preference has not been stored yet", async () => {
    storageGetItemMock.mockResolvedValueOnce(undefined)

    const { captureFeatureUsedEventInBackground } = createAnalytics({
      defaultAnalyticsEnabled: false,
    })
    await captureFeatureUsedEventInBackground({
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    })

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("creates and persists a new anonymous distinct ID when one does not exist", async () => {
    storageGetItemMock.mockResolvedValueOnce(true).mockResolvedValueOnce(null)

    const { captureFeatureUsedEventInBackground } = createAnalytics()
    await captureFeatureUsedEventInBackground({
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    })

    expect(storageSetItemMock).toHaveBeenCalledWith(
      "local:analyticsInstallId",
      "generated-install-id",
    )
  })

  it("uses the dev default test UUID when no explicit override is configured", () => {
    expect(resolveDistinctIdOverride("   ", true)).toBe("00000000-0000-0000-0000-000000000001")
  })

  it("prefers an explicit test UUID over the dev default", () => {
    expect(resolveDistinctIdOverride("11111111-1111-1111-1111-111111111111", true)).toBe(
      "11111111-1111-1111-1111-111111111111",
    )
  })

  it("falls back to undefined outside dev mode when no override is configured", () => {
    expect(resolveDistinctIdOverride("   ", false)).toBeUndefined()
  })

  it("uses the test UUID override without touching install ID storage", async () => {
    storageGetItemMock.mockResolvedValueOnce(true)

    const { captureFeatureUsedEventInBackground } = createAnalytics({
      distinctIdOverride: "00000000-0000-0000-0000-000000000001",
    })
    await captureFeatureUsedEventInBackground({
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    })

    expect(getUploadedPayloads()[0]).toMatchObject({
      install_id: "00000000-0000-0000-0000-000000000001",
    })
    expect(storageSetItemMock).not.toHaveBeenCalled()
  })

  it("treats blank distinct ID overrides as unset", async () => {
    storageGetItemMock.mockResolvedValueOnce(true).mockResolvedValueOnce("install-123")

    const { captureFeatureUsedEventInBackground } = createAnalytics({
      distinctIdOverride: "   ",
    })
    await captureFeatureUsedEventInBackground({
      feature: "page_translation",
      surface: "popup",
      outcome: "success",
      latency_ms: 100,
      ...DEFAULT_FEATURE_PROVIDER,
    })

    expect(getUploadedPayloads()[0]).toMatchObject({
      install_id: "install-123",
    })
    expect(storageSetItemMock).not.toHaveBeenCalled()
  })

  it("warns and no-ops when WXT_BILLING_API_URL is missing", async () => {
    storageGetItemMock.mockResolvedValueOnce(true)
    const { cache } = createMemoryFeatureUsageCache()

    const { captureFeatureUsedEventInBackground } = createAnalytics({
      apiBaseUrl: undefined,
      featureUsageCache: cache,
    })
    await captureFeatureUsedEventInBackground({
      feature: "page_translation",
      surface: "popup",
      outcome: "failure",
      latency_ms: 42,
      ...DEFAULT_FEATURE_PROVIDER,
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(cache.setLastReportedDay).not.toHaveBeenCalled()
    expect(loggerWarnMock).toHaveBeenCalledOnce()
  })

  it("keeps new safe business properties and coarse runtime information by default", () => {
    const filtered = filterAnalyticsPayload({
      event: "feature_used",
      properties: {
        token: "phc_test",
        distinct_id: "install-123",
        feature: "custom_ai_action",
        surface: "context_menu",
        outcome: "success",
        latency_ms: 250,
        ...DEFAULT_FEATURE_PROVIDER,
        new_safe_business_field: "automatically-kept",
        action_id: "dictionary",
        action_name: "Dictionary",
        target_language: "cmn",
        extension_version: "1.0.0",
      },
    }).properties

    expect(filtered).toEqual({
      token: "phc_test",
      distinct_id: "install-123",
      feature: "custom_ai_action",
      surface: "context_menu",
      outcome: "success",
      latency_ms: 250,
      ...DEFAULT_FEATURE_PROVIDER,
      new_safe_business_field: "automatically-kept",
      action_id: "dictionary",
      action_name: "Dictionary",
      target_language: "cmn",
      extension_version: "1.0.0",
    })
  })

  it("recursively removes sensitive, identifying, page, and SDK-internal properties", () => {
    const capturePayload = {
      event: "feature_used",
      properties: {
        token: "phc_root_token_must_survive",
        distinct_id: "install-123",
        provider: "openai",
        backend_kind: "llm",
        $current_url: "https://private.example/path",
        page_url: "https://private.example/another-path",
        href: "https://private.example/link",
        $host: "private.example",
        $pathname: "/path",
        $referrer: "https://referrer.example",
        title: "Private page title",
        $raw_user_agent: "full user agent",
        $device: "Exact hardware model",
        $screen_width: 3_456,
        $viewport_height: 1_234,
        $device_id: "device-id",
        $session_id: "session-id",
        $window_id: "window-id",
        $pageview_id: "pageview-id",
        $initial_current_url: "https://private.example/initial",
        $prev_pageview_pathname: "/previous-private-path",
        $sdk_debug_retry_queue: ["debug"],
        $config_defaults: "2025-11-30",
        $lib_custom_api_host: "https://analytics.example",
        $active_feature_flags: ["flag-a"],
        $enabled_feature_flags: ["flag-a"],
        $feature_flag_payload: { private: true },
        model: "private-model",
        model_name: "another-private-model",
        prompt: "private prompt",
        system_prompt: "private system prompt",
        provider_options: { private: true },
        nested: {
          safe_nested_business_field: true,
          api_key: "secret-key",
          access_token: "secret-token",
          headers: { authorization: "Bearer secret" },
          rows: [
            {
              variant: "control",
              selection: "private selected text",
            },
          ],
        },
      },
    } as unknown as AnalyticsEventPayload

    const filtered = filterAnalyticsPayload(capturePayload)

    expect(filtered.properties).toEqual({
      token: "phc_root_token_must_survive",
      distinct_id: "install-123",
      provider: "openai",
      backend_kind: "llm",
      nested: {
        safe_nested_business_field: true,
        rows: [{ variant: "control" }],
      },
    })
  })
})
