import type { SubtitlesPlatform } from "@/types/config/subtitles"

// Timing constants
export const NAVIGATION_HANDLER_DELAY = 1000
export const FETCH_CHECK_INTERVAL = 100
export const FETCH_SUBTITLES_TIMEOUT = 10_000
export const MAX_GAP_MS = 2_000
export const PAUSE_TIMEOUT_MS = 1_000
export const PLAYER_WATCH_POLL_INTERVAL_MS = 1000
// A subtitle host can drop a request and answer the next, so a file is asked for this often.
export const TRACK_FETCH_ATTEMPTS = 3
export const TRACK_FETCH_RETRY_DELAY_MS = 500

// Segmentation constants
export const MAX_WORDS = 15
export const MAX_CHARS_CJK = 30
export const SENTENCE_END_PATTERN = /[,.。?？！!；;…؟۔\n]$/

// On-demand translation constants
export const TRANSLATION_BATCH_SIZE = 5
export const TRANSLATE_LOOK_AHEAD_MS = 30_000
export const PROCESS_LOOK_AHEAD_MS = 60_000
export const MAX_LOOKAHEAD_RATE = 4

// DOM IDs
export const MEOWTABBY_SUBTITLES_UI_HOST_ID = "meowtabby-subtitles-ui-host"
export const TRANSLATE_BUTTON_CONTAINER_ID = "meowtabby-subtitles-translate-button-container"
export const HIDE_NATIVE_CAPTIONS_STYLE_ID = "meowtabby-hide-native-captions"

// Class names
export const SUBTITLES_VIEW_CLASS = "meowtabby-subtitles-view"
export const STATE_MESSAGE_CLASS = "meowtabby-subtitles-state-message"
export const TRANSLATE_BUTTON_CLASS = "meowtabby-subtitles-translate-button"

// YouTube specific
export const YOUTUBE_WATCH_URL_PATTERN = "youtube.com/watch"
export const YOUTUBE_EMBED_PATH_PATTERN = /\/embed\/[^/?]+/
export const YOUTUBE_SHORTS_PATH_PATTERN = /\/shorts\/[^/?]+/
export const YOUTUBE_NAVIGATE_START_EVENT = "yt-navigate-start"
export const YOUTUBE_NAVIGATE_FINISH_EVENT = "yt-navigate-finish"
export const YOUTUBE_NATIVE_SUBTITLES_CLASS = ".ytp-caption-window-container"
export const PLAYER_DATA_REQUEST_TYPE = "MEOWTABBY_GET_PLAYER_DATA"
export const PLAYER_DATA_RESPONSE_TYPE = "MEOWTABBY_PLAYER_DATA"
export const PLAYER_RESPONSE_PENDING_ERROR = "PLAYER_RESPONSE_PENDING"
export const WAIT_TIMEDTEXT_REQUEST_TYPE = "MEOWTABBY_WAIT_TIMEDTEXT"
export const WAIT_TIMEDTEXT_RESPONSE_TYPE = "MEOWTABBY_TIMEDTEXT_READY"
export const TIMEDTEXT_WAIT_TIMEOUT_MS = 5000
export const ENSURE_SUBTITLES_REQUEST_TYPE = "MEOWTABBY_ENSURE_SUBTITLES"
export const ENSURE_SUBTITLES_RESPONSE_TYPE = "MEOWTABBY_ENSURE_SUBTITLES_DONE"
export const POST_MESSAGE_TIMEOUT_MS = 6000

// TextTrack mechanism
export const TEXT_TRACK_CUE_WAIT_TIMEOUT_MS = 8000
export const TEXT_TRACK_CUE_POLL_INTERVAL_MS = 100
export const TEXT_TRACK_NATIVE_REHIDE_DELAY_MS = 500

// x.com specific
export const XCOM_PLAYER_CONTAINER_ATTRIBUTE = "data-meowtabby-xcom-player-container"
export const XCOM_CONTROLS_CONTAINER_ATTRIBUTE = "data-meowtabby-xcom-controls"
export const XCOM_PLAYER_CONTAINER_SELECTOR = `[${XCOM_PLAYER_CONTAINER_ATTRIBUTE}="true"]`
export const XCOM_CONTROLS_CONTAINER_SELECTOR = `[${XCOM_CONTROLS_CONTAINER_ATTRIBUTE}="true"]`
export const XCOM_STATUS_POLL_INTERVAL_MS = 2000
export const XCOM_PLAYER_MUTATION_DEBOUNCE_MS = 50
// x.com renders captions from a partial duplicate track labelled like this.
export const XCOM_RENDER_TRACK_LABEL = "clone"
// x.com labels the captions it generates like this; only uploaded ones count from 01:00:00.
export const XCOM_AUTO_GENERATED_TRACK_MARK = "(auto-generated)"

// Netflix specific
export const NETFLIX_WATCH_PATH_PATTERN = /^\/watch\/(\d+)/
export const NETFLIX_TTML_URL_PATTERN =
  /^https:\/\/[^/]+\.oca\.nflxvideo\.net\/\?([ovet]=[^=&]+&?){4}$/
export const NETFLIX_PLAYER_SELECTOR = "[data-uia='player']"
export const NETFLIX_CONTROLS_SELECTOR = "[data-uia='controls-standard']"
export const NETFLIX_CONTROLS_GROUP_SELECTOR =
  "div:has(> div > [data-uia='control-audio-subtitle'])"
export const NETFLIX_NATIVE_SUBTITLES_SELECTOR = ".player-timedtext"
export const NETFLIX_SUBTITLES_REQUEST_TYPE = "MEOWTABBY_NETFLIX_SUBTITLES"
export const NETFLIX_SUBTITLES_RESPONSE_TYPE = "MEOWTABBY_NETFLIX_SUBTITLES_DONE"
// The page script answers "state" and "restore" within this, inside POST_MESSAGE_TIMEOUT_MS.
export const NETFLIX_PAGE_WAIT_TIMEOUT_MS = 5000
// The page script answers "load" within this one deadline, which covers waiting for the player
// and then for its subtitle file.
export const NETFLIX_LOAD_TIMEOUT_MS = 10_000
// Outwaits the page's load deadline, with room for its last poll even in a throttled background
// tab, so a slow load reports how it ended instead of timing out.
export const NETFLIX_LOAD_POST_MESSAGE_TIMEOUT_MS = NETFLIX_LOAD_TIMEOUT_MS + 2000
export const NETFLIX_PAGE_POLL_INTERVAL_MS = 100
export const NETFLIX_WATCH_POLL_INTERVAL_MS = 1000
export const NETFLIX_TRANSLATE_BUTTON_ZOOM = 1.4

// Bilibili specific
// The recommendations play muted previews in bpx players of their own; a selector the whole page
// is searched with leaves those out, or it can find a preview before the video being watched.
const OUTSIDE_BILIBILI_PREVIEWS = ":not(.v-recommend-inline-player *)"
export const BILIBILI_PLAYER_SELECTOR = `.bpx-player-container${OUTSIDE_BILIBILI_PREVIEWS}`
// The video and its controls, without the danmaku bar the player container also holds below them.
export const BILIBILI_VIDEO_AREA_SELECTOR = `.bpx-player-video-area${OUTSIDE_BILIBILI_PREVIEWS}`
export const BILIBILI_CONTROLS_SELECTOR = ".bpx-player-control-wrap"
export const BILIBILI_CONTROLS_BAR_SELECTOR = `.bpx-player-control-bottom-right${OUTSIDE_BILIBILI_PREVIEWS}`
// The player's own buttons, which sit at the top of a taller controls row.
export const BILIBILI_CONTROL_BUTTON_HEIGHT = 22
export const BILIBILI_NATIVE_SUBTITLES_SELECTOR = `.bpx-player-subtitle-wrap${OUTSIDE_BILIBILI_PREVIEWS}`
// The player's own signed request; an unsigned one answers with another video's subtitles.
export const BILIBILI_PLAYER_INFO_URL_PATTERN =
  /^(?:https:)?\/\/api\.bilibili\.com\/x\/player\/wbi\/v2\?/
export const BILIBILI_SUBTITLES_REQUEST_TYPE = "MEOWTABBY_BILIBILI_SUBTITLES"
export const BILIBILI_SUBTITLES_RESPONSE_TYPE = "MEOWTABBY_BILIBILI_SUBTITLES_DONE"
// The page script waits this long for the player to reach the part and report its subtitle list.
export const BILIBILI_PAGE_WAIT_TIMEOUT_MS = 5000
// A page script injected after the player asked repeats the player's request once, within this.
export const BILIBILI_PLAYER_INFO_REFETCH_TIMEOUT_MS = 3000
// Room for the page script's answer to arrive in a throttled background tab.
const BILIBILI_THROTTLED_TAB_MARGIN_MS = 2000
// Outwaits the page's wait and its one repeated request.
export const BILIBILI_POST_MESSAGE_TIMEOUT_MS =
  BILIBILI_PAGE_WAIT_TIMEOUT_MS +
  BILIBILI_PLAYER_INFO_REFETCH_TIMEOUT_MS +
  BILIBILI_THROTTLED_TAB_MARGIN_MS
export const BILIBILI_PAGE_POLL_INTERVAL_MS = 100

// YouTube player wait constants
export const MAX_PLAYER_WAIT_ATTEMPTS = 50
export const MAX_PLAYER_RESPONSE_WAIT_ATTEMPTS = 300
export const PLAYER_WAIT_INTERVAL_MS = 100
export const MAX_SELECTED_TRACK_WAIT_ATTEMPTS = 8
export const SELECTED_TRACK_WAIT_INTERVAL_MS = 100
export const MAX_STATE_WAIT_ATTEMPTS = 20
export const STATE_WAIT_INTERVAL_MS = 300
export const MAX_FETCH_RETRIES = 5
export const FETCH_RETRY_DELAY_MS = 1000
export const MAX_POT_WAIT_ATTEMPTS = 30
export const POT_WAIT_INTERVAL_MS = 200

// Subtitle style constants
export const MIN_FONT_SCALE = 30
export const MAX_FONT_SCALE = 150
export const DEFAULT_FONT_SCALE = 100
export const MIN_FONT_WEIGHT = 300
export const MAX_FONT_WEIGHT = 700
export const DEFAULT_FONT_WEIGHT = 400
export const MIN_BACKGROUND_OPACITY = 0
export const MAX_BACKGROUND_OPACITY = 100
export const DEFAULT_BACKGROUND_OPACITY = 75
export const DEFAULT_FONT_FAMILY = "system" as const
export const DEFAULT_SUBTITLE_COLOR = "#FFFFFF"
export const DEFAULT_DISPLAY_MODE = "bilingual" as const
export const DEFAULT_TRANSLATION_POSITION = "above" as const
export const DEFAULT_CONTROLS_HEIGHT = 60
export const MAX_CONTROLS_HEIGHT_RATIO = 0.25
export const DEFAULT_SUBTITLE_POSITION = { percent: 10, anchor: "bottom" } as const
// Mnemonic for "captions", and it echoes YouTube's own `C` key without taking it over.
export const DEFAULT_SUBTITLES_TOGGLE_SHORTCUT_KEY = "Alt+C"
// Subtitle controls sit on top of arbitrary host pages, so keep their theme fixed for readability.
export const SUBTITLES_THEME = "dark" as const

// Font family mapping
export const SUBTITLE_FONT_FAMILIES = {
  system: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  roboto: "Roboto, sans-serif",
  "noto-sans": '"Noto Sans", "Noto Sans SC", "Noto Sans JP", "Noto Sans KR", sans-serif',
  "noto-serif": '"Noto Serif", "Noto Serif SC", "Noto Serif JP", "Noto Serif KR", serif',
}

// Subtitles source
export const SUBTITLES_SOURCE = { NATIVE: "native", AI: "ai" } as const
export type SubtitlesSource = (typeof SUBTITLES_SOURCE)[keyof typeof SUBTITLES_SOURCE]

// Brand names, so they stay the same in every UI language.
export const SUBTITLES_PLATFORM_NAMES = {
  youtube: "YouTube",
  xcom: "X",
  netflix: "Netflix",
  bilibili: "Bilibili",
} as const satisfies Record<SubtitlesPlatform, string>
