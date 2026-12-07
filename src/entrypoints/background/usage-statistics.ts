import { browser, storage } from "#imports"
import { env } from "@/env"
import { getRandomUUID } from "@/utils/crypto-polyfill"
import { onMessage } from "@/utils/message"
import { isStoreUsageStatisticsAvailable, USAGE_STATISTICS_CONSENT } from "@/utils/usage-statistics"

const INSTALL_ID = "local:usageStatisticsInstallId"
const PENDING_INSTALL = "local:usageStatisticsPendingInstall"
const EVENTS_PATH = "/v1/extension-events"

export async function markStatisticsInstallation(): Promise<void> {
  await storage.setItem(PENDING_INSTALL, true)
}

export function setupUsageStatistics(): Promise<boolean> {
  // 旧版本的功能事件可能来自尚未刷新的页面。
  onMessage("trackFeatureUsedEvent", () => {})
  const available = isStoreUsageStatisticsAvailable()
  void available
    .then(async (eligible) => {
      // 清掉旧开发版已登记的卸载地址。
      if (!eligible && (await storage.getItem<string>(INSTALL_ID))) {
        await browser.runtime.setUninstallURL("")
        await storage.removeItem(PENDING_INSTALL)
        await storage.removeItem(USAGE_STATISTICS_CONSENT)
        await storage.removeItem(INSTALL_ID)
      }
    })
    .catch(() => {})

  const endpoint = new URL(`${env.WXT_BILLING_API_URL}${EVENTS_PATH}`)
  let consentChange = Promise.resolve()
  let consentGeneration = 0
  let installReport: Promise<void> | undefined
  const inFlight = new Set<AbortController>()

  async function postEvent(
    installId: string,
    eventType: "install" | "translation",
    generation: number,
  ): Promise<boolean> {
    if (generation !== consentGeneration) return false
    const request = new AbortController()
    inFlight.add(request)
    const timeout = setTimeout(() => request.abort(), 8_000)
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json" },
        signal: request.signal,
        body: JSON.stringify({
          release_channel: "store",
          event_type: eventType,
          install_id: installId,
          ...(eventType === "translation" ? { event_id: getRandomUUID() } : {}),
        }),
      })
      return response.ok && generation === consentGeneration
    } catch {
      return false
    } finally {
      clearTimeout(timeout)
      inFlight.delete(request)
    }
  }

  function reportPendingInstallation(installId: string, generation: number): Promise<void> {
    installReport ??= (async () => {
      if (
        (await storage.getItem<boolean>(PENDING_INSTALL)) &&
        (await postEvent(installId, "install", generation))
      ) {
        await storage.removeItem(PENDING_INSTALL)
      }
    })().finally(() => {
      installReport = undefined
    })
    return installReport
  }

  onMessage("setUsageStatisticsConsent", async ({ data: enabled, sender }) => {
    if (sender.url?.split(/[?#]/u)[0] !== browser.runtime.getURL("/options.html")) {
      throw new Error("Usage statistics can only be changed in extension settings")
    }
    if (!(await available)) return
    const generation = ++consentGeneration
    for (const request of inFlight) request.abort()

    const change = consentChange.then(async () => {
      if (!enabled) {
        await storage.setItem(USAGE_STATISTICS_CONSENT, false)
        await browser.runtime.setUninstallURL("")
        return
      }

      const installId = (await storage.getItem<string>(INSTALL_ID)) ?? getRandomUUID()
      await storage.setItem(INSTALL_ID, installId)
      const uninstallUrl = new URL(`${endpoint.href}/uninstalled`)
      uninstallUrl.hash = `store:${installId}`
      await browser.runtime.setUninstallURL(uninstallUrl.href)
      await storage.setItem(USAGE_STATISTICS_CONSENT, true)
      // 首次安装在同意后上报。网络失败时，下次有翻译活动可重试。
      void reportPendingInstallation(installId, generation).catch(() => {})
    })
    consentChange = change.catch(() => {})
    await change
  })

  onMessage("recordTranslationUse", async ({ sender }) => {
    if (sender.tab?.incognito || !(await available)) return
    const generation = consentGeneration
    await consentChange
    if ((await storage.getItem<boolean>(USAGE_STATISTICS_CONSENT)) !== true) return
    const installId = await storage.getItem<string>(INSTALL_ID)
    if (!installId || generation !== consentGeneration) return

    await Promise.all([
      reportPendingInstallation(installId, generation),
      postEvent(installId, "translation", generation),
    ])
  })
  return available
}
