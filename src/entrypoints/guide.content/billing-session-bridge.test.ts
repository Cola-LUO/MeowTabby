// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://netxmeow.top/meowtabby/support/"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const session = vi.hoisted(() => ({
  getBillingSession: vi.fn<() => Promise<unknown>>(),
  setBillingSession: vi.fn<(value: unknown) => Promise<unknown>>(),
  clearBillingSession: vi.fn<() => Promise<void>>(),
  onBillingSessionChanged: vi.fn<(callback: (value: unknown) => void) => () => void>(),
}))
const messaging = vi.hoisted(() => ({
  sendMessage: vi.fn<(...args: any[]) => Promise<boolean>>(),
}))
vi.mock("@/utils/billing/session", () => session)
vi.mock("@/utils/message", () => messaging)
import { startBillingSessionBridge } from "./billing-session-bridge"

const value = { sessionId: "secret", email: "a@example.com", displayName: null, signedInAt: 1 }
let stop: () => void

beforeEach(() => {
  session.getBillingSession.mockResolvedValue(value)
  session.setBillingSession.mockResolvedValue(value)
  session.clearBillingSession.mockResolvedValue(undefined)
  session.onBillingSessionChanged.mockReturnValue(vi.fn<() => void>())
  messaging.sendMessage.mockResolvedValue(true)
  stop = startBillingSessionBridge()
})
afterEach(() => {
  stop()
  vi.clearAllMocks()
})

describe("billing session bridge", () => {
  it("returns the extension session to the support page", async () => {
    const response = new Promise<MessageEvent>((resolve) => {
      const listener = (event: MessageEvent) => {
        if (event.data?.source === "meowtabby-support-extension") {
          window.removeEventListener("message", listener)
          resolve(event)
        }
      }
      window.addEventListener("message", listener)
    })
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        origin: window.location.origin,
        data: { source: "meowtabby-support-page", type: "get", requestId: "one" },
      }),
    )
    expect((await response).data.session).toEqual(value)
  })

  it("ignores a message from another window", async () => {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: null,
        origin: window.location.origin,
        data: { source: "meowtabby-support-page", type: "clear", requestId: "two" },
      }),
    )
    await Promise.resolve()
    expect(session.clearBillingSession).not.toHaveBeenCalled()
  })

  it("rejects malformed sessions", async () => {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        origin: window.location.origin,
        data: {
          source: "meowtabby-support-page",
          type: "set",
          requestId: "three",
          session: { sessionId: 1 },
        },
      }),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(session.setBillingSession).not.toHaveBeenCalled()
  })

  it("does not respond outside allowed paths and resumes after SPA navigation to an allowed path", async () => {
    window.history.pushState({}, "", "/meowtabby/billingdashboard_9000/")
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        origin: window.location.origin,
        data: { source: "meowtabby-support-page", type: "get", requestId: "four" },
      }),
    )
    await Promise.resolve()
    expect(session.getBillingSession).not.toHaveBeenCalled()

    window.history.pushState({}, "", "/meowtabby/login/")
    const response = new Promise<MessageEvent>((resolve) => {
      const listener = (event: MessageEvent) => {
        if (
          event.data?.source === "meowtabby-support-extension" &&
          event.data?.requestId === "five"
        ) {
          window.removeEventListener("message", listener)
          resolve(event)
        }
      }
      window.addEventListener("message", listener)
    })
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        origin: window.location.origin,
        data: { source: "meowtabby-support-page", type: "get", requestId: "five" },
      }),
    )
    expect((await response).data.session).toEqual(value)
    window.history.pushState({}, "", "/meowtabby/support/")
  })

  it("notifies allowed pages of session changes without broadcasting session credentials", async () => {
    const changeCallback = session.onBillingSessionChanged.mock.calls[0]?.[0]
    expect(changeCallback).toBeTypeOf("function")

    const response = new Promise<MessageEvent>((resolve) => {
      const listener = (event: MessageEvent) => {
        if (
          event.data?.source === "meowtabby-support-extension" &&
          event.data?.type === "changed"
        ) {
          window.removeEventListener("message", listener)
          resolve(event)
        }
      }
      window.addEventListener("message", listener)
    })

    changeCallback!(value)
    const event = await response
    expect(event.data).toEqual({
      source: "meowtabby-support-extension",
      type: "changed",
    })
    expect(event.data.session).toBeUndefined()
  })

  it("asks the background to focus the extension account tab only on extension login pages", async () => {
    window.history.pushState({}, "", "/meowtabby/login/?from=extension")
    const waitForState = (requestId: string) =>
      new Promise<MessageEvent>((resolve) => {
        const listener = (event: MessageEvent) => {
          if (
            event.data?.source === "meowtabby-support-extension" &&
            event.data?.requestId === requestId
          ) {
            window.removeEventListener("message", listener)
            resolve(event)
          }
        }
        window.addEventListener("message", listener)
      })

    const loginResponse = waitForState("ext-login")
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        origin: window.location.origin,
        data: {
          source: "meowtabby-support-page",
          type: "set",
          requestId: "ext-login",
          session: value,
          returnToExtension: true,
        },
      }),
    )
    await loginResponse
    expect(messaging.sendMessage).toHaveBeenCalledWith("returnToExtensionAfterLogin", undefined)

    messaging.sendMessage.mockClear()
    window.history.pushState({}, "", "/meowtabby/login/")
    const webLoginResponse = waitForState("web-login")
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        origin: window.location.origin,
        data: {
          source: "meowtabby-support-page",
          type: "set",
          requestId: "web-login",
          session: value,
          returnToExtension: true,
        },
      }),
    )
    await webLoginResponse
    expect(messaging.sendMessage).not.toHaveBeenCalled()
    window.history.pushState({}, "", "/meowtabby/support/")
  })

  it("clears the extension session from the change-password page", async () => {
    window.history.pushState({}, "", "/meowtabby/change-password/")
    const response = new Promise<MessageEvent>((resolve) => {
      const listener = (event: MessageEvent) => {
        if (
          event.data?.source === "meowtabby-support-extension" &&
          event.data?.requestId === "change-password-clear"
        ) {
          window.removeEventListener("message", listener)
          resolve(event)
        }
      }
      window.addEventListener("message", listener)
    })
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        origin: window.location.origin,
        data: {
          source: "meowtabby-support-page",
          type: "clear",
          requestId: "change-password-clear",
        },
      }),
    )
    expect((await response).data).toEqual({
      source: "meowtabby-support-extension",
      type: "state",
      requestId: "change-password-clear",
      session: null,
    })
    expect(session.clearBillingSession).toHaveBeenCalledTimes(1)
    window.history.pushState({}, "", "/meowtabby/support/")
  })
})
