import { atom } from "jotai"
import { storage } from "#imports"
import { toastManager } from "@/components/ui/base-ui/toast"
import { i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import { isStoreUsageStatisticsAvailable, USAGE_STATISTICS_CONSENT } from "@/utils/usage-statistics"

const consentValueAtom = atom<boolean | null | undefined>(undefined)

consentValueAtom.onMount = (set) => {
  const unwatch = storage.watch<boolean>(USAGE_STATISTICS_CONSENT, set)
  void storage
    .getItem<boolean>(USAGE_STATISTICS_CONSENT)
    .then(set)
    .catch(() => {})
  return unwatch
}

const availabilityValueAtom = atom<boolean | undefined>(undefined)
availabilityValueAtom.onMount = (set) => {
  void isStoreUsageStatisticsAvailable()
    .then(set)
    .catch(() => set(false))
}

export const usageStatisticsBusyAtom = atom(false)
export const usageStatisticsAvailableAtom = atom((get) => get(availabilityValueAtom) === true)

export type UsageStatisticsPromptStatus = "loading" | "open" | "closed"

export const usageStatisticsPromptStatusAtom = atom<UsageStatisticsPromptStatus>((get) => {
  const available = get(availabilityValueAtom)
  if (available === undefined) return "loading"
  if (!available) return "closed"
  const consent = get(consentValueAtom)
  if (consent === undefined) return "loading"
  return consent === null ? "open" : "closed"
})

export const usageStatisticsConsentAtom = atom(
  (get) => get(consentValueAtom),
  async (get, set, enabled: boolean) => {
    if (get(usageStatisticsBusyAtom)) return
    set(usageStatisticsBusyAtom, true)
    try {
      await sendMessage("setUsageStatisticsConsent", enabled)
      set(consentValueAtom, enabled)
    } catch {
      toastManager.add({
        type: "error",
        title: i18n.t("options.preference.userExperience.analytics.saveFailed"),
      })
    } finally {
      set(usageStatisticsBusyAtom, false)
    }
  },
)
