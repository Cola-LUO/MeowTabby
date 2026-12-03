import { describe, expect, it } from "vitest"
import { extractPotToken } from "../fetchers/youtube/pot-token"

const selectedTrack = {
  baseUrl: "https://www.youtube.com/api/timedtext?v=main&lang=en",
  languageCode: "en",
  vssId: ".en",
}

function playerData(audioCaptionTracks: { url: string; vssId: string; languageCode: string }[]) {
  return {
    videoId: "main",
    captionTracks: [selectedTrack],
    audioCaptionTracks,
    device: null,
    cver: null,
    playerState: 1,
    selectedTrackLanguageCode: "en",
    selectedTrackVssId: ".en",
    defaultCaptionTrackIndex: 0,
    cachedTimedtextUrl: null,
  }
}

describe("YouTube字幕请求令牌", () => {
  it("does not use an ad's token even when its subtitle track id matches", () => {
    const data = playerData([
      {
        url: "https://www.youtube.com/api/timedtext?v=ad&lang=en&pot=ad-token",
        vssId: ".en",
        languageCode: "en",
      },
    ])

    expect(extractPotToken(selectedTrack, data)).toEqual({ pot: null, potc: null })
  })

  it("takes the main video's token rather than the ad's matching track", () => {
    const data = playerData([
      {
        url: "https://www.youtube.com/api/timedtext?v=ad&lang=en&pot=ad-token",
        vssId: ".en",
        languageCode: "en",
      },
      {
        url: "https://www.youtube.com/api/timedtext?v=main&lang=en&pot=main-token&potc=1",
        vssId: ".en",
        languageCode: "en",
      },
    ])

    expect(extractPotToken(selectedTrack, data)).toEqual({ pot: "main-token", potc: "1" })
  })
})
