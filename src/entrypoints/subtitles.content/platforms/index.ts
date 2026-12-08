import type { SubtitlesPlatform } from "@/types/config/subtitles"

export interface ControlsConfig {
  findVideoContainer?: () => HTMLElement | null
  measureHeight: (container: HTMLElement) => number
  checkVisibility: (container: HTMLElement) => boolean
  /** The change to recheck the controls on, for a player whose subtree churns, as with danmaku. */
  observe?: MutationObserverInit
}

export interface PlatformConfig {
  /** Which site's player this is; picks that site's translate-on-open switch. */
  platform: SubtitlesPlatform
  embedded?: boolean
  silentErrors?: boolean
  containerShrinkRatio?: (container: HTMLElement) => number | null

  selectors: {
    video: string
    playerContainer: string
    controlsBar?: string
    nativeSubtitles?: string
  }

  events: {
    navigateStart?: string
    navigateFinish?: string
  }

  controls?: ControlsConfig

  /** Height of the translate button's box, for a controls row taller than the buttons it holds. */
  translateButtonHeight?: number

  getVideoId?: () => string | null

  /**
   * When true, the host player is showing an ad. Overlay captions for the main
   * video should be suppressed until the ad ends.
   */
  isAdPlaying?: (playerContainer: HTMLElement) => boolean
}
