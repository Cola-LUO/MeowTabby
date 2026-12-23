import { atom } from "jotai"
import { z } from "zod"
import { storage } from "#imports"
import { toastManager } from "@/components/ui/base-ui/toast"
import {
  ANALYTICS_ENABLED_STORAGE_KEY,
  DEFAULT_ANALYTICS_ENABLED,
} from "@/utils/constants/analytics"
import { i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import { isStoreUsageStatisticsAvailable, USAGE_STATISTICS_CONSENT } from "@/utils/usage-statistics"
import { logger } from "../logger"
import { storageAdapter } from "./storage-adapter"

const analyticsEnabledSchema = z.boolean()

interface AnalyticsEnabledState {
  value: boolean | undefined
  lastConfirmedValue: boolean | undefined
  revision: number
  latestWriteId: number
  pendingWrites: number
}

const INITIAL_ANALYTICS_ENABLED_STATE: AnalyticsEnabledState = {
  value: undefined,
  lastConfirmedValue: undefined,
  revision: 0,
  latestWriteId: 0,
  pendingWrites: 0,
}

const analyticsEnabledStateAtom = atom<AnalyticsEnabledState>(INITIAL_ANALYTICS_ENABLED_STATE)
const analyticsWriteQueueAtom = atom<Promise<void>>(Promise.resolve())

export const analyticsEnabledAtom = atom(
  (get) => get(analyticsEnabledStateAtom).value,
  (get, set, nextEnabled: boolean) => {
    let writeId = 0
    set(analyticsEnabledStateAtom, (prev) => {
      writeId = prev.latestWriteId + 1
      return {
        ...prev,
        value: nextEnabled,
        revision: prev.revision + 1,
        latestWriteId: writeId,
        pendingWrites: prev.pendingWrites + 1,
      }
    })

    const task = get(analyticsWriteQueueAtom).then(async () => {
      try {
        await storageAdapter.set(ANALYTICS_ENABLED_STORAGE_KEY, nextEnabled, analyticsEnabledSchema)
        set(analyticsEnabledStateAtom, (prev) => ({
          ...prev,
          lastConfirmedValue: nextEnabled,
          revision: prev.revision + 1,
          pendingWrites: Math.max(0, prev.pendingWrites - 1),
        }))
      } catch (error) {
        logger.error("Failed to persist analytics preference:", error)

        let rollbackValue: boolean | undefined
        if (get(analyticsEnabledStateAtom).latestWriteId === writeId) {
          rollbackValue = await storageAdapter
            .get(ANALYTICS_ENABLED_STORAGE_KEY, DEFAULT_ANALYTICS_ENABLED, analyticsEnabledSchema)
            .catch(() => undefined)
        }

        let shouldToast = false
        set(analyticsEnabledStateAtom, (prev) => {
          const isLatest = prev.latestWriteId === writeId
          shouldToast = isLatest
          const nextConfirmed = rollbackValue ?? prev.lastConfirmedValue
          return {
            ...prev,
            value: isLatest ? (nextConfirmed ?? DEFAULT_ANALYTICS_ENABLED) : prev.value,
            lastConfirmedValue: nextConfirmed,
            revision: prev.revision + 1,
            pendingWrites: Math.max(0, prev.pendingWrites - 1),
          }
        })

        if (shouldToast) {
          toastManager.add({
            type: "error",
            title: i18n.t("options.preference.userExperience.analytics.saveFailed"),
          })
        }
      }
    })

    set(
      analyticsWriteQueueAtom,
      task.catch(() => {}),
    )

    return task
  },
)

analyticsEnabledStateAtom.onMount = (setState) => {
  let active = true
  let latestReadId = 0

  const syncFromStorage = (isInitial: boolean) => {
    let capturedRevision = -1
    let hasPendingWrites = false
    setState((prev) => {
      capturedRevision = prev.revision
      hasPendingWrites = prev.pendingWrites > 0
      return prev
    })
    if (hasPendingWrites) return

    const readId = ++latestReadId
    void storageAdapter
      .get(ANALYTICS_ENABLED_STORAGE_KEY, DEFAULT_ANALYTICS_ENABLED, analyticsEnabledSchema)
      .then((value) => {
        if (!active || readId !== latestReadId) return
        setState((prev) => {
          if (prev.pendingWrites > 0 || prev.revision !== capturedRevision) {
            return prev
          }
          return {
            ...prev,
            value,
            lastConfirmedValue: value,
            revision: prev.revision + 1,
          }
        })
      })
      .catch((error) => {
        logger.error("Failed to load analytics preference:", error)
        if (!active || !isInitial || readId !== latestReadId) return
        setState((prev) => {
          if (
            prev.value !== undefined ||
            prev.pendingWrites > 0 ||
            prev.revision !== capturedRevision
          ) {
            return prev
          }
          return {
            ...prev,
            value: DEFAULT_ANALYTICS_ENABLED,
            lastConfirmedValue: DEFAULT_ANALYTICS_ENABLED,
            revision: prev.revision + 1,
          }
        })
      })
  }

  syncFromStorage(true)

  const unwatch = storage.watch<boolean>(`local:${ANALYTICS_ENABLED_STORAGE_KEY}`, (newValue) => {
    if (!active) return
    const nextValue = typeof newValue === "boolean" ? newValue : DEFAULT_ANALYTICS_ENABLED
    setState((prev) => {
      if (prev.pendingWrites > 0) {
        return prev
      }
      return {
        ...prev,
        value: nextValue,
        lastConfirmedValue: nextValue,
        revision: prev.revision + 1,
      }
    })
  })

  const handleVisibilityChange = () => {
    if (document.visibilityState === "visible") {
      syncFromStorage(false)
    }
  }
  document.addEventListener("visibilitychange", handleVisibilityChange)

  return () => {
    active = false
    unwatch()
    document.removeEventListener("visibilitychange", handleVisibilityChange)
  }
}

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
