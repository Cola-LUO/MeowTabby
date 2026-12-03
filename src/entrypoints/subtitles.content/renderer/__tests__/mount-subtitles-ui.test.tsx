import type { ReactNode } from "react"
// @vitest-environment jsdom
import type { SubtitlesProvidersAdapter } from "../../universal-adapter"
import { act } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { MEOWTABBY_SUBTITLES_UI_HOST_ID } from "@/utils/constants/subtitles"
import { mountSubtitlesUI } from "../mount-subtitles-ui"

vi.mock("../../ui/subtitles-container", () => ({ SubtitlesContainer: () => null }))
vi.mock("../../ui/subtitles-ui-context", () => ({
  SubtitlesProviders: ({ children }: { children: ReactNode }) => children,
}))
vi.mock("@/utils/i18n/locale-boundary", () => ({
  LocaleBoundary: ({ children }: { children: ReactNode }) => children,
}))
vi.mock("../mount-subtitles-toast", () => ({ mountSubtitlesToast: () => () => {} }))

const options = {
  adapter: {} as SubtitlesProvidersAdapter,
  config: {
    selectors: { playerContainer: "#movie_player", video: "video", nativeSubtitles: ".native" },
  },
}

async function mount() {
  await act(async () => {
    await mountSubtitlesUI(options)
  })
  return document.getElementById(MEOWTABBY_SUBTITLES_UI_HOST_ID)!
}

afterEach(() => {
  act(() => {
    const host = document.getElementById(MEOWTABBY_SUBTITLES_UI_HOST_ID)
    ;(host as any)?.__reactShadowContainerCleanup?.()
  })
  document.body.innerHTML = ""
  vi.restoreAllMocks()
})

describe("字幕播放器界面挂载", () => {
  it("replaces a host left by a previous script instance, even in the same player", async () => {
    document.body.innerHTML = `<div id="movie_player"><div id="${MEOWTABBY_SUBTITLES_UI_HOST_ID}"></div></div>`
    const stale = document.getElementById(MEOWTABBY_SUBTITLES_UI_HOST_ID)!
    const cleanup = vi.fn<() => void>()
    ;(stale as any).__reactShadowContainerCleanup = cleanup

    const host = await mount()

    expect(host).not.toBe(stale)
    expect(cleanup).toHaveBeenCalledOnce()
    expect(stale.isConnected).toBe(false)
    expect(await mount()).toBe(host)
  })

  it("keeps subtitle controls below the native YouTube settings menu", async () => {
    document.body.innerHTML =
      '<div id="movie_player"><div class="ytp-settings-menu" style="z-index:80"></div></div>'

    const host = await mount()
    const menu = document.querySelector<HTMLElement>(".ytp-settings-menu")!

    expect(Number(host.style.zIndex)).toBeLessThan(Number(menu.style.zIndex))
  })

  it("does not send subtitle panel presses to the player", async () => {
    document.body.innerHTML = '<div id="movie_player"></div>'
    const host = await mount()
    const button = document.createElement("button")
    host.shadowRoot!.append(button)
    const player = document.getElementById("movie_player")!
    const pressed = vi.fn<() => void>()
    for (const type of ["click", "mousedown", "pointerdown", "dblclick"]) {
      player.addEventListener(type, pressed)
      button.dispatchEvent(new Event(type, { bubbles: true, composed: true }))
    }

    expect(pressed).not.toHaveBeenCalled()
  })

  it("swallows the player click produced when a panel drag ends outside its host", async () => {
    document.body.innerHTML = '<div id="movie_player"></div>'
    const host = await mount()
    const player = document.getElementById("movie_player")!
    const clicked = vi.fn<() => void>()
    player.addEventListener("click", clicked)

    host.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }))
    player.dispatchEvent(new Event("pointerup", { bubbles: true }))
    player.click()
    expect(clicked).not.toHaveBeenCalled()

    await new Promise((resolve) => setTimeout(resolve, 0))
    player.click()
    expect(clicked).toHaveBeenCalledOnce()
  })
  it("拖动被pointercancel取消后，不吞下一次正常点击", async () => {
    document.body.innerHTML = '<div id="movie_player"></div>'
    const host = await mount()
    const player = document.getElementById("movie_player")!
    const clicked = vi.fn<(...args: any[]) => any>()
    player.addEventListener("click", clicked)
    host.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }))
    window.dispatchEvent(new Event("pointercancel"))
    player.click()
    expect(clicked).toHaveBeenCalledOnce()
  })
})
