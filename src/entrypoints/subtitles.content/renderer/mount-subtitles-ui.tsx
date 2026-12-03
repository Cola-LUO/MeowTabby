import type { SubtitlesProvidersAdapter } from "../universal-adapter"
import type { PlatformConfig } from "@/entrypoints/subtitles.content/platforms"
import ReactDOM from "react-dom/client"
import themeCSS from "@/assets/styles/theme.css?inline"
import { REACT_SHADOW_HOST_CLASS } from "@/utils/constants/dom-labels"
import { MEOWTABBY_SUBTITLES_UI_HOST_ID, SUBTITLES_THEME } from "@/utils/constants/subtitles"
import { waitForElement } from "@/utils/dom/wait-for-element"
import { LocaleBoundary } from "@/utils/i18n/locale-boundary"
import { ShadowWrapperContext } from "@/utils/react-shadow-host/create-shadow-host"
import { ShadowHostBuilder } from "@/utils/react-shadow-host/shadow-host-builder"
import { applyTheme } from "@/utils/theme"
import { SubtitlesContainer } from "../ui/subtitles-container"
import { SubtitlesProviders } from "../ui/subtitles-ui-context"
import { mountSubtitlesToast } from "./mount-subtitles-toast"

interface MountSubtitlesUIOptions {
  adapter: SubtitlesProvidersAdapter
  config: Pick<PlatformConfig, "selectors">
  menuBelow?: boolean
}

let mountedHost: HTMLElement | null = null

export function unmountSubtitlesUI(): void {
  const host = mountedHost ?? document.getElementById(MEOWTABBY_SUBTITLES_UI_HOST_ID)
  mountedHost = null
  if (!host) return
  ;(host as any).__reactShadowContainerCleanup?.()
  host.remove()
}

export async function mountSubtitlesUI({
  adapter,
  config,
  menuBelow,
}: MountSubtitlesUIOptions): Promise<void> {
  const videoContainer = await waitForElement(config.selectors.playerContainer)
  if (!videoContainer) return

  const parentEl = videoContainer as HTMLElement
  const computedStyle = window.getComputedStyle(parentEl)
  if (computedStyle.position === "static") {
    parentEl.style.position = "relative"
  }

  if (mountedHost?.parentElement === parentEl) return
  // 同ID的旧节点可能来自Firefox更新前的脚本，不能当作当前实例继续复用。
  unmountSubtitlesUI()

  const shadowHost = document.createElement("div")
  shadowHost.id = MEOWTABBY_SUBTITLES_UI_HOST_ID
  shadowHost.classList.add(REACT_SHADOW_HOST_CLASS)
  shadowHost.style.cssText = `
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    pointer-events: none;
    z-index: 60;
    transition: bottom 0.2s ease-out;
    overflow: visible;
  `

  const shadowRoot = shadowHost.attachShadow({ mode: "open" })
  const hostBuilder = new ShadowHostBuilder(shadowRoot, {
    position: "block",
    cssContent: [themeCSS],
    inheritStyles: false,
    style: {
      position: "absolute",
      top: "0",
      left: "0",
      right: "0",
      bottom: "0",
      pointerEvents: "none",
      overflow: "visible",
    },
  })
  const reactContainer = hostBuilder.build()
  applyTheme(reactContainer, SUBTITLES_THEME)

  const reactRoot = ReactDOM.createRoot(reactContainer)
  const cleanupToast = mountSubtitlesToast()
  let clearReleasedClick: (() => void) | undefined
  let cleaned = false

  for (const type of ["click", "mousedown", "pointerdown", "dblclick"]) {
    shadowHost.addEventListener(type, (event) => event.stopPropagation())
  }
  shadowHost.addEventListener(
    "pointerdown",
    () => {
      clearReleasedClick?.()
      let timer: ReturnType<typeof setTimeout> | undefined
      const swallow = (event: MouseEvent) => {
        if (event.target instanceof Node && !shadowHost.contains(event.target)) {
          event.stopPropagation()
        }
      }
      const clear = () => {
        clearTimeout(timer)
        window.removeEventListener("click", swallow, { capture: true })
        window.removeEventListener("pointerup", release, { capture: true })
        window.removeEventListener("pointercancel", clear, { capture: true })
        if (clearReleasedClick === clear) clearReleasedClick = undefined
      }
      const release = () => {
        timer = setTimeout(clear, 0)
      }
      clearReleasedClick = clear
      window.addEventListener("click", swallow, { capture: true, once: true })
      window.addEventListener("pointerup", release, { capture: true, once: true })
      window.addEventListener("pointercancel", clear, { capture: true, once: true })
    },
    { capture: true },
  )

  ;(shadowHost as any).__reactShadowContainerCleanup = () => {
    if (cleaned) return
    cleaned = true
    clearReleasedClick?.()
    cleanupToast()
    reactRoot?.unmount()
    hostBuilder.cleanup()
  }

  mountedHost = shadowHost
  parentEl.appendChild(shadowHost)

  const app = (
    <ShadowWrapperContext value={reactContainer}>
      <SubtitlesProviders adapter={adapter} openBelow={menuBelow}>
        <LocaleBoundary>
          <SubtitlesContainer />
        </LocaleBoundary>
      </SubtitlesProviders>
    </ShadowWrapperContext>
  )

  reactRoot.render(app)
}
