// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import * as configStorage from "@/utils/config/storage"
import { PLAYER_DATA_REQUEST_TYPE, PLAYER_DATA_RESPONSE_TYPE } from "@/utils/constants/subtitles"
import { YoutubeSubtitlesFetcher } from "../fetchers/youtube"

describe("youtube subtitles fetcher", () => {
  afterEach(() => {
    document.body.innerHTML = ""
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("ignores unrelated postMessage events while waiting", async () => {
    const fetcher = new YoutubeSubtitlesFetcher()

    Object.defineProperty(window, "location", {
      value: {
        href: "https://www.youtube.com/watch?v=test123",
        search: "?v=test123",
        origin: "https://www.youtube.com",
        pathname: "/watch",
        hostname: "www.youtube.com",
      },
      writable: true,
    })

    const promise = fetcher.fetch()

    let settled: "resolved" | "rejected" | null = null
    void promise.then(
      () => {
        settled = "resolved"
      },
      () => {
        settled = "rejected"
      },
    )

    window.dispatchEvent(
      new MessageEvent("message", {
        data: { foo: "bar" },
        origin: window.location.origin,
      }),
    )

    await Promise.resolve()
    expect(settled).toBeNull()

    fetcher.cleanup()
  })

  it("handles player data response correctly", async () => {
    const fetcher = new YoutubeSubtitlesFetcher()

    Object.defineProperty(window, "location", {
      value: {
        href: "https://www.youtube.com/watch?v=test123",
        search: "?v=test123",
        origin: "https://www.youtube.com",
        pathname: "/watch",
        hostname: "www.youtube.com",
      },
      writable: true,
    })

    const originalPostMessage = window.postMessage.bind(window)
    ;(window as any).postMessage = function (message: any, targetOrigin: string) {
      originalPostMessage(message, targetOrigin)
      if (message?.type === PLAYER_DATA_REQUEST_TYPE) {
        setTimeout(() => {
          window.dispatchEvent(
            new MessageEvent("message", {
              origin: window.location.origin,
              data: {
                type: PLAYER_DATA_RESPONSE_TYPE,
                requestId: message.requestId,
                success: true,
                data: {
                  videoId: "test123",
                  captionTracks: [],
                  audioCaptionTracks: [],
                  device: null,
                  cver: null,
                  playerState: 1,
                  selectedTrackLanguageCode: null,
                  selectedTrackVssId: null,
                  cachedTimedtextUrl: "https://www.youtube.com/api/timedtext?v=test123&lang=en",
                },
              },
            }),
          )
        }, 0)
      }
    }

    await expect(fetcher.fetch()).rejects.toThrow("subtitles.errors.noSubtitlesFound")

    fetcher.cleanup()
  })

  it("uses the initial player data snapshot for a fast fetch before fallback waits", async () => {
    const fetcher = new YoutubeSubtitlesFetcher()

    Object.defineProperty(window, "location", {
      value: {
        href: "https://www.youtube.com/watch?v=test123",
        search: "?v=test123",
        origin: "https://www.youtube.com",
        pathname: "/watch",
        hostname: "www.youtube.com",
      },
      writable: true,
    })

    const playerData = {
      videoId: "test123",
      captionTracks: [
        {
          baseUrl: "https://www.youtube.com/api/timedtext?v=test123&lang=en",
          languageCode: "en",
          vssId: ".en",
        },
      ],
      audioCaptionTracks: [],
      device: null,
      cver: null,
      playerState: 0,
      selectedTrackLanguageCode: "en",
      selectedTrackVssId: ".en",
      cachedTimedtextUrl: null,
    }

    const requestPlayerDataSpy = vi.spyOn(fetcher as any, "requestPlayerData").mockResolvedValue({
      success: true,
      data: playerData,
    })
    const fetchWithRetrySpy = vi.spyOn(fetcher as any, "fetchWithRetry").mockResolvedValue([])
    const processRawEventsSpy = vi.spyOn(fetcher as any, "processRawEvents").mockResolvedValue([])
    const waitForPlayerStateSpy = vi
      .spyOn(fetcher as any, "waitForPlayerState")
      .mockResolvedValue(undefined)
    const getPlayerDataWithPotSpy = vi
      .spyOn(fetcher as any, "getPlayerDataWithPot")
      .mockResolvedValue(playerData)

    await expect(fetcher.fetch()).resolves.toEqual([])

    expect(requestPlayerDataSpy).toHaveBeenCalledTimes(2)
    expect(fetchWithRetrySpy).toHaveBeenCalledTimes(1)
    expect(processRawEventsSpy).toHaveBeenCalledTimes(1)
    expect(waitForPlayerStateSpy).not.toHaveBeenCalled()
    expect(getPlayerDataWithPotSpy).not.toHaveBeenCalled()
  })

  it("returns cached subtitles before attempting a fast timedtext fetch", async () => {
    const fetcher = new YoutubeSubtitlesFetcher()

    Object.defineProperty(window, "location", {
      value: {
        href: "https://www.youtube.com/watch?v=test123",
        search: "?v=test123",
        origin: "https://www.youtube.com",
        pathname: "/watch",
        hostname: "www.youtube.com",
      },
      writable: true,
    })

    const playerData = {
      videoId: "test123",
      captionTracks: [
        {
          baseUrl: "https://www.youtube.com/api/timedtext?v=test123&lang=en",
          languageCode: "en",
          vssId: ".en",
        },
      ],
      audioCaptionTracks: [],
      device: null,
      cver: null,
      playerState: 1,
      selectedTrackLanguageCode: "en",
      selectedTrackVssId: ".en",
      cachedTimedtextUrl: null,
    }
    const cachedSubtitles = [{ text: "cached", start: 0, end: 1 }]

    ;(fetcher as any).subtitles = cachedSubtitles
    ;(fetcher as any).cachedTrackHash = "test123:en::.en"

    const requestPlayerDataSpy = vi.spyOn(fetcher as any, "requestPlayerData").mockResolvedValue({
      success: true,
      data: playerData,
    })
    const tryFastFetchSpy = vi.spyOn(fetcher as any, "tryFastFetch")

    await expect(fetcher.fetch()).resolves.toEqual(cachedSubtitles)

    expect(requestPlayerDataSpy).toHaveBeenCalledTimes(1)
    expect(tryFastFetchSpy).not.toHaveBeenCalled()
  })

  it("falls back to the slower POT flow when the fast fetch fails", async () => {
    const fetcher = new YoutubeSubtitlesFetcher()

    Object.defineProperty(window, "location", {
      value: {
        href: "https://www.youtube.com/watch?v=test123",
        search: "?v=test123",
        origin: "https://www.youtube.com",
        pathname: "/watch",
        hostname: "www.youtube.com",
      },
      writable: true,
    })

    const playerData = {
      videoId: "test123",
      captionTracks: [
        {
          baseUrl: "https://www.youtube.com/api/timedtext?v=test123&lang=en",
          languageCode: "en",
          vssId: ".en",
        },
      ],
      audioCaptionTracks: [],
      device: null,
      cver: null,
      playerState: 0,
      selectedTrackLanguageCode: "en",
      selectedTrackVssId: ".en",
      cachedTimedtextUrl: null,
    }

    vi.spyOn(fetcher as any, "requestPlayerData").mockResolvedValue({
      success: true,
      data: playerData,
    })
    const fetchWithRetrySpy = vi
      .spyOn(fetcher as any, "fetchWithRetry")
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce([])
    const processRawEventsSpy = vi.spyOn(fetcher as any, "processRawEvents").mockResolvedValue([])
    const waitForPlayerStateSpy = vi
      .spyOn(fetcher as any, "waitForPlayerState")
      .mockResolvedValue(undefined)
    const getPlayerDataWithPotSpy = vi
      .spyOn(fetcher as any, "getPlayerDataWithPot")
      .mockResolvedValue(playerData)

    await expect(fetcher.fetch()).resolves.toEqual([])

    expect(fetchWithRetrySpy).toHaveBeenCalledTimes(2)
    expect(processRawEventsSpy).toHaveBeenCalledTimes(1)
    expect(waitForPlayerStateSpy).toHaveBeenCalledTimes(1)
    expect(getPlayerDataWithPotSpy).toHaveBeenCalledTimes(1)
  })

  it("re-selects the track from refreshed fallback player data", async () => {
    const fetcher = new YoutubeSubtitlesFetcher()

    Object.defineProperty(window, "location", {
      value: {
        href: "https://www.youtube.com/watch?v=test123",
        search: "?v=test123",
        origin: "https://www.youtube.com",
        pathname: "/watch",
        hostname: "www.youtube.com",
      },
      writable: true,
    })

    const initialPlayerData = {
      videoId: "test123",
      captionTracks: [
        {
          baseUrl: "https://www.youtube.com/api/timedtext?v=test123&lang=en",
          languageCode: "en",
          vssId: ".en",
        },
      ],
      audioCaptionTracks: [],
      device: null,
      cver: null,
      playerState: 0,
      selectedTrackLanguageCode: "en",
      selectedTrackVssId: ".en",
      cachedTimedtextUrl: null,
    }
    const refreshedPlayerData = {
      ...initialPlayerData,
      captionTracks: [
        {
          baseUrl: "https://www.youtube.com/api/timedtext?v=test123&lang=fr",
          languageCode: "fr",
          vssId: ".fr",
        },
      ],
      selectedTrackLanguageCode: "fr",
      selectedTrackVssId: ".fr",
    }

    vi.spyOn(fetcher as any, "requestPlayerData").mockResolvedValue({
      success: true,
      data: initialPlayerData,
    })
    const fetchWithRetrySpy = vi
      .spyOn(fetcher as any, "fetchWithRetry")
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce([])
    const processRawEventsSpy = vi.spyOn(fetcher as any, "processRawEvents").mockResolvedValue([])
    const waitForPlayerStateSpy = vi
      .spyOn(fetcher as any, "waitForPlayerState")
      .mockResolvedValue(undefined)
    const getPlayerDataWithPotSpy = vi
      .spyOn(fetcher as any, "getPlayerDataWithPot")
      .mockResolvedValue(refreshedPlayerData)

    await expect(fetcher.fetch()).resolves.toEqual([])

    expect(fetchWithRetrySpy).toHaveBeenCalledTimes(2)
    expect(fetchWithRetrySpy.mock.calls[1]?.[0]).toContain("lang=fr")
    expect(processRawEventsSpy).toHaveBeenCalledTimes(1)
    expect(waitForPlayerStateSpy).toHaveBeenCalledTimes(1)
    expect(getPlayerDataWithPotSpy).toHaveBeenCalledTimes(1)
  })

  it("prefers the selected vssId when multiple tracks share the same language", async () => {
    const fetcher = new YoutubeSubtitlesFetcher()

    Object.defineProperty(window, "location", {
      value: {
        href: "https://www.youtube.com/watch?v=test123",
        search: "?v=test123",
        origin: "https://www.youtube.com",
        pathname: "/watch",
        hostname: "www.youtube.com",
      },
      writable: true,
    })

    const playerData = {
      videoId: "test123",
      captionTracks: [
        {
          baseUrl: "https://www.youtube.com/api/timedtext?v=test123&lang=en&fmt=vtt",
          languageCode: "en",
          vssId: ".en",
        },
        {
          baseUrl: "https://www.youtube.com/api/timedtext?v=test123&lang=en&kind=asr",
          languageCode: "en",
          kind: "asr",
          vssId: "a.en",
        },
      ],
      audioCaptionTracks: [],
      device: null,
      cver: null,
      playerState: 1,
      selectedTrackLanguageCode: "en",
      selectedTrackVssId: "a.en",
      cachedTimedtextUrl: null,
    }

    vi.spyOn(fetcher as any, "requestPlayerData").mockResolvedValue({
      success: true,
      data: playerData,
    })
    const fetchWithRetrySpy = vi.spyOn(fetcher as any, "fetchWithRetry").mockResolvedValue([])
    const processRawEventsSpy = vi.spyOn(fetcher as any, "processRawEvents").mockResolvedValue([])

    await expect(fetcher.fetch()).resolves.toEqual([])

    expect(fetchWithRetrySpy).toHaveBeenCalledTimes(1)
    expect(fetchWithRetrySpy.mock.calls[0]?.[0]).toContain("kind=asr")
    expect(processRawEventsSpy).toHaveBeenCalledTimes(1)
  })

  it("returns raw parser fragments for non-AI standard subtitles", async () => {
    const fetcher = new YoutubeSubtitlesFetcher()
    ;(fetcher as any).sourceLanguage = "en"
    vi.spyOn(configStorage, "getLocalConfig").mockResolvedValue({
      videoSubtitles: {
        aiSegmentation: false,
      },
    } as any)

    const result = await (fetcher as any).processRawEvents([
      { tStartMs: 0, dDurationMs: 500, segs: [{ utf8: "I agree." }] },
      { tStartMs: 500, dDurationMs: 500, segs: [{ utf8: "It is true." }] },
      { tStartMs: 1000, dDurationMs: 500, segs: [{ utf8: "We can do this." }] },
      { tStartMs: 1500, dDurationMs: 500, segs: [{ utf8: "Let's ship now." }] },
    ])

    expect(result).toEqual([
      { text: "I agree.", start: 0, end: 500 },
      { text: "It is true.", start: 500, end: 1000 },
      { text: "We can do this.", start: 1000, end: 1500 },
      { text: "Let's ship now.", start: 1500, end: 2000 },
    ])
  })

  it("keeps raw standard fragments when AI segmentation is enabled", async () => {
    const fetcher = new YoutubeSubtitlesFetcher()
    ;(fetcher as any).sourceLanguage = "en"
    vi.spyOn(configStorage, "getLocalConfig").mockResolvedValue({
      videoSubtitles: {
        aiSegmentation: true,
      },
    } as any)

    const result = await (fetcher as any).processRawEvents([
      { tStartMs: 0, dDurationMs: 500, segs: [{ utf8: "I agree." }] },
      { tStartMs: 500, dDurationMs: 500, segs: [{ utf8: "It is true." }] },
    ])

    expect(result).toEqual([
      { text: "I agree.", start: 0, end: 500 },
      { text: "It is true.", start: 500, end: 1000 },
    ])
  })

  function openYoutubeVideo() {
    Object.defineProperty(window, "location", {
      value: {
        href: "https://www.youtube.com/watch?v=test123",
        search: "?v=test123",
        origin: "https://www.youtube.com",
        pathname: "/watch",
        hostname: "www.youtube.com",
      },
      writable: true,
    })
  }

  function captionPlayerData() {
    return {
      videoId: "test123",
      captionTracks: [
        {
          baseUrl: "https://www.youtube.com/api/timedtext?v=test123&lang=en",
          languageCode: "en",
          vssId: ".en",
          name: { simpleText: "English" },
        },
        {
          baseUrl: "https://www.youtube.com/api/timedtext?v=test123&lang=ja",
          languageCode: "ja",
          vssId: ".ja",
          name: { simpleText: "Japanese" },
        },
      ],
      audioCaptionTracks: [],
      device: null,
      cver: null,
      playerState: 1,
      selectedTrackLanguageCode: null,
      selectedTrackVssId: null,
      defaultCaptionTrackIndex: 1,
      cachedTimedtextUrl: null,
    }
  }

  function respondToPlayerRequests(response: () => Record<string, unknown>) {
    return vi.spyOn(window, "postMessage").mockImplementation((message: any) => {
      if (message?.type !== PLAYER_DATA_REQUEST_TYPE) return
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          data: {
            type: PLAYER_DATA_RESPONSE_TYPE,
            requestId: message.requestId,
            ...response(),
          },
        }),
      )
    })
  }

  it("waits for the player to reach the current video instead of saying it has no subtitles", async () => {
    vi.useFakeTimers()
    openYoutubeVideo()
    let requests = 0
    respondToPlayerRequests(() => {
      requests++
      return requests === 1
        ? { success: false, error: "VIDEO_ID_MISMATCH" }
        : { success: true, data: captionPlayerData() }
    })
    const fetcher = new YoutubeSubtitlesFetcher()

    const result = fetcher.hasAvailableSubtitles()
    await vi.runAllTimersAsync()

    await expect(result).resolves.toBe(true)
    expect(requests).toBe(2)
    fetcher.cleanup()
  })

  it("reports a player lookup timeout separately from a video without subtitles", async () => {
    vi.useFakeTimers()
    openYoutubeVideo()
    respondToPlayerRequests(() => ({ success: false, error: "VIDEO_ID_MISMATCH" }))
    const fetcher = new YoutubeSubtitlesFetcher()

    const result = fetcher.hasAvailableSubtitles().catch((error: unknown) => error)
    await vi.runAllTimersAsync()
    expect(await result).toMatchObject({ message: "subtitles.errors.fetchSubTimeout" })
    fetcher.cleanup()
  })

  it("keeps waiting while this video's player response is still pending", async () => {
    vi.useFakeTimers()
    openYoutubeVideo()
    let requests = 0
    respondToPlayerRequests(() => {
      requests++
      return requests <= 51
        ? { success: false, error: "PLAYER_RESPONSE_PENDING" }
        : { success: true, data: captionPlayerData() }
    })
    const fetcher = new YoutubeSubtitlesFetcher()

    const result = fetcher.hasAvailableSubtitles().catch((error: unknown) => error)
    await vi.runAllTimersAsync()
    expect(await result).toBe(true)

    expect(requests).toBe(52)
    fetcher.cleanup()
  })

  it("stops querying a player after the fetcher is cleaned up", async () => {
    vi.useFakeTimers()
    openYoutubeVideo()
    let requests = 0
    respondToPlayerRequests(() => {
      requests++
      return { success: false, error: "VIDEO_ID_MISMATCH" }
    })
    const fetcher = new YoutubeSubtitlesFetcher()

    const result = fetcher.hasAvailableSubtitles().catch((error: unknown) => error)
    await Promise.resolve()
    fetcher.cleanup()
    await vi.runAllTimersAsync()
    await result

    expect(requests).toBe(1)
  })

  it("stops querying a previous video once the page navigates", async () => {
    vi.useFakeTimers()
    openYoutubeVideo()
    let requests = 0
    respondToPlayerRequests(() => {
      requests++
      return { success: false, error: "VIDEO_ID_MISMATCH" }
    })
    const fetcher = new YoutubeSubtitlesFetcher()

    const result = fetcher.hasAvailableSubtitles().catch((error: unknown) => error)
    await Promise.resolve()
    window.location.href = "https://www.youtube.com/watch?v=next"
    await vi.runAllTimersAsync()
    await result

    expect(requests).toBe(1)
    fetcher.cleanup()
  })

  it("uses YouTube's default caption track when no track was selected by the viewer", async () => {
    openYoutubeVideo()
    respondToPlayerRequests(() => ({ success: true, data: captionPlayerData() }))
    const network = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: "Hello." }] }],
          }),
        ),
    )
    vi.spyOn(configStorage, "getLocalConfig").mockResolvedValue({
      videoSubtitles: { aiSegmentation: false },
    } as any)
    const fetcher = new YoutubeSubtitlesFetcher()

    await fetcher.fetch()

    expect(fetcher.getSourceLanguage()).toBe("ja")
    const request = network.mock.calls[0]![0]
    const url =
      typeof request === "string" ? request : request instanceof URL ? request.href : request.url
    expect(new URL(url).searchParams.get("lang")).toBe("ja")
    fetcher.cleanup()
  })

  it("shows a readable invalid-response error when YouTube returns empty caption bodies", async () => {
    vi.useFakeTimers()
    openYoutubeVideo()
    const playerData = {
      ...captionPlayerData(),
      selectedTrackLanguageCode: "en",
      selectedTrackVssId: ".en",
      audioCaptionTracks: [
        {
          url: "https://www.youtube.com/api/timedtext?v=test123&lang=en&pot=token",
          languageCode: "en",
          vssId: ".en",
        },
      ],
    }
    respondToPlayerRequests(() => ({ success: true, data: playerData }))
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(""))
    const fetcher = new YoutubeSubtitlesFetcher()

    const result = fetcher.fetch().catch((error: unknown) => error)
    await vi.runAllTimersAsync()
    expect(await result).toMatchObject({ message: "subtitles.errors.invalidResponse" })
    fetcher.cleanup()
  })
})
