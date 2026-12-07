import { useAtom, useAtomValue } from "jotai"
import { Switch } from "@/components/ui/base-ui/switch"
import {
  usageStatisticsAvailableAtom,
  usageStatisticsBusyAtom,
  usageStatisticsConsentAtom,
} from "@/utils/atoms/analytics"
import { i18n } from "@/utils/i18n"
import { ConfigItem } from "../../../components/config-item"

export function AnalyticsItem() {
  const [consent, setConsent] = useAtom(usageStatisticsConsentAtom)
  const available = useAtomValue(usageStatisticsAvailableAtom)
  const busy = useAtomValue(usageStatisticsBusyAtom)
  const title = i18n.t("options.preference.userExperience.analytics.title")

  if (!available) return null

  return (
    <ConfigItem
      id="analytics"
      title={title}
      description={i18n
        .t("options.preference.userExperience.analytics.notice")
        .replace(/<\/?strong>/g, "")}
    >
      <Switch
        aria-label={title}
        checked={consent === true}
        disabled={busy || consent === undefined}
        onCheckedChange={(checked) => {
          void setConsent(checked)
        }}
      />
    </ConfigItem>
  )
}
