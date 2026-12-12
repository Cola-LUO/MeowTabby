import type { BillingSession } from "@/utils/billing/types"
import { IconArrowUpRight } from "@tabler/icons-react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useState } from "react"
import meowLogo from "@/assets/icons/meowtabby.png?url&no-inline"
import { Button, buttonVariants } from "@/components/ui/base-ui/button"
import { Input } from "@/components/ui/base-ui/input"
import { Label } from "@/components/ui/base-ui/label"
import { useBillingSession } from "@/hooks/use-billing-session"
import { formatBalanceAsPoints } from "@/utils/billing/points"
import {
  billingForgotPassword,
  billingLogin,
  billingLogout,
  billingMe,
  billingResetPassword,
} from "@/utils/billing/rest"
import { clearBillingSession, setBillingSession } from "@/utils/billing/session"
import { BILLING_LOGIN_URL } from "@/utils/billing/website"
import { i18n } from "@/utils/i18n"
import { logger } from "@/utils/logger"
import { cn } from "@/utils/styles/utils"
import { ConfigSection } from "../../components/config-section"
import { PageLayout } from "../../components/page-layout"

function ErrorText({ message }: { message: string | null }) {
  if (!message) return null
  return <p className="text-sm text-destructive">{message}</p>
}

function ChangePasswordForm({
  email,
  displayName,
  onDone,
  onCancel,
}: {
  email: string
  displayName: string | null
  onDone: () => void
  onCancel: () => void
}) {
  const [code, setCode] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [codeSent, setCodeSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const sendCode = useMutation({
    mutationFn: () => billingForgotPassword(email),
    onSuccess: () => {
      setCodeSent(true)
      setError(null)
    },
    onError: (err: Error) => setError(err.message),
  })

  // /reset-password 成功会吊销该用户全部旧会话（含当前会话）：改完立即用新密码重登刷新本地会话
  const change = useMutation({
    mutationFn: async () => {
      await billingResetPassword({ email, code, newPassword })
      const result = await billingLogin({ email, password: newPassword })
      return setBillingSession({ sessionId: result.session_id, email, displayName })
    },
    onSuccess: onDone,
    onError: (err: Error) => setError(err.message),
  })

  return (
    <form
      className="grid max-w-sm gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        setError(null)
        if (newPassword !== confirmPassword) {
          setError(i18n.t("billing.errors.passwordMismatch"))
          return
        }
        change.mutate()
      }}
    >
      <p className="text-sm text-muted-foreground">
        {i18n.t("billing.changePassword.description", [email])}
      </p>
      {codeSent && (
        <p className="text-sm text-muted-foreground">{i18n.t("billing.reset.codeSent", [email])}</p>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="billing-changepw-code">{i18n.t("billing.changePassword.code")}</Label>
        <div className="flex gap-2">
          <Input
            id="billing-changepw-code"
            className="min-w-0 flex-1"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
            required
          />
          <Button
            type="button"
            variant="outline"
            disabled={sendCode.isPending}
            onClick={() => sendCode.mutate()}
          >
            {i18n.t(codeSent ? "billing.reset.resend" : "billing.reset.sendCode")}
          </Button>
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="billing-changepw-password">
          {i18n.t("billing.changePassword.newPassword")}
        </Label>
        <Input
          id="billing-changepw-password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          required
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="billing-changepw-password-confirm">
          {i18n.t("billing.changePassword.confirmPassword")}
        </Label>
        <Input
          id="billing-changepw-password-confirm"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          required
        />
      </div>
      <ErrorText message={error} />
      <Button type="submit" disabled={change.isPending || code.length !== 6}>
        {i18n.t("billing.changePassword.submit")}
      </Button>
      <button
        type="button"
        className="cursor-pointer text-left text-sm text-primary"
        onClick={onCancel}
      >
        {i18n.t("billing.changePassword.cancel")}
      </button>
    </form>
  )
}

function AccountOverview({ session }: { session: BillingSession }) {
  const meQuery = useQuery({
    queryKey: ["billing", "me", session.sessionId],
    queryFn: () => billingMe(session.sessionId),
    retry: false,
    staleTime: 60_000,
  })

  const [changingPassword, setChangingPassword] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const logout = useMutation({
    mutationFn: async () => {
      try {
        await billingLogout(session.sessionId)
      } catch (error) {
        logger.warn("[billing] logout request failed, clearing local session anyway:", error)
      }
      await clearBillingSession()
    },
    meta: { errorDescription: i18n.t("account.logoutError") },
  })

  return (
    <ConfigSection id="billing-account-overview" title={i18n.t("billing.account.title")}>
      <div className="grid max-w-sm gap-2 text-sm">
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">{i18n.t("billing.login.email")}</span>
          <span>{meQuery.data?.email ?? session.email}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">{i18n.t("billing.account.balance")}</span>
          <span className="font-medium">
            {meQuery.isPending ? "…" : (meQuery.data?.balance ?? "—")}
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-muted-foreground">{i18n.t("billing.account.points")}</span>
          <span className="font-medium">
            {meQuery.isPending ? "…" : (formatBalanceAsPoints(meQuery.data?.balance) ?? "—")}
          </span>
        </div>
      </div>
      {changingPassword ? (
        <ChangePasswordForm
          email={meQuery.data?.email ?? session.email}
          displayName={session.displayName}
          onDone={() => {
            setChangingPassword(false)
            setNotice(i18n.t("billing.changePassword.success"))
          }}
          onCancel={() => {
            setChangingPassword(false)
            setNotice(null)
          }}
        />
      ) : (
        <div className="grid max-w-sm gap-3">
          {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
          <p className="text-sm text-muted-foreground">{i18n.t("billing.account.rechargeGuide")}</p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setNotice(null)
                setChangingPassword(true)
              }}
            >
              {i18n.t("billing.account.changePassword")}
            </Button>
            <Button variant="outline" disabled={logout.isPending} onClick={() => logout.mutate()}>
              {i18n.t("account.logout")}
            </Button>
          </div>
        </div>
      )}
    </ConfigSection>
  )
}

export function AccountPage() {
  const { session, sessionLoading } = useBillingSession()

  if (sessionLoading) {
    return null
  }

  const accountTitle = i18n.t(session ? "billing.account.infoTitle" : "options.account.title")

  return (
    <PageLayout
      title={
        <span className="flex flex-wrap items-center justify-between gap-4">
          <span>{accountTitle}</span>
          <a
            className="group inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1.5 text-xs leading-4 font-medium text-foreground shadow-xs transition-all hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:bg-accent/80"
            href="https://netxmeow.top/meowtabby/"
            target="_blank"
            rel="noopener noreferrer"
          >
            <img src={meowLogo} alt="" className="size-4 shrink-0" />
            <span>{i18n.t("popup.more.projectWebsite")}</span>
            <IconArrowUpRight
              aria-hidden="true"
              className="size-3.5 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
            />
          </a>
        </span>
      }
      description={
        <span className="whitespace-pre-line">{i18n.t("options.account.description")}</span>
      }
    >
      {session ? (
        <AccountOverview session={session} />
      ) : (
        <div>
          <a
            className={cn(buttonVariants(), "bg-[#A67127] text-white hover:bg-[#A67127]/90")}
            href={BILLING_LOGIN_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            {i18n.t("account.login")}
            <IconArrowUpRight aria-hidden="true" />
          </a>
        </div>
      )}
    </PageLayout>
  )
}
