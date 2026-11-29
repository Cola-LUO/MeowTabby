import type { BillingSession } from "@/utils/billing/types"
import { useEffect, useState } from "react"
import { getBillingSession, onBillingSessionChanged } from "@/utils/billing/session"

export function useBillingSession() {
  const [session, setSession] = useState<BillingSession | null>(null)
  const [sessionLoading, setSessionLoading] = useState(true)

  useEffect(() => {
    let active = true
    void getBillingSession().then((value) => {
      if (!active) return
      setSession((prev) => (prev === value ? prev : value))
      setSessionLoading(false)
    })
    let unwatch: (() => void) | undefined
    try {
      unwatch = onBillingSessionChanged((value) => {
        setSession(value)
      })
    } catch {
      // Ignore if storage.watch is unavailable in partial test mocks
    }
    return () => {
      active = false
      unwatch?.()
    }
  }, [])

  return { session, setSession, sessionLoading }
}
