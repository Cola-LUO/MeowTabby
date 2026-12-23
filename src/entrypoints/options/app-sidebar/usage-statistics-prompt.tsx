import { useAtom, useAtomValue } from "jotai"
import { useEffect, useId, useRef } from "react"
import { Button } from "@/components/ui/base-ui/button"
import {
  usageStatisticsAvailableAtom,
  usageStatisticsBusyAtom,
  usageStatisticsConsentAtom,
} from "@/utils/atoms/analytics"
import { i18n } from "@/utils/i18n"

export function UsageStatisticsPrompt() {
  const [consent, setConsent] = useAtom(usageStatisticsConsentAtom)
  const available = useAtomValue(usageStatisticsAvailableAtom)
  const busy = useAtomValue(usageStatisticsBusyAtom)
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const noticeId = useId()
  const open = available && consent === null

  useEffect(() => {
    if (!open || busy) return undefined

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button > 0) return
      const dialog = dialogRef.current
      if (!dialog) return
      if (event.target instanceof Node && dialog.contains(event.target)) return
      void setConsent(true)
    }

    document.addEventListener("pointerdown", handlePointerDown, true)
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true)
    }
  }, [busy, open, setConsent])

  if (!open) return null

  const [notice, emphasizedNotice] = i18n
    .t("options.preference.userExperience.analytics.notice")
    .split(/<\/?strong>/)

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-labelledby={titleId}
      aria-describedby={noticeId}
      onKeyDown={(event) => {
        if (event.key === "Escape") void setConsent(false)
      }}
      className="fixed bottom-16 left-3 z-50 flex w-[min(24rem,calc(100vw-1.5rem))] flex-col gap-3 rounded-lg bg-popover p-4 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10"
    >
      <h2 id={titleId} className="font-semibold">
        {i18n.t("options.preference.userExperience.analytics.title")}
      </h2>
      <p id={noticeId} className="leading-relaxed text-muted-foreground">
        {notice}
        <strong>{emphasizedNotice}</strong>
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="outline"
          className="font-bold"
          disabled={busy}
          onClick={() => void setConsent(false)}
        >
          {i18n.t("options.preference.userExperience.analytics.decline")}
        </Button>
        <Button
          className="bg-transparent bg-[linear-gradient(135deg,#FFC44D_0%,#FFA01A_100%)] font-bold text-[#262629] hover:bg-transparent hover:brightness-95"
          disabled={busy}
          onClick={() => void setConsent(true)}
        >
          {i18n.t("options.preference.userExperience.analytics.accept")}
        </Button>
      </div>
    </div>
  )
}
