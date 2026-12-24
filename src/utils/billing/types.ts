// src/utils/billing/types.ts

/** billing-backend 功能标签（规格 §3.2，服务端只存储不解析）。 */
export type BillingFeature =
  | "pageTranslation"
  | "selectionTranslation"
  | "inputTranslation"
  | "videoSubtitles"
  | "videoSubtitlesSegmentation"
  | "languageDetection"
  | "summarization"
  | "customAction"
  | "noteSuggestion"
  | "web-pdf-trans"

export interface BillingSession {
  sessionId: string
  email: string
  displayName: string | null
  signedInAt: number
}

/** 背景托管 AI 可用性判定（替代 readfrog hostedAi.status）。 */
export interface BillingHostedStatus {
  authenticated: boolean
  /** /me 的元字符串（4 位小数，如 "12.3400"）；null = 未知 */
  balanceYuan: string | null
  email: string | null
}

/**
 * 后端只有一个模型，缓存身份固定。后端换模型时手动升版本，
 * 让既有翻译缓存整体失效重算。
 */
export const BILLING_MODEL_REVISION = "billing-v1"

export type BillingYuan = string | number

export interface BillingActiveGift {
  grant_id: string
  amount: BillingYuan
  remaining: BillingYuan
  expires_at: string | null
}

export interface BillingRecentCall {
  id: number
  timestamp: string
  ok: boolean
  total_tokens: number
  cache_hit: number
  cache_miss: number
  latency_ms: number
  cost: string
  cash_cost?: BillingYuan
  permanent_gift_cost?: BillingYuan
  expiring_gift_cost?: BillingYuan
  error: string | null
}

export interface BillingMe {
  user_id: string
  email: string
  display_name: string | null
  email_verified: boolean
  /** 总余额（元）= 用户充值余额 + 赠送余额（含永久与限时未过期），可能为负 */
  balance: string
  /** 用户充值余额（元），不含赠送；可能为负 */
  cash_balance?: BillingYuan
  /** 是否欠费（cash_balance < 0） */
  has_debt?: boolean
  /** 赠送总余额（元）= 永久 + 限时未过期 */
  gift_balance?: BillingYuan
  permanent_gift_balance?: BillingYuan
  expiring_gift_balance?: BillingYuan
  /** 30 日内即将过期的限时赠送余额（元） */
  gift_expiring_30d?: BillingYuan
  active_gifts?: BillingActiveGift[]
  total_recharged: string
  total_spent: string
  total_tokens: number
  recent_calls: BillingRecentCall[]
}

export interface BillingLoginResult {
  session_id: string
  user_id: string
  expires_in_days: number
}
