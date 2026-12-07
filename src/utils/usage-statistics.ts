import { browser } from "#imports"
import { sendMessage } from "@/utils/message"

const STORE_UPDATE_URLS: Readonly<Record<string, string | undefined>> = {
  chrome: "https://clients2.google.com/service/update2/crx",
  edge: "https://edge.microsoft.com/extensionwebstorebase/v1/crx",
}
const storeUpdateUrl = STORE_UPDATE_URLS[import.meta.env.BROWSER]
const storeBuild = import.meta.env.PROD && import.meta.env.WXT_STORE_RELEASE === "true"
export const USAGE_STATISTICS_CONSENT = "local:usageStatisticsConsent"

export async function isStoreUsageStatisticsAvailable(): Promise<boolean> {
  if (!storeBuild || !storeUpdateUrl) return false
  try {
    const { installType, updateUrl } = await browser.management.getSelf()
    return installType === "normal" && updateUrl === storeUpdateUrl
  } catch {
    return false
  }
}

export async function recordTranslationUse(): Promise<void> {
  if (!storeBuild || !storeUpdateUrl) return
  try {
    await sendMessage("recordTranslationUse")
  } catch {
    // 统计不可用时不影响翻译。
  }
}
