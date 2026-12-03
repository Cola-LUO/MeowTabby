// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  ENSURE_SUBTITLES_REQUEST_TYPE,
  PLAYER_DATA_REQUEST_TYPE,
  PLAYER_DATA_RESPONSE_TYPE,
} from "@/utils/constants/subtitles"
import { injectPlayerApi } from "../inject-player-api"

vi.mock("../timedtext-observer", () => ({
  setupTimedtextObserver: vi.fn<() => void>(),
  getCachedTimedtextUrl: () => null,
  waitForTimedtextUrl: async () => null,
}))

function player(id: string, videoId: string) {
  const element = document.createElement("div")
  element.id = id
  element.className = "html5-video-player paused-mode"
  const tracks = ["en", "ja"].map((languageCode) => ({
    baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=${languageCode}`,
    languageCode,
    vssId: `.${languageCode}`,
  }))
  return Object.assign(element, {
    getPlayerResponse: () => ({
      videoDetails: { videoId },
      captions: {
        playerCaptionsTracklistRenderer: {
          captionTracks: tracks,
          audioTracks: [{ captionTrackIndices: [0, 1], defaultCaptionTrackIndex: 1 }],
        },
      },
    }),
    getPlayerState: () => 0,
    getOption: () => undefined,
    toggleSubtitles: vi.fn<() => void>(),
  })
}

function askForVideo(videoId: string) {
  window.dispatchEvent(
    new MessageEvent("message", {
      origin: window.location.origin,
      data: { type: PLAYER_DATA_REQUEST_TYPE, requestId: "request", expectedVideoId: videoId },
    }),
  )
}

describe("YouTube播放器数据桥接", () => {
  let removeListener: (() => void) | undefined

  beforeEach(() => {
    const addEventListener = window.addEventListener.bind(window)
    vi.spyOn(window, "addEventListener").mockImplementation((type, listener, options) => {
      addEventListener(type, listener, options)
      if (type === "message") {
        removeListener = () => window.removeEventListener(type, listener, options)
      }
    })
    injectPlayerApi()
  })

  afterEach(() => {
    removeListener?.()
    removeListener = undefined
    delete (window as any).__MEOWTABBY_INTERCEPTOR_INJECTED__
    document.body.innerHTML = ""
    vi.restoreAllMocks()
  })

  it("reads the requested video's player rather than a paused thumbnail preview", () => {
    document.body.append(player("inline-preview-player", "preview"), player("movie_player", "main"))
    const post = vi.spyOn(window, "postMessage").mockImplementation(() => {})

    askForVideo("main")

    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({
        type: PLAYER_DATA_RESPONSE_TYPE,
        success: true,
        data: expect.objectContaining({ videoId: "main", defaultCaptionTrackIndex: 1 }),
      }),
      window.location.origin,
    )
  })

  it("marks a pending response separately when the player already loaded the requested video", () => {
    const main = Object.assign(player("movie_player", "previous"), {
      getVideoData: () => ({ video_id: "main" }),
    })
    document.body.append(main)
    const post = vi.spyOn(window, "postMessage").mockImplementation(() => {})

    askForVideo("main")

    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, error: "PLAYER_RESPONSE_PENDING" }),
      window.location.origin,
    )
  })

  it("prefers the main player when a paused preview has the same video", () => {
    const preview = player("inline-preview-player", "main")
    const main = Object.assign(player("movie_player", "main"), {
      getOption: () => ({ languageCode: "ja", vssId: ".ja" }),
    })
    document.body.append(preview, main)
    const post = vi.spyOn(window, "postMessage").mockImplementation(() => {})

    askForVideo("main")

    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({ selectedTrackVssId: ".ja" }),
      }),
      window.location.origin,
    )
  })

  it("enables captions on the requested video without using the preview player's CC button", () => {
    const preview = player("inline-preview-player", "preview")
    const main = player("movie_player", "main")
    for (const [element, pressed] of [
      [preview, "true"],
      [main, "false"],
    ] as const) {
      const button = document.createElement("button")
      button.className = "ytp-subtitles-button"
      button.setAttribute("aria-pressed", pressed)
      element.append(button)
    }
    document.body.append(preview, main)
    vi.spyOn(window, "postMessage").mockImplementation(() => {})

    window.dispatchEvent(
      new MessageEvent("message", {
        origin: window.location.origin,
        data: { type: ENSURE_SUBTITLES_REQUEST_TYPE, requestId: "enable", videoId: "main" },
      }),
    )

    expect(main.toggleSubtitles).toHaveBeenCalledOnce()
    expect(preview.toggleSubtitles).not.toHaveBeenCalled()
  })
})
