import type { ContentScriptContext } from "#imports"
import type { YoutubeMode } from "./platforms/youtube/config"
import {
  YOUTUBE_EMBED_PATH_PATTERN,
  YOUTUBE_NAVIGATE_FINISH_EVENT,
  YOUTUBE_SHORTS_PATH_PATTERN,
  YOUTUBE_WATCH_URL_PATTERN,
} from "@/utils/constants/subtitles"
import { logger } from "@/utils/logger"
import { bindSubtitlesToggleShortcut } from "./bind-subtitles-toggle-shortcut"
import { createYoutubeSubtitlesAdapter } from "./platforms/youtube"
import { createYoutubeCaptionTrackListener } from "./platforms/youtube/caption-track-listener"
import { getYoutubeConfig } from "./platforms/youtube/config"
import { watchShortsActiveReel } from "./platforms/youtube/shorts-active-reel-watcher"
import { createShortsTranslateButtonMount } from "./renderer/mount-shorts-translate-button"
import { mountSubtitlesUI, unmountSubtitlesUI } from "./renderer/mount-subtitles-ui"

function isYoutubeHost(): boolean {
  const { hostname } = window.location
  return (
    hostname === "youtube.com" ||
    hostname.endsWith(".youtube.com") ||
    hostname === "youtube-nocookie.com" ||
    hostname.endsWith(".youtube-nocookie.com")
  )
}

function isYoutubeWatch(): boolean {
  return window.location.href.includes(YOUTUBE_WATCH_URL_PATTERN)
}

function isYoutubeLive(): boolean {
  return /^\/live\//.test(window.location.pathname)
}

function isYoutubeEmbed(): boolean {
  return YOUTUBE_EMBED_PATH_PATTERN.test(window.location.pathname)
}

function isYoutubeShorts(): boolean {
  return YOUTUBE_SHORTS_PATH_PATTERN.test(window.location.pathname)
}

// 页面模式变化时销毁旧会话，避免工具栏、快捷键继续绑定旧播放器。
function resolveYoutubeMode(): YoutubeMode | null {
  if (isYoutubeEmbed()) return "embed"
  if (isYoutubeShorts()) return "shorts"
  if (isYoutubeWatch() || isYoutubeLive()) return "watch"
  return null
}

interface YoutubeSession {
  mode: YoutubeMode
  adapter: ReturnType<typeof createYoutubeSubtitlesAdapter>
  teardown: () => void
}

// 每种播放器布局维护独立会话，同页导航切换布局时先清理旧绑定。
export function initYoutubeSubtitles(ctx: ContentScriptContext) {
  if (!isYoutubeHost()) {
    return
  }

  let session: YoutubeSession | null = null
  let disposed = false
  let queue: Promise<void> = Promise.resolve()

  const teardownSession = () => {
    session?.teardown()
    session = null
  }

  const startSession = async (mode: YoutubeMode) => {
    const config = getYoutubeConfig({ mode })
    const adapter = createYoutubeSubtitlesAdapter(config)
    const disposers: Array<() => void> = [() => adapter.destroy(), unmountSubtitlesUI]
    const current: YoutubeSession = {
      mode,
      adapter,
      teardown: () => {
        for (const dispose of disposers.splice(0).reverse()) dispose()
      },
    }
    session = current
    const isCurrent = () => session === current

    await mountSubtitlesUI({ adapter, config, menuBelow: mode === "shorts" })
    if (!isCurrent()) {
      unmountSubtitlesUI()
      return
    }

    const unbindToggleShortcut = await bindSubtitlesToggleShortcut(adapter)
    if (!isCurrent()) {
      unbindToggleShortcut()
      return
    }
    disposers.push(unbindToggleShortcut)

    const trackListener = createYoutubeCaptionTrackListener({
      playerContainerSelector: config.selectors.playerContainer,
      onTrackChanged: () => {
        void adapter.handleSourceTrackChanged()
      },
    })
    trackListener.start()
    disposers.push(() => trackListener.stop())
    void adapter.initialize()

    if (mode === "shorts") {
      const button = createShortsTranslateButtonMount(adapter)
      void button.mount()
      const unwatchReel = watchShortsActiveReel(() => {
        void button.mount()
        adapter.notifyNavigation()
      })
      disposers.push(unwatchReel, () => button.dispose())
    }
  }

  const syncSession = async () => {
    if (disposed) return
    const mode = resolveYoutubeMode()
    if (!mode) {
      return
    }

    if (session?.mode === mode) {
      await mountSubtitlesUI({
        adapter: session.adapter,
        config: getYoutubeConfig({ mode }),
        menuBelow: mode === "shorts",
      })
      return
    }

    teardownSession()
    await startSession(mode)
  }

  const tryInit = () => {
    queue = queue.then(syncSession).catch((error) => {
      logger.error("字幕页面模式切换失败", error)
    })
  }

  tryInit()
  ctx.onInvalidated(() => {
    disposed = true
    teardownSession()
  })

  if (!isYoutubeEmbed()) {
    window.addEventListener(YOUTUBE_NAVIGATE_FINISH_EVENT, tryInit)
    ctx.onInvalidated(() => window.removeEventListener(YOUTUBE_NAVIGATE_FINISH_EVENT, tryInit))
  }
}
