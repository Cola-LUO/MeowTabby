import { i18n } from "@/utils/i18n"

/**
 * A call to action carried alongside a toast error — "Upgrade", "Log in".
 * Described as data rather than a callback so the layer that raises the error
 * stays free of UI concerns and the tests can assert on it without comparing
 * functions; the content script's toast host turns it into a button.
 */
export interface SubtitlesErrorAction {
  /** Already localized. */
  label: string
  /** Absolute URL, opened through the background worker on click. */
  url: string
}

export class SubtitlesError extends Error {
  readonly code: string

  constructor(code: string) {
    super(code)
    this.name = "SubtitlesError"
    this.code = code
  }
}

export class ToastSubtitlesError extends SubtitlesError {
  readonly action?: SubtitlesErrorAction

  constructor(code: string, action?: SubtitlesErrorAction) {
    super(code)
    this.name = "ToastSubtitlesError"
    this.action = action
  }
}

export class OverlaySubtitlesError extends SubtitlesError {
  constructor(code: string) {
    super(code)
    this.name = "OverlaySubtitlesError"
  }
}

/** The player's video could not be found, as when the page swaps it out while we look. */
export class VideoNotFoundError extends OverlaySubtitlesError {
  constructor() {
    super(i18n.t("subtitles.errors.videoNotFound"))
  }
}

/** The video has no captions to load — a fact about the video, not a failure of ours. */
export class NoSubtitlesError extends OverlaySubtitlesError {
  constructor() {
    super(i18n.t("subtitles.errors.noSubtitlesFound"))
  }
}

/** The site has captions for the video, but their file or listing could not be read. */
export class TrackFileNotLoadedError extends OverlaySubtitlesError {
  constructor() {
    super(i18n.t("subtitles.errors.trackFileNotLoaded"))
  }
}
