import { useAtom } from "jotai"
import { HelpTooltip } from "@/components/help-tooltip"
import { Switch } from "@/components/ui/base-ui/switch"
import { analyticsEnabledAtom } from "@/utils/atoms/analytics"
import { i18n } from "@/utils/i18n"
import { ConfigItem } from "../../../components/config-item"

export function FeatureAnalyticsItem() {
  const [analyticsEnabled, setAnalyticsEnabled] = useAtom(analyticsEnabledAtom)
  const title = i18n.t("options.preference.userExperience.featureAnalytics.title")

  return (
    <ConfigItem
      id="feature-analytics"
      title={
        <span className="flex items-center gap-1.5">
          {title}
          <HelpTooltip contentClassName="max-w-80">
            {i18n.t("options.preference.userExperience.featureAnalytics.tooltip")}
          </HelpTooltip>
        </span>
      }
      description={i18n.t("options.preference.userExperience.featureAnalytics.description")}
    >
      <Switch
        aria-label={title}
        checked={analyticsEnabled === true}
        disabled={analyticsEnabled === undefined}
        onCheckedChange={(checked) => {
          void setAnalyticsEnabled(checked)
        }}
      />
    </ConfigItem>
  )
}
