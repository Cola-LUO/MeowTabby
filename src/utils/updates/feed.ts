// src/utils/updates/feed.ts
import i18next from "i18next"

export const UPDATES_ORIGIN = "https://netxmeow.top"
export const UPDATES_PAGE_URL = `${UPDATES_ORIGIN}/meowtabby/updates/`
export const UPDATES_FEED_URL = `${UPDATES_ORIGIN}/meowtabby/updates/feed.json`
export const UPDATES_CACHE_KEY = "meowtabby:updates-feed:v1"
export const UPDATES_SEEN_IDS_KEY = "meowtabby:updates-seen-ids:v1"

const MAX_SEEN_UPDATE_IDS = 100
export const MAX_EXTENSION_BANNER_ITEMS = 3

export type UpdateLang = "zh" | "en"

export interface LocalizedText {
  zh?: string
  en?: string
}

export interface UpdateExtensionBannerConfig {
  enabled: boolean
  autoOpen?: boolean
  order?: number
  tag?: LocalizedText
  title?: LocalizedText
  summary?: LocalizedText
  image?: string
  url?: string
}

export interface UpdateFeedItem {
  id: string
  publishedAt?: string
  tag?: LocalizedText
  title: LocalizedText
  summary: LocalizedText
  image?: string
  imageAlt?: LocalizedText
  extensionBanner?: UpdateExtensionBannerConfig
}

export interface UpdatesFeed {
  version: number
  pageUrl?: string
  items: UpdateFeedItem[]
}

export interface ExtensionBannerItem {
  id: string
  tag?: string
  title: string
  summary: string
  image?: string
  imageAlt: string
  url: string
  autoOpen: boolean
}

export function resolveUpdateLang(locale?: string): UpdateLang {
  const candidate =
    locale ||
    i18next.language ||
    (typeof navigator !== "undefined" ? navigator.language : "") ||
    "en"
  return candidate.toLowerCase().startsWith("zh") ? "zh" : "en"
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function encodeUpdateFragment(id: string): string | undefined {
  try {
    return encodeURIComponent(id)
  } catch {
    return undefined
  }
}

function sanitizeLocalizedText(value: unknown): LocalizedText | undefined {
  if (!isRecord(value)) return undefined
  const zh = typeof value.zh === "string" ? value.zh : undefined
  const en = typeof value.en === "string" ? value.en : undefined
  if (zh === undefined && en === undefined) return undefined
  return {
    ...(zh !== undefined ? { zh } : {}),
    ...(en !== undefined ? { en } : {}),
  }
}

function sanitizeExtensionBannerConfig(value: unknown): UpdateExtensionBannerConfig | undefined {
  if (!isRecord(value)) return undefined
  return {
    enabled: Boolean(value.enabled),
    ...(typeof value.autoOpen === "boolean" ? { autoOpen: value.autoOpen } : {}),
    ...(typeof value.order === "number" && Number.isFinite(value.order)
      ? { order: value.order }
      : {}),
    ...(sanitizeLocalizedText(value.tag) ? { tag: sanitizeLocalizedText(value.tag) } : {}),
    ...(sanitizeLocalizedText(value.title) ? { title: sanitizeLocalizedText(value.title) } : {}),
    ...(sanitizeLocalizedText(value.summary)
      ? { summary: sanitizeLocalizedText(value.summary) }
      : {}),
    ...(typeof value.image === "string" ? { image: value.image } : {}),
    ...(typeof value.url === "string" ? { url: value.url } : {}),
  }
}

function sanitizeUpdatesFeed(raw: unknown): UpdatesFeed | null {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    return null
  }

  const items: UpdateFeedItem[] = []
  for (const entry of raw.items) {
    if (!isRecord(entry) || typeof entry.id !== "string") continue
    const id = entry.id.trim()
    if (!id || encodeUpdateFragment(id) === undefined) continue

    const extensionBanner = sanitizeExtensionBannerConfig(entry.extensionBanner)
    items.push({
      id,
      ...(typeof entry.publishedAt === "string" ? { publishedAt: entry.publishedAt } : {}),
      ...(sanitizeLocalizedText(entry.tag) ? { tag: sanitizeLocalizedText(entry.tag) } : {}),
      title: sanitizeLocalizedText(entry.title) ?? {},
      summary: sanitizeLocalizedText(entry.summary) ?? {},
      ...(typeof entry.image === "string" ? { image: entry.image } : {}),
      ...(sanitizeLocalizedText(entry.imageAlt)
        ? { imageAlt: sanitizeLocalizedText(entry.imageAlt) }
        : {}),
      ...(extensionBanner ? { extensionBanner } : {}),
    })
  }

  return {
    version: typeof raw.version === "number" && Number.isFinite(raw.version) ? raw.version : 1,
    ...(typeof raw.pageUrl === "string" ? { pageUrl: raw.pageUrl } : {}),
    items,
  }
}

function pickLocalizedText(text: LocalizedText | undefined, lang: UpdateLang): string {
  if (!isRecord(text)) return ""
  const preferred = lang === "zh" ? text.zh : text.en
  const fallback = lang === "zh" ? text.en : text.zh
  const candidate =
    typeof preferred === "string" && preferred.trim()
      ? preferred
      : typeof fallback === "string"
        ? fallback
        : ""
  return candidate.trim()
}

export function resolveUpdateUrl(
  rawUrl: string | undefined,
  base = UPDATES_ORIGIN,
): string | undefined {
  if (typeof rawUrl !== "string") return undefined
  const trimmed = rawUrl.trim()
  if (!trimmed) return undefined
  try {
    const resolved = new URL(trimmed, base)
    if (resolved.protocol !== "https:" && resolved.protocol !== "http:") {
      return undefined
    }
    return resolved.toString()
  } catch {
    return undefined
  }
}

export function extractExtensionBannerItems(
  feed: UpdatesFeed | null | undefined,
  lang: UpdateLang,
): ExtensionBannerItem[] {
  if (!feed || !Array.isArray(feed.items)) {
    return []
  }
  const pageUrl = resolveUpdateUrl(feed.pageUrl) ?? UPDATES_PAGE_URL

  return feed.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) =>
      Boolean(
        typeof item?.id === "string" &&
        item.id.trim() &&
        encodeUpdateFragment(item.id.trim()) !== undefined &&
        isRecord(item.extensionBanner) &&
        item.extensionBanner.enabled,
      ),
    )
    .sort((a, b) => {
      const rawOrderA = a.item.extensionBanner?.order
      const rawOrderB = b.item.extensionBanner?.order
      const orderA =
        typeof rawOrderA === "number" && Number.isFinite(rawOrderA)
          ? rawOrderA
          : Number.MAX_SAFE_INTEGER
      const orderB =
        typeof rawOrderB === "number" && Number.isFinite(rawOrderB)
          ? rawOrderB
          : Number.MAX_SAFE_INTEGER
      return orderA === orderB ? a.index - b.index : orderA - orderB
    })
    .map(({ item }) => {
      const id = item.id.trim()
      const banner = item.extensionBanner
      const tag = pickLocalizedText(banner?.tag ?? item.tag, lang) || undefined
      const title = pickLocalizedText(banner?.title ?? item.title, lang)
      const summary = pickLocalizedText(banner?.summary ?? item.summary, lang)
      const image = resolveUpdateUrl(banner?.image ?? item.image)
      const imageAlt = pickLocalizedText(item.imageAlt ?? item.title, lang) || title || "MeowTabby"
      const customUrl = resolveUpdateUrl(banner?.url)
      const encodedId = encodeUpdateFragment(id)
      const url = customUrl ?? (encodedId ? `${pageUrl}#${encodedId}` : pageUrl)

      return {
        id,
        tag,
        title,
        summary,
        image,
        imageAlt,
        url,
        autoOpen: banner?.autoOpen === true,
      }
    })
    .filter((entry) => Boolean(entry.title || entry.summary))
    .slice(0, MAX_EXTENSION_BANNER_ITEMS)
}

export function readCachedUpdatesFeed(): UpdatesFeed | null {
  try {
    if (typeof localStorage === "undefined") return null
    const raw = localStorage.getItem(UPDATES_CACHE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return sanitizeUpdatesFeed(parsed)
  } catch {
    return null
  }
}

export function writeCachedUpdatesFeed(feed: UpdatesFeed): void {
  try {
    if (typeof localStorage === "undefined") return
    localStorage.setItem(UPDATES_CACHE_KEY, JSON.stringify(feed))
  } catch {
    // Ignore storage quota or restricted context errors
  }
}

function normalizeSeenIds(ids: readonly unknown[]): string[] {
  const deduplicated: string[] = []
  const seen = new Set<string>()
  for (let i = ids.length - 1; i >= 0; i--) {
    const entry = ids[i]
    if (typeof entry !== "string") continue
    const trimmed = entry.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    deduplicated.push(trimmed)
  }
  deduplicated.reverse()
  return deduplicated.slice(-MAX_SEEN_UPDATE_IDS)
}

export function readSeenUpdateIds(): string[] {
  try {
    if (typeof localStorage === "undefined") return []
    const raw = localStorage.getItem(UPDATES_SEEN_IDS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return normalizeSeenIds(parsed)
  } catch {
    return []
  }
}

export function writeSeenUpdateIds(ids: readonly string[]): string[] {
  const normalized = normalizeSeenIds(ids)
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(UPDATES_SEEN_IDS_KEY, JSON.stringify(normalized))
    }
  } catch {
    // Ignore storage quota or restricted context errors
  }
  return normalized
}

export function markUpdateIdsSeen(ids: readonly string[]): string[] {
  if (ids.length === 0) return readSeenUpdateIds()
  return writeSeenUpdateIds([...readSeenUpdateIds(), ...ids])
}

export async function fetchUpdatesFeed(signal?: AbortSignal): Promise<UpdatesFeed | null> {
  try {
    const response = await fetch(UPDATES_FEED_URL, {
      cache: "no-cache",
      signal,
    })
    if (!response.ok) return null
    const parsed: unknown = await response.json()
    const sanitized = sanitizeUpdatesFeed(parsed)
    if (!sanitized) return null
    writeCachedUpdatesFeed(sanitized)
    return sanitized
  } catch {
    return null
  }
}
