// @vitest-environment jsdom
import type { ReactNode } from "react"
import { act } from "@testing-library/react"
import { createPortal } from "react-dom"
import { afterEach, describe, expect, it, vi } from "vitest"
import { mountSubtitlesToast } from "../mount-subtitles-toast"

vi.mock("@/components/ui/base-ui/toast", () => ({
  ToastProvider: ({ portalProps }: { portalProps: { container: HTMLElement | ShadowRoot } }) =>
    createPortal("Toast" as ReactNode, portalProps.container),
}))

const HOST_ID = "meowtabby-subtitles-toast-host"
let cleanup: (() => void) | undefined

afterEach(() => {
  act(() => cleanup?.())
  cleanup = undefined
  document.body.innerHTML = ""
})

describe("字幕角落提示挂载", () => {
  it("replaces a toast surface left by a previous script instance", async () => {
    const stale = document.createElement("div")
    stale.id = HOST_ID
    const staleCleanup = vi.fn<() => void>()
    ;(stale as any).__cleanup = staleCleanup
    document.body.append(stale)

    await act(async () => {
      cleanup = mountSubtitlesToast()
    })

    expect(staleCleanup).toHaveBeenCalledOnce()
    expect(document.getElementById(HOST_ID)).not.toBe(stale)
    expect(stale.isConnected).toBe(false)
  })

  it("renders its portal inside the element carrying the subtitle dark theme", async () => {
    await act(async () => {
      cleanup = mountSubtitlesToast()
    })
    const host = document.getElementById(HOST_ID)!
    const dark = host.shadowRoot!.querySelector(".dark")!

    expect(dark.textContent).toContain("Toast")
    expect(mountSubtitlesToast()).toBe(cleanup)
  })
})
