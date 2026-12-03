import type { SubtitlesProvidersAdapter } from "../universal-adapter"
import { waitForElement } from "@/utils/dom/wait-for-element"
import { renderSubtitlesTranslateButton } from "./render-translate-button"

const SHORTS_CONTROLS_SELECTOR =
  "#reel-overlay-container ytd-shorts-player-controls #right-controls"

export function createShortsTranslateButtonMount(adapter: SubtitlesProvidersAdapter) {
  let disposed = false
  let attempt = 0
  let host: HTMLDivElement | null = null
  return {
    async mount() {
      const current = ++attempt
      const container = await waitForElement(SHORTS_CONTROLS_SELECTOR)
      if (!container || disposed || current !== attempt) return
      host = renderSubtitlesTranslateButton({ adapter, openBelow: true })
      if (host.parentElement !== container) container.insertBefore(host, container.firstChild)
    },
    dispose() {
      disposed = true
      attempt++
      ;(host as any)?.__reactShadowContainerCleanup?.()
      host?.remove()
      host = null
    },
  }
}
