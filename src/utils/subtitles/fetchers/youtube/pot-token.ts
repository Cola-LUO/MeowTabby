import type { AudioCaptionTrack, CaptionTrack, PlayerData } from "./types"

export interface PotToken {
  pot: string | null
  potc: string | null
}

function getUrlVideoId(url: string): string | null | undefined {
  try {
    return new URL(url).searchParams.get("v")
  } catch {
    return undefined
  }
}

export function extractPotToken(selectedTrack: CaptionTrack, playerData: PlayerData): PotToken {
  const { cachedTimedtextUrl } = playerData
  // 广告与正片会共用播放器，但字幕令牌只能用于它所属的视频。
  const audioCaptionTracks = playerData.audioCaptionTracks.filter((track) => {
    const videoId = getUrlVideoId(track.url)
    return videoId === null || videoId === playerData.videoId
  })

  if (audioCaptionTracks.length > 0) {
    let matchedTrack: AudioCaptionTrack | undefined = audioCaptionTracks.find(
      (t) => t.vssId === selectedTrack.vssId,
    )

    if (!matchedTrack) {
      matchedTrack = audioCaptionTracks.find(
        (t) => t.languageCode === selectedTrack.languageCode && t.kind === selectedTrack.kind,
      )
    }

    if (!matchedTrack) {
      matchedTrack = audioCaptionTracks.find((t) => getUrlVideoId(t.url) === playerData.videoId)
    }

    if (matchedTrack?.url) {
      const url = new URL(matchedTrack.url)
      const pot = url.searchParams.get("pot")
      const potc = url.searchParams.get("potc")
      if (pot) {
        return { pot, potc }
      }
    }
  }

  if (cachedTimedtextUrl) {
    const url = new URL(cachedTimedtextUrl)
    const pot = url.searchParams.get("pot")
    const potc = url.searchParams.get("potc")
    if (pot) {
      return { pot, potc }
    }
  }

  return { pot: null, potc: null }
}
