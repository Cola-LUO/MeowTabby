// @vitest-environment jsdom
// src/utils/updates/__tests__/feed.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  extractExtensionBannerItems,
  fetchUpdatesFeed,
  markUpdateIdsSeen,
  MAX_EXTENSION_BANNER_ITEMS,
  readCachedUpdatesFeed,
  readSeenUpdateIds,
  resolveUpdateLang,
  resolveUpdateUrl,
  UPDATES_CACHE_KEY,
  UPDATES_PAGE_URL,
  UPDATES_SEEN_IDS_KEY,
  writeSeenUpdateIds,
} from "../feed"

describe("updates feed utilities", () => {
  beforeEach(() => {
    localStorage.removeItem(UPDATES_CACHE_KEY)
    localStorage.removeItem(UPDATES_SEEN_IDS_KEY)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.removeItem(UPDATES_CACHE_KEY)
    localStorage.removeItem(UPDATES_SEEN_IDS_KEY)
  })
  it("resolves zh and en locales", () => {
    expect(resolveUpdateLang("zh-CN")).toBe("zh")
    expect(resolveUpdateLang("zh_TW")).toBe("zh")
    expect(resolveUpdateLang("en-US")).toBe("en")
    expect(resolveUpdateLang("ja")).toBe("en")
  })

  it("resolves relative paths against netxmeow.top and blocks unsafe protocols", () => {
    expect(resolveUpdateUrl("/meowtabby/updates/banner.svg")).toBe(
      "https://netxmeow.top/meowtabby/updates/banner.svg",
    )
    expect(resolveUpdateUrl("https://netxmeow.top/meowtabby/updates/")).toBe(
      "https://netxmeow.top/meowtabby/updates/",
    )
    expect(resolveUpdateUrl("javascript:alert(1)")).toBeUndefined()
  })

  it("filters enabled extensionBanner items, sorts by order, and supports overrides", () => {
    const feed = {
      version: 1,
      pageUrl: UPDATES_PAGE_URL,
      items: [
        {
          id: "hidden-post",
          title: { zh: "隐藏", en: "Hidden" },
          summary: { zh: "不展示", en: "Not shown" },
          extensionBanner: { enabled: false },
        },
        {
          id: "second",
          title: { zh: "第二条", en: "Second" },
          summary: { zh: "第二条摘要", en: "Second summary" },
          image: "/meowtabby/updates/second.png",
          extensionBanner: { enabled: true, order: 2 },
        },
        {
          id: "first",
          tag: { zh: "网页标签", en: "Web tag" },
          title: { zh: "第一条完整标题", en: "First full title" },
          summary: { zh: "第一条完整摘要", en: "First full summary" },
          image: "/meowtabby/updates/first.png",
          extensionBanner: {
            enabled: true,
            autoOpen: true,
            order: 1,
            tag: { zh: "收费说明", en: "Billing" },
            title: { zh: "自定义短标题", en: "Custom short title" },
            image: "/meowtabby/updates/first-banner.svg",
          },
        },
      ],
    }

    const zhItems = extractExtensionBannerItems(feed, "zh")
    expect(zhItems).toHaveLength(2)
    expect(zhItems[0]).toEqual({
      id: "first",
      tag: "收费说明",
      title: "自定义短标题",
      summary: "第一条完整摘要",
      image: "https://netxmeow.top/meowtabby/updates/first-banner.svg",
      imageAlt: "第一条完整标题",
      url: "https://netxmeow.top/meowtabby/updates/#first",
      autoOpen: true,
    })
    expect(zhItems[1]).toEqual({
      id: "second",
      tag: undefined,
      title: "第二条",
      summary: "第二条摘要",
      image: "https://netxmeow.top/meowtabby/updates/second.png",
      imageAlt: "第二条",
      url: "https://netxmeow.top/meowtabby/updates/#second",
      autoOpen: false,
    })

    const enItems = extractExtensionBannerItems(feed, "en")
    expect(enItems[0]?.tag).toBe("Billing")
    expect(enItems[0]?.title).toBe("Custom short title")
    expect(enItems[1]?.summary).toBe("Second summary")
  })

  it("reads empty list when seen IDs storage is missing or malformed", () => {
    expect(readSeenUpdateIds()).toEqual([])

    localStorage.setItem(UPDATES_SEEN_IDS_KEY, "{invalid-json")
    expect(readSeenUpdateIds()).toEqual([])

    localStorage.setItem(UPDATES_SEEN_IDS_KEY, JSON.stringify({ id: "not-an-array" }))
    expect(readSeenUpdateIds()).toEqual([])
  })

  it("trims, deduplicates keeping newest order, and caps seen IDs at 100", () => {
    expect(markUpdateIdsSeen([" a ", "b", "a", "", "   "])).toEqual(["b", "a"])
    expect(readSeenUpdateIds()).toEqual(["b", "a"])

    const manyIds = Array.from({ length: 120 }, (_, index) => `id-${index}`)
    const stored = writeSeenUpdateIds(manyIds)
    expect(stored).toHaveLength(100)
    expect(stored[0]).toBe("id-20")
    expect(stored[99]).toBe("id-119")

    const updated = markUpdateIdsSeen(["id-50", "id-120"])
    expect(updated).toHaveLength(100)
    expect(updated[0]).toBe("id-21")
    expect(updated[98]).toBe("id-50")
    expect(updated[99]).toBe("id-120")
  })

  it("caps extracted extension banner items to at most 3 after sorting", () => {
    const feed = {
      version: 1,
      pageUrl: UPDATES_PAGE_URL,
      items: [
        {
          id: "item-4",
          title: { zh: "第四条", en: "Fourth" },
          summary: { zh: "摘要四", en: "Summary 4" },
          extensionBanner: { enabled: true, order: 4 },
        },
        {
          id: "item-2",
          title: { zh: "第二条", en: "Second" },
          summary: { zh: "摘要二", en: "Summary 2" },
          extensionBanner: { enabled: true, order: 2 },
        },
        {
          id: "item-1",
          title: { zh: "第一条", en: "First" },
          summary: { zh: "摘要一", en: "Summary 1" },
          extensionBanner: { enabled: true, order: 1 },
        },
        {
          id: "item-3",
          title: { zh: "第三条", en: "Third" },
          summary: { zh: "摘要三", en: "Summary 3" },
          extensionBanner: { enabled: true, order: 3 },
        },
      ],
    }

    const items = extractExtensionBannerItems(feed, "zh")
    expect(items).toHaveLength(MAX_EXTENSION_BANNER_ITEMS)
    expect(items.map((item) => item.id)).toEqual(["item-1", "item-2", "item-3"])
  })

  it("sanitizes malformed numeric or non-string fields in cached and remote feeds", async () => {
    localStorage.setItem(
      UPDATES_CACHE_KEY,
      JSON.stringify({
        version: 1,
        items: [
          {
            id: 123,
            title: { zh: "无效ID" },
            summary: { zh: "应被跳过" },
            extensionBanner: { enabled: true },
          },
          {
            id: "dirty-tag",
            tag: { zh: 123, en: "Billing" },
            title: { zh: "正常标题" },
            summary: { zh: 456 },
            extensionBanner: { enabled: true, tag: { zh: 789 } },
          },
        ],
      }),
    )

    const cached = readCachedUpdatesFeed()
    expect(cached?.items).toHaveLength(1)
    expect(extractExtensionBannerItems(cached, "zh")).toEqual([
      {
        id: "dirty-tag",
        tag: "Billing",
        title: "正常标题",
        summary: "",
        image: undefined,
        imageAlt: "正常标题",
        url: `${UPDATES_PAGE_URL}#dirty-tag`,
        autoOpen: false,
      },
    ])

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          version: 1,
          items: [
            {
              id: "remote-dirty",
              tag: { zh: 999 },
              title: { zh: "远端标题" },
              summary: { zh: "远端摘要" },
              extensionBanner: { enabled: true, url: 42 },
            },
          ],
        }),
        { status: 200 },
      ),
    )

    const fetched = await fetchUpdatesFeed()
    expect(extractExtensionBannerItems(fetched, "zh")).toEqual([
      {
        id: "remote-dirty",
        tag: undefined,
        title: "远端标题",
        summary: "远端摘要",
        image: undefined,
        imageAlt: "远端标题",
        url: `${UPDATES_PAGE_URL}#remote-dirty`,
        autoOpen: false,
      },
    ])
  })

  it("drops items whose IDs contain lone UTF-16 surrogates from cache, fetch, and extraction", async () => {
    const rawFeedWithBrokenId = {
      version: 1,
      items: [
        {
          id: "broken-\uD83D",
          title: { zh: "坏ID" },
          summary: { zh: "截断emoji" },
          extensionBanner: { enabled: true },
        },
        {
          id: "valid-id",
          title: { zh: "正常ID" },
          summary: { zh: "正常内容" },
          extensionBanner: { enabled: true },
        },
      ],
    }

    expect(extractExtensionBannerItems(rawFeedWithBrokenId, "zh").map((i) => i.id)).toEqual([
      "valid-id",
    ])

    localStorage.setItem(UPDATES_CACHE_KEY, JSON.stringify(rawFeedWithBrokenId))
    expect(readCachedUpdatesFeed()?.items.map((item) => item.id)).toEqual(["valid-id"])

    localStorage.removeItem(UPDATES_CACHE_KEY)
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(rawFeedWithBrokenId), { status: 200 }),
    )

    const fetched = await fetchUpdatesFeed()
    expect(fetched?.items.map((item) => item.id)).toEqual(["valid-id"])
    expect(readCachedUpdatesFeed()?.items.map((item) => item.id)).toEqual(["valid-id"])
  })
})
