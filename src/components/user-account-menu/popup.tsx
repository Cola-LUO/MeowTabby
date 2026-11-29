import { match } from "ts-pattern"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/base-ui/dropdown-menu"
import { i18n } from "@/utils/i18n"
import {
  ACCOUNT_STATE,
  AccountAvatar,
  AccountDetails,
  LogoutMenuItem,
  RechargeMenuItem,
  useUserAccountMenu,
} from "./shared"

function formatPopupCompactPoints(points: string | undefined): string | undefined {
  if (points === undefined) return undefined
  const n = Number(points)
  if (!Number.isFinite(n) || n < 0) return points
  if (n > 10_000_000) return "10M+"
  if (n === 10_000_000) return "10M"
  if (n >= 1_000_000) {
    return `${(Math.floor(n / 100_000) / 10).toFixed(1)}M`
  }
  if (n >= 100_000) {
    return `${Math.floor(n / 1000)}K`
  }
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
}

function PopupAccountDropdownContent({
  account,
}: {
  account: ReturnType<typeof useUserAccountMenu>
}) {
  return (
    <DropdownMenuContent align="end" side="bottom" className="min-w-56">
      <AccountDetails account={account} />
      <DropdownMenuSeparator />
      <RechargeMenuItem account={account} />
      <DropdownMenuSeparator />
      <LogoutMenuItem account={account} />
    </DropdownMenuContent>
  )
}

export function UserAccountMenuPopup() {
  const account = useUserAccountMenu()
  const { displayName } = account
  const compactPoints = formatPopupCompactPoints(account.points)

  const avatar = <AccountAvatar account={account} />

  return match(account.state)
    .with(ACCOUNT_STATE.LOADING, () => (
      <div className="flex h-8 items-center gap-1.5 rounded-full border border-black/8 bg-white pr-2 pl-1 dark:border-white/10 dark:bg-[#222226]">
        {avatar}
      </div>
    ))
    .with(ACCOUNT_STATE.GUEST, () => (
      <div className="flex h-8 min-w-0 items-center gap-1.5 rounded-full border border-black/8 bg-white pr-1 pl-1 dark:border-white/10 dark:bg-[#222226]">
        {avatar}
        <span className="truncate text-[12.5px] font-medium text-[#262629] dark:text-[#ececee]">
          {displayName}
        </span>
        <button
          type="button"
          onClick={account.openAccountSettings}
          className="h-6 shrink-0 cursor-pointer rounded-full border border-black/12 bg-white px-2.5 text-[11.5px] font-medium text-[#262629] hover:bg-neutral-100 dark:border-white/14 dark:bg-[#222226] dark:text-[#ececee] dark:hover:bg-neutral-800"
        >
          {i18n.t("account.login")}
        </button>
      </div>
    ))
    .with(ACCOUNT_STATE.AUTHED, () => (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className="flex h-8 min-w-0 cursor-pointer items-center gap-1.5 rounded-full border border-black/8 bg-white pr-2.5 pl-1 text-[#262629] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:border-white/10 dark:bg-[#222226] dark:text-[#ececee]"
            />
          }
        >
          {avatar}
          <span className="flex min-w-0 items-center gap-1.5 text-[12.5px]">
            <span className="truncate font-medium">{account.displayName}</span>
            {compactPoints !== undefined && (
              <span className="shrink-0 rounded-full bg-neutral-100 px-1.5 py-0.5 text-[11px] font-medium tabular-nums dark:bg-neutral-800">
                {compactPoints}
              </span>
            )}
          </span>
        </DropdownMenuTrigger>
        <PopupAccountDropdownContent account={account} />
      </DropdownMenu>
    ))
    .exhaustive()
}
