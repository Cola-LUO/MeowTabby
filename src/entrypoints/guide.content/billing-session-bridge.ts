import type { BillingSession } from "@/utils/billing/types"
import {
  clearBillingSession,
  getBillingSession,
  onBillingSessionChanged,
  setBillingSession,
} from "@/utils/billing/session"
import { sendMessage } from "@/utils/message"

const REQUEST = "meowtabby-support-page"
const RESPONSE = "meowtabby-support-extension"

const ALLOWED_PATHS = new Set([
  "/meowtabby",
  "/meowtabby/login",
  "/meowtabby/change-password",
  "/meowtabby/support",
  "/meowtabby/privacy",
])

function isAllowedAccountPath() {
  const normalized = window.location.pathname.replace(/\/+$/, "") || "/"
  return ALLOWED_PATHS.has(normalized)
}

function isExtensionLoginPage() {
  const normalized = window.location.pathname.replace(/\/+$/, "") || "/"
  return (
    normalized === "/meowtabby/login" &&
    new URLSearchParams(window.location.search).get("from") === "extension"
  )
}

function validSession(value: unknown): value is BillingSession {
  if (!value || typeof value !== "object") return false
  const item = value as Record<string, unknown>
  return (
    typeof item.sessionId === "string" &&
    item.sessionId.length > 0 &&
    typeof item.email === "string" &&
    typeof item.displayName !== "undefined"
  )
}

export function startBillingSessionBridge() {
  const respond = (type: string, requestId: string, session?: BillingSession | null) => {
    if (!isAllowedAccountPath()) return
    const payload =
      type === "changed"
        ? { source: RESPONSE, type }
        : { source: RESPONSE, type, requestId, session: session ?? null }
    window.postMessage(payload, window.location.origin)
  }
  const onMessage = async (event: MessageEvent) => {
    if (
      event.source !== window ||
      event.origin !== window.location.origin ||
      !isAllowedAccountPath()
    )
      return
    const data = event.data
    if (!data || data.source !== REQUEST || typeof data.requestId !== "string" || !data.requestId)
      return
    if (data.type === "get") {
      respond("state", data.requestId, await getBillingSession())
    } else if (data.type === "set" && validSession(data.session)) {
      const session = await setBillingSession(data.session)
      respond("state", data.requestId, session)
      if (data.returnToExtension === true && isExtensionLoginPage()) {
        // 先回应网页再切回设置页，避免跳回失败或较慢时影响「登录成功，请返回拓展页」提示
        void sendMessage("returnToExtensionAfterLogin", undefined).catch(() => {})
      }
    } else if (data.type === "clear") {
      await clearBillingSession()
      respond("state", data.requestId, null)
    }
  }
  window.addEventListener("message", onMessage)
  const unwatch = onBillingSessionChanged(() => respond("changed", ""))
  return () => {
    window.removeEventListener("message", onMessage)
    unwatch()
  }
}
