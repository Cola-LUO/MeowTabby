import { i18n } from "@/utils/i18n"
import { ConfigSection } from "../../../components/config-section"
import { AnalyticsItem } from "./analytics"
import { BetaExperienceItem } from "./beta-experience"
import { FeatureAnalyticsItem } from "./feature-analytics"

export function UserExperienceSection() {
  return (
    <ConfigSection title={i18n.t("options.preference.userExperience.title")}>
      <BetaExperienceItem />
      <FeatureAnalyticsItem />
      <AnalyticsItem />
    </ConfigSection>
  )
}
