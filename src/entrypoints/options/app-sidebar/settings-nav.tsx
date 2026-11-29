import { Icon } from "@iconify/react"
import { Link, useLocation } from "react-router"
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/base-ui/sidebar"
import { useBillingSession } from "@/hooks/use-billing-session"
import { i18n } from "@/utils/i18n"
import { FeatureSettingsNav } from "./feature-settings-nav"

export function SettingsNav() {
  const { pathname } = useLocation()
  const { session } = useBillingSession()
  const accountTitle = i18n.t(session ? "billing.account.infoTitle" : "options.account.title")

  return (
    <SidebarGroup>
      <SidebarGroupLabel>{i18n.t("options.sidebar.settings")}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              render={<Link to="/account" />}
              isActive={pathname === "/account"}
              tooltip={accountTitle}
            >
              <Icon icon="tabler:user" />
              <span>{accountTitle}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              render={<Link to="/api-providers" />}
              isActive={pathname === "/api-providers" || pathname === "/"}
              tooltip={i18n.t("options.apiProviders.title")}
            >
              <Icon icon="tabler:api" />
              <span>{i18n.t("options.apiProviders.title")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton
              render={<Link to="/model-selection" />}
              isActive={pathname === "/model-selection"}
              tooltip={i18n.t("options.modelSelection.title")}
            >
              <Icon icon="tabler:brain" />
              <span>{i18n.t("options.modelSelection.title")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton
              render={<Link to="/preference" />}
              isActive={pathname.startsWith("/preference")}
              tooltip={i18n.t("options.preference.title")}
            >
              <Icon icon="tabler:adjustments-horizontal" />
              <span>{i18n.t("options.preference.title")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <FeatureSettingsNav />
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
