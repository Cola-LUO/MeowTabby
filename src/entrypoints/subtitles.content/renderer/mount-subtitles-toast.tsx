import ReactDOM from "react-dom/client"
import themeCSS from "@/assets/styles/theme.css?inline"
import { ToastProvider } from "@/components/ui/base-ui/toast"
import { NOTRANSLATE_CLASS, REACT_SHADOW_HOST_CLASS } from "@/utils/constants/dom-labels"
import { SUBTITLES_THEME } from "@/utils/constants/subtitles"
import { ShadowHostBuilder } from "@/utils/react-shadow-host/shadow-host-builder"
import { applyTheme } from "@/utils/theme"

const SUBTITLES_TOAST_HOST_ID = "meowtabby-subtitles-toast-host"

let mountedHost: HTMLElement | null = null
let mountedCleanup: (() => void) | null = null

export function unmountSubtitlesToast(): void {
  if (mountedCleanup) {
    mountedCleanup()
    return
  }
  const stale = document.getElementById(SUBTITLES_TOAST_HOST_ID)
  ;(stale as any)?.__cleanup?.()
  stale?.remove()
}

export function mountSubtitlesToast(): () => void {
  if (mountedHost?.isConnected && mountedCleanup) return mountedCleanup
  unmountSubtitlesToast()

  const target = document.body ?? document.documentElement
  const shadowHost = document.createElement("div")
  shadowHost.id = SUBTITLES_TOAST_HOST_ID
  shadowHost.classList.add(REACT_SHADOW_HOST_CLASS)

  const shadowRoot = shadowHost.attachShadow({ mode: "open" })
  const hostBuilder = new ShadowHostBuilder(shadowRoot, {
    position: "block",
    cssContent: [themeCSS],
    inheritStyles: false,
  })
  const reactContainer = hostBuilder.build()
  applyTheme(reactContainer, SUBTITLES_THEME)

  const reactRoot = ReactDOM.createRoot(reactContainer)
  reactRoot.render(
    <div className={NOTRANSLATE_CLASS}>
      <ToastProvider portalProps={{ container: reactContainer }} />
    </div>,
  )

  target.appendChild(shadowHost)

  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    if (mountedHost === shadowHost) {
      mountedHost = null
      mountedCleanup = null
    }
    reactRoot.unmount()
    hostBuilder.cleanup()
    shadowHost.remove()
  }
  ;(shadowHost as any).__cleanup = cleanup
  mountedHost = shadowHost
  mountedCleanup = cleanup
  return cleanup
}
