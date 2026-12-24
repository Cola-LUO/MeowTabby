// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { siteRuleSchema } from "@/types/config/site-rules"
import {
  STATE_MESSAGE_CLASS,
  SUBTITLES_VIEW_CLASS,
  TRANSLATE_BUTTON_CLASS,
  YOUTUBE_NATIVE_SUBTITLES_CLASS,
} from "@/utils/constants/subtitles"
import { BUILT_IN_SITE_RULES } from "../built-in"
import rawBuiltInRules from "../built-in/rules.json"
import { normalizeUrlPattern } from "../match"
import { resolveSiteRule } from "../resolve"

const RAW_BUILT_IN_SITE_RULES = rawBuiltInRules as unknown as Array<Record<string, unknown>>
const FORCE_SELECTOR_SUFFIXES = ["", ".add", ".remove"] as const
const LEGACY_FORCE_SELECTOR_KEYS = [
  "forceBlockSelectors",
  "forceBlockSelectors.add",
  "forceBlockSelectors.remove",
  "forceInlineSelectors",
  "forceInlineSelectors.add",
  "forceInlineSelectors.remove",
] as const

function rawSelectorList(rule: Record<string, unknown>, key: string): string[] {
  const value = rule[key]
  return Array.isArray(value) ? value : []
}

function selectorFamilyStats(baseKey: string): { rules: number; selectorStrings: number } {
  const keys = FORCE_SELECTOR_SUFFIXES.map((suffix) => `${baseKey}${suffix}`)
  const matchingRules = RAW_BUILT_IN_SITE_RULES.filter((rule) =>
    keys.some((key) => Object.hasOwn(rule, key)),
  )

  return {
    rules: matchingRules.length,
    selectorStrings: matchingRules.reduce(
      (total, rule) =>
        total + keys.reduce((ruleTotal, key) => ruleTotal + rawSelectorList(rule, key).length, 0),
      0,
    ),
  }
}

function allSelectors(rule: (typeof BUILT_IN_SITE_RULES)[number]): string[] {
  return [
    ...(rule.excludeSelectors ?? []),
    ...(rule["excludeSelectors.add"] ?? []),
    ...(rule["excludeSelectors.remove"] ?? []),
    ...(rule.includeSelectors ?? []),
    ...(rule["includeSelectors.add"] ?? []),
    ...(rule["includeSelectors.remove"] ?? []),
    ...(rule.forceBlockNodeSelectors ?? []),
    ...(rule["forceBlockNodeSelectors.add"] ?? []),
    ...(rule["forceBlockNodeSelectors.remove"] ?? []),
    ...(rule.forceBlockStyleSelectors ?? []),
    ...(rule["forceBlockStyleSelectors.add"] ?? []),
    ...(rule["forceBlockStyleSelectors.remove"] ?? []),
    ...(rule.forceInlineNodeSelectors ?? []),
    ...(rule["forceInlineNodeSelectors.add"] ?? []),
    ...(rule["forceInlineNodeSelectors.remove"] ?? []),
    ...(rule.forceInlineStyleSelectors ?? []),
    ...(rule["forceInlineStyleSelectors.add"] ?? []),
    ...(rule["forceInlineStyleSelectors.remove"] ?? []),
    ...(rule.preserveTextSelectors ?? []),
    ...(rule["preserveTextSelectors.add"] ?? []),
    ...(rule["preserveTextSelectors.remove"] ?? []),
    ...(rule.walkHiddenSelectors ?? []),
    ...(rule["walkHiddenSelectors.add"] ?? []),
    ...(rule["walkHiddenSelectors.remove"] ?? []),
  ]
}

describe("built-in site rules", () => {
  it("all rules pass the schema", () => {
    for (const rule of BUILT_IN_SITE_RULES) {
      const result = siteRuleSchema.safeParse(rule)
      if (!result.success) {
        console.error(`Rule "${rule.id}" failed schema validation:`, result.error.issues)
      }
      expect(result.success).toBe(true)
    }
  })

  it("rule ids are unique", () => {
    const ids = BUILT_IN_SITE_RULES.map((rule) => rule.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  // siteRuleSchema is deliberately non-strict (unknown keys are stripped so a
  // stored config never fails to parse), which means a typo'd delta key in a
  // built-in rule — e.g. "dontWalkButTranslateTags.removee" — would pass the
  // schema sweep above and silently no-op at resolve time. Catch it here.
  it("ships no keys outside the canonical schema", () => {
    const knownKeys = new Set(Object.keys(siteRuleSchema.shape))
    const unknown = RAW_BUILT_IN_SITE_RULES.flatMap((rule) =>
      Object.keys(rule)
        .filter((key) => !knownKeys.has(key))
        .map((key) => `${String(rule.id)}: ${key}`),
    )
    expect(unknown).toEqual([])
  })

  it("does not ship legacy force selector keys", () => {
    const legacyOccurrences = RAW_BUILT_IN_SITE_RULES.flatMap((rule) =>
      LEGACY_FORCE_SELECTOR_KEYS.filter((key) => Object.hasOwn(rule, key)).map(
        (key) => `${String(rule.id)}: ${key}`,
      ),
    )

    expect(legacyOccurrences).toEqual([])
  })

  it("ships the migrated force selector families with complete coverage", () => {
    expect({
      forceBlockNodeSelectors: selectorFamilyStats("forceBlockNodeSelectors"),
      forceBlockStyleSelectors: selectorFamilyStats("forceBlockStyleSelectors"),
      forceInlineStyleSelectors: selectorFamilyStats("forceInlineStyleSelectors"),
      forceInlineNodeSelectors: selectorFamilyStats("forceInlineNodeSelectors"),
    }).toEqual({
      // +1 selector each: the linkedin rule forces `.update-components-actor__meta-link`
      // (an inline <a> wrapping name + degree + headline) to a block node, so the post
      // actor block stops collapsing into one 16px paragraph. See the dedicated test below.
      forceBlockNodeSelectors: { rules: 48, selectorStrings: 76 },
      forceBlockStyleSelectors: { rules: 48, selectorStrings: 76 },
      forceInlineStyleSelectors: { rules: 26, selectorStrings: 45 },
      forceInlineNodeSelectors: { rules: 0, selectorStrings: 0 },
    })
  })

  it("duplicates every migrated force-block selector into node and style channels", () => {
    for (const rule of RAW_BUILT_IN_SITE_RULES) {
      for (const suffix of FORCE_SELECTOR_SUFFIXES) {
        const nodeKey = `forceBlockNodeSelectors${suffix}`
        const styleKey = `forceBlockStyleSelectors${suffix}`
        expect(Object.hasOwn(rule, nodeKey)).toBe(Object.hasOwn(rule, styleKey))
        expect(rawSelectorList(rule, nodeKey)).toEqual(rawSelectorList(rule, styleKey))
      }
    }
  })

  it("preserves representative base and add force-block deltas", () => {
    const cases = [
      { id: "readfrog-github", suffix: "", selectors: ["task-lists"] },
      { id: "stackoverflow", suffix: ".add", selectors: ["span.comment-copy"] },
    ] as const

    for (const { id, suffix, selectors } of cases) {
      const rule = RAW_BUILT_IN_SITE_RULES.find((candidate) => candidate.id === id)
      expect(rule).toBeDefined()
      expect(rawSelectorList(rule!, `forceBlockNodeSelectors${suffix}`)).toEqual(selectors)
      expect(rawSelectorList(rule!, `forceBlockStyleSelectors${suffix}`)).toEqual(selectors)
    }
  })

  it("does not restore ineffective button removals in either block channel", () => {
    for (const id of ["cnbc", "bsky.app"]) {
      const rule = RAW_BUILT_IN_SITE_RULES.find((candidate) => candidate.id === id)
      expect(rule).toBeDefined()
      expect(rule).not.toHaveProperty("forceBlockNodeSelectors.remove")
      expect(rule).not.toHaveProperty("forceBlockStyleSelectors.remove")
    }
  })

  it("keeps migrated inline selectors style-only", () => {
    const wikipedia = BUILT_IN_SITE_RULES.find((rule) => rule.id === "wikipedia")
    expect(wikipedia?.forceInlineStyleSelectors).toEqual([
      ".chemf",
      ".mwe-math-element",
      "[role=math]",
      ".nowrap",
    ])
    expect(wikipedia?.forceInlineNodeSelectors).toBeUndefined()

    const steam = BUILT_IN_SITE_RULES.find((rule) => rule.id === "steampoweredApp")
    expect(steam?.includeSelectors).toBeUndefined()
    expect(steam?.forceInlineStyleSelectors).toEqual([".pulldown"])
    expect(steam?.forceInlineNodeSelectors).toBeUndefined()
  })

  it("every URL pattern normalizes", () => {
    const unsupported: string[] = []
    for (const rule of BUILT_IN_SITE_RULES) {
      const patterns = [
        ...(Array.isArray(rule.matches) ? rule.matches : [rule.matches]),
        ...(rule.excludeMatches ?? []),
      ]
      for (const pattern of patterns) {
        if (normalizeUrlPattern(pattern) === null) {
          unsupported.push(`${rule.id}: ${pattern}`)
        }
      }
    }
    expect(unsupported).toEqual([])
  })

  it("every selector parses", () => {
    const probe = document.createDocumentFragment()
    const invalid: string[] = []
    for (const rule of BUILT_IN_SITE_RULES) {
      for (const selector of allSelectors(rule)) {
        try {
          probe.querySelector(selector)
        } catch {
          invalid.push(`${rule.id}: ${selector}`)
        }
      }
    }
    expect(invalid).toEqual([])
  })

  // CNBC clamps card titles via an INLINE style (-webkit-line-clamp:3), which
  // only an !important declaration can override — without it the rule is a
  // no-op and the injected translation stays clipped.
  // See https://github.com/mengxi-ream/read-frog/issues/1918
  it("unclamps CNBC card titles with !important (issue #1918)", () => {
    const resolved = resolveSiteRule("https://www.cnbc.com/", BUILT_IN_SITE_RULES, [], [])
    expect(resolved.injectedCss).toContain("-webkit-line-clamp: unset !important")
    expect(resolved.injectedCss).toContain("max-height: unset !important")
  })

  // `linkedinFeed` shipped as `https://linkedin.com/feed/*`, but LinkedIn 301s the
  // bare host, so the extension only ever sees `www.linkedin.com` and the rule never
  // matched. Restoring it by adding `www` would be worse than leaving it dead: both of
  // its include selectors are stale, and `includeSelectors` is a whitelist. Verified
  // live on /feed/update/, the only `h1` is `h1.visually-hidden` ("Feed detail update",
  // 1x1px) and `.feed-shared-update-v2__description-wrapper` matches nothing, so the
  // whitelist would reduce every /feed/* page to translating a screen-reader label.
  // Same disposal as the other stale whitelists above: drop it, keep the site.
  it("does not resurrect the linkedinFeed whitelist that would blank out /feed/*", () => {
    expect(BUILT_IN_SITE_RULES.find((rule) => rule.id === "linkedinFeed")).toBeUndefined()

    const stale = BUILT_IN_SITE_RULES.filter((rule) =>
      (rule.includeSelectors ?? []).includes(".feed-shared-update-v2__description-wrapper"),
    )
    expect(stale).toEqual([])
  })

  // LinkedIn clips translations two ways: the collapsed post/comment body sits in
  // `.feed-shared-inline-show-more-text` (max-height:100px, overflow:hidden), and the
  // actor headline is `white-space:nowrap` + `text-overflow:ellipsis`. Measured live on
  // a post page: the comment body needed 164px inside a 100px box, and the comment
  // headline needed 1589px inside 416px. LinkedIn's own class rule beats a plain
  // single-class override, so `max-height` only lands with `!important`.
  it("unclamps LinkedIn post/comment bodies and lets actor headlines wrap", () => {
    for (const url of [
      "https://www.linkedin.com/feed/",
      // Logged-in permalink form: linkedin.com and /posts/ both land here.
      "https://www.linkedin.com/feed/update/urn:li:activity:7488678448039735296/",
      "https://www.linkedin.com/posts/example_post-activity-7485343256633942018-0UTg/",
    ]) {
      const resolved = resolveSiteRule(url, BUILT_IN_SITE_RULES, [], [])

      expect(resolved.matchedRuleIds).toContain("linkedin")
      expect(resolved.includeSelector).toBeNull()

      expect(resolved.injectedCss).toContain(".feed-shared-inline-show-more-text")
      expect(resolved.injectedCss).toContain("max-height: none !important")
      expect(resolved.injectedCss).toContain(".comments-comment-meta__description-subtitle")
      expect(resolved.injectedCss).toContain("white-space: normal !important")

      // linkedinFeed's surviving intent: skip page chrome. Verified in a real
      // logged-in browser driving the built extension — with these excludes the
      // nav and footer carry zero translation wrappers while the post and its
      // comments still translate.
      expect(resolved.excludeSelector).toContain("#global-nav")
      expect(resolved.excludeSelector).toContain(".global-footer-compact")
      expect(resolved.excludeSelector).toContain(".scaffold-layout__sidebar")

      // Post actor blocks collapsed into one oversized paragraph because
      // `.update-components-actor__meta-link` is an inline <a> wrapping the name,
      // the connection degree and the headline. An inline child makes its parent
      // `.update-components-actor__meta` a paragraph (traversal.ts), so the whole
      // block translated as one unit at the parent's 16px instead of the headline's
      // own 12px. The comment equivalent is already display:block and behaves
      // correctly, so forcing this one to a block node matches that.
      expect(resolved.forceBlockNodeSelector).toContain(".update-components-actor__meta-link")

      // The author's "Visit my website" link is the other inline <a> in that block.
      // It carries no stable class (`ember-view pb0` plus an auto-generated
      // `id="ember36"`), so it is matched as "the direct anchor child that is not the
      // profile link". Excluding it drops the last inline child, so
      // `.update-components-actor__meta` stops being a paragraph at all.
      expect(resolved.excludeSelector).toContain(
        ".update-components-actor__meta > a:not(.update-components-actor__meta-link)",
      )

      // Forcing the anchor to a block node promotes `.update-components-actor__title`
      // (the author name plus the "• 3rd+" degree) to its own paragraph, which then
      // gets transliterated — "Ruffin Mitchener" became "拉芬·米切纳". Names are not
      // content to translate, so the title is excluded outright.
      expect(resolved.excludeSelector).toContain(".update-components-actor__title")
    }
  })

  // Vercel `prose-vercel` docs hide `[data-docs-heading] a span`, which also
  // hides Read Frog's injected wrapper once it lands inside the heading anchor.
  // See https://github.com/mengxi-ream/read-frog/issues/1050
  it("un-hides translations inside Vercel doc headings (issue #1050)", () => {
    for (const url of [
      "https://ai-sdk.dev/docs/foundations/providers-and-models",
      "https://vercel.com/docs",
    ]) {
      const resolved = resolveSiteRule(url, BUILT_IN_SITE_RULES, [], [])
      expect(resolved.injectedCss).toContain(
        "[data-docs-heading] .read-frog-translated-content-wrapper",
      )
      expect(resolved.injectedCss).toContain("visibility:visible!important")
    }
  })

  it("keeps visible Ubiquiti Community release virtual-list items walkable", () => {
    const resolved = resolveSiteRule(
      "https://community.ui.com/releases/Community-Update-2026-08-04/a1179dd3-e973-4495-97de-bb992962b49d",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )

    expect(resolved.matchedRuleIds).toContain("ui-community-releases")
    expect(resolved.injectedCss).toContain("[style*='visibility: hidden']")
    expect(resolved.injectedCss).toContain(":has(> div[style*='position: absolute']")
    expect(resolved.injectedCss).toContain("visibility: visible !important")

    const outsideReleases = resolveSiteRule(
      "https://community.ui.com/questions/example",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )
    expect(outsideReleases.matchedRuleIds).not.toContain("ui-community-releases")
  })

  it("excludes the X Chat send-time overlay without touching x.com timelines", () => {
    const resolved = resolveSiteRule(
      "https://chat.x.com/252792134-1085738455986913280",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )

    expect(resolved.matchedRuleIds).toContain("readfrog-x-chat")
    // The footer root covers every branch that renders it (aria-hidden spacer,
    // absolute overlay, and the `contents` wrapper used for long messages).
    expect(resolved.excludeSelector).toContain("div.flex.items-center.ml-auto.shrink-0.gap-1")
    // Its overlay wrapper must stay walkable: excluding that too hides it from
    // unwrapDeepestOnlyHTMLChild and moves the translation wrapper's insertion
    // point into the bubble's pre-wrap text block.
    expect(resolved.excludeSelector).not.toContain("inset-e-0")
    // chat.x.com is a separate host: the `twitter` rule's tweet whitelist must
    // not leak in, or every chat bubble would fall outside the include scope.
    expect(resolved.matchedRuleIds).not.toContain("twitter")
    expect(resolved.includeSelector).toBeNull()

    const timeline = resolveSiteRule("https://x.com/home", BUILT_IN_SITE_RULES, [], [])
    expect(timeline.matchedRuleIds).not.toContain("readfrog-x-chat")
  })

  // `.x6s0dn4.x78zum5` is only Meta's atomic `align-items:center` + `display:flex`.
  // It is meant for nav items and the like/reply/repost rows, but on the
  // logged-in "For you" home the wrapper around the composer and the whole feed
  // carries the same two classes, so excluding it blanked out every post there.
  it("excludes Threads nav and action rows without excluding the logged-in home feed", () => {
    const resolved = resolveSiteRule("https://www.threads.com/", BUILT_IN_SITE_RULES, [], [])
    expect(resolved.matchedRuleIds).toContain("threads")
    const excludeSelector = resolved.excludeSelector
    expect(excludeSelector).not.toBeNull()

    document.body.innerHTML = `
      <div class="x6s0dn4 x78zum5 x2lah0s" id="nav-item"><span>For you</span></div>
      <div class="x6s0dn4 x78zum5 x1q0g3np" id="feed-wrapper">
        <div data-pressable-container="true">
          <span dir="auto" id="post-body">I just found out iPhones show all your duplicate pictures</span>
          <div class="x6s0dn4 x78zum5" id="action-row"><span>46</span><span>20</span></div>
        </div>
      </div>
    `
    const byId = (id: string) => document.getElementById(id)!

    expect(byId("feed-wrapper").matches(excludeSelector!)).toBe(false)
    expect(byId("post-body").closest(excludeSelector!)).toBeNull()
    expect(byId("nav-item").matches(excludeSelector!)).toBe(true)
    expect(byId("action-row").matches(excludeSelector!)).toBe(true)
    document.body.innerHTML = ""
  })

  it("applies the Xiaohongshu rule on rednote.com, where overseas visitors land (issue #2662)", () => {
    for (const url of ["https://www.xiaohongshu.com/explore", "https://www.rednote.com/explore"]) {
      const resolved = resolveSiteRule(url, BUILT_IN_SITE_RULES, [], [])

      expect(resolved.matchedRuleIds).toContain("xiaohongshu.com")
    }
  })

  it("does not restrict Steam app pages to an obsolete iframe include (issue #1923)", () => {
    const resolved = resolveSiteRule(
      "https://store.steampowered.com/app/2453660/Hoop_Land/",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )

    expect(resolved.matchedRuleIds).toContain("steampoweredApp")
    expect(resolved.includeSelector).toBeNull()
  })

  it("keeps the youtube rule in sync with the subtitle class constants", () => {
    const youtube = BUILT_IN_SITE_RULES.find((rule) => rule.id === "readfrog-youtube")
    expect(youtube).toBeDefined()
    expect(youtube!.excludeSelectors).toEqual(
      expect.arrayContaining([
        YOUTUBE_NATIVE_SUBTITLES_CLASS,
        `.${SUBTITLES_VIEW_CLASS}`,
        `.${STATE_MESSAGE_CLASS}`,
        `.${TRANSLATE_BUTTON_CLASS}`,
      ]),
    )
  })

  it("unclamps YouTube watch titles with or without an h1 wrapper", () => {
    const resolved = resolveSiteRule(
      "https://www.youtube.com/watch?v=video-id",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )

    expect(resolved.injectedCss).toContain("h1.ytd-watch-metadata")
    expect(resolved.injectedCss).toContain("yt-formatted-string.ytd-watch-metadata")
  })

  it("excludes the hltv.org navigation whose overflow handler loops on width changes (#1831)", () => {
    const resolved = resolveSiteRule(
      "https://www.hltv.org/matches/2395002/furia-vs-falcons-iem-cologne-major-2026",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )
    expect(resolved.excludeSelector).toContain("[data-nav-item]")
    expect(resolved.excludeSelector).toContain("[data-nav-extras]")
    expect(resolved.excludeSelector).toContain(".navbar")
  })

  it("excludes hltv.org comment metadata bars (floor number, author, time, votes)", () => {
    const resolved = resolveSiteRule(
      "https://www.hltv.org/matches/2395002/furia-vs-falcons-iem-cologne-major-2026",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )
    // .forum-topbar carries the floor number (a.replyNum), fan badge, flag and
    // author anchor; .forum-bottombar carries the timestamp (span.time) and the
    // vote button with its login tooltip. Post bodies live outside both bars.
    expect(resolved.excludeSelector).toContain(".forum-topbar")
    expect(resolved.excludeSelector).toContain(".forum-bottombar")
  })

  it("does not restrict migrated sites to stale include selectors", () => {
    const restoredSites = [
      ["newyorker", "https://www.newyorker.com/news/the-lede/example"],
      ["scmp", "https://www.scmp.com/news/china/politics/article/example"],
      ["android", "https://developer.android.com/develop/ui/compose/documentation"],
      ["thehackernews", "https://thehackernews.com/2026/07/example.html"],
      ["artstationLearning", "https://www.artstation.com/learning/courses/example"],
      ["artstationBlog", "https://www.artstation.com/blogs/example/example"],
      ["figmaCommunity", "https://www.figma.com/community/file/example"],
      ["construct", "https://www.construct.net/en/forum"],
      ["construct", "https://www.construct.net/en/make-games/manuals/construct-3"],
      ["wandb", "https://wandb.ai/site/reports/"],
      [
        "wandb",
        "https://wandb.ai/stacey/estuary/reports/When-Inception-ResNet-V2-is-too-slow--Vmlldzo3MDcxMA",
      ],
      ["lowendtalk", "https://lowendtalk.com/categories"],
      ["lowendtalk", "https://lowendtalk.com/search?Search=ipv6+tunnel"],
      ["lowendtalk", "https://lowendtalk.com/discussion/222844/example"],
    ] as const

    for (const [id, url] of restoredSites) {
      const resolved = resolveSiteRule(url, BUILT_IN_SITE_RULES, [], [])
      expect(resolved.matchedRuleIds).toContain(id)
      expect(resolved.includeSelector).toBeNull()
    }
  })

  // The whole page translates, so the excludes are all that keeps LowEndTalk's
  // names out: usernames come back transliterated, and the Thanked by box gets
  // an inserted translation wrapped in parentheses by the site's own
  // `div.ThankedByBox > span.ThankedBy > span::before/::after` rules. `.Author`
  // goes out whole because translation-only mode serializes a header's run as
  // HTML, which carried the excluded `.Username` and the avatar's title/alt.
  it("keeps LowEndTalk usernames and name lists out of the translation", () => {
    const resolved = resolveSiteRule(
      "https://lowendtalk.com/discussion/222844/example",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )

    expect(resolved.excludeSelector?.split(",")).toEqual([
      ".ClearFix .Count",
      ".Author",
      ".Username",
      ".ThankedByBox",
      ".PanelInThisDiscussion",
    ])
  })

  it("matches current Microsoft Store URLs without a dead PRE-only scope", () => {
    for (const url of [
      "https://apps.microsoft.com/store/detail/example/9nksqgp7f2nh",
      "https://apps.microsoft.com/detail/9nksqgp7f2nh",
    ]) {
      const microsoft = resolveSiteRule(url, BUILT_IN_SITE_RULES, [], [])

      expect(microsoft.matchedRuleIds).toContain("microsoft")
      expect(microsoft.includeSelector).toBeNull()
    }
  })

  it("uses class selectors for ArtStation blog card chrome", () => {
    const rule = BUILT_IN_SITE_RULES.find((candidate) => candidate.id === "artstationBlog")
    expect(rule?.excludeSelectors).toContain(".blog-card-thumbnail")
    expect(rule?.excludeSelectors).toContain(".blog-card-header")
    expect(rule?.excludeSelectors).not.toContain("blog-card-thumbnail")
    expect(rule?.excludeSelectors).not.toContain("blog-card-header")

    const resolved = resolveSiteRule(
      "https://www.artstation.com/blogs",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )
    expect(resolved.excludeSelector).toContain(".blog-card-thumbnail")
    expect(resolved.excludeSelector).toContain(".blog-card-header")
  })

  it("does not ship a strict scope that only targets hard-blocked PRE content", () => {
    const preOnlyRules = BUILT_IN_SITE_RULES.filter(
      (rule) =>
        rule.includeSelectors?.length === 1 &&
        rule.includeSelectors[0]!.trim().toLowerCase() === "pre",
    )

    expect(preOnlyRules).toEqual([])
  })

  // SillyTavern renders backtick narration as <p><code>…</code></p>. CODE sits
  // in DONT_WALK_BUT_TRANSLATE_TAGS, so a code-only paragraph never became a
  // translation unit while its text was already included whenever any sibling
  // text existed. SillyTavern is self-hosted, so the rule keys on localhost;
  // LAN-IP/reverse-proxy users add a user rule with the same field.
  // See https://github.com/mengxi-ream/read-frog/issues/1951
  it("un-blocks CODE on localhost for SillyTavern narration (issue #1951)", () => {
    for (const url of ["http://localhost:8000/", "http://127.0.0.1:8000/chat"]) {
      const resolved = resolveSiteRule(url, BUILT_IN_SITE_RULES, [], [])

      expect(resolved.matchedRuleIds).toContain("sillytavern")
      expect(resolved.dontWalkButTranslateTags).not.toBeNull()
      expect(resolved.dontWalkButTranslateTags!.has("CODE")).toBe(false)
      expect(resolved.dontWalkButTranslateTags!.has("TIME")).toBe(true)
    }

    const elsewhere = resolveSiteRule("https://example.com/", BUILT_IN_SITE_RULES, [], [])
    expect(elsewhere.dontWalkButTranslateTags).toBeNull()

    const disabled = resolveSiteRule(
      "http://localhost:8000/",
      BUILT_IN_SITE_RULES,
      [],
      ["sillytavern"],
    )
    expect(disabled.dontWalkButTranslateTags).toBeNull()
  })

  // The header dropdowns open on `li:hover`, so no mutation ever brings the
  // walk back to them once it skipped them as display: none (Featurebase #141).
  it("walks The North Face Korea's CSS-only header menus while hidden", () => {
    for (const url of [
      "https://www.thenorthfacekorea.co.kr/",
      "https://thenorthfacekorea.co.kr/mens",
    ]) {
      const resolved = resolveSiteRule(url, BUILT_IN_SITE_RULES, [], [])

      expect(resolved.matchedRuleIds).toContain("thenorthfacekorea")
      expect(resolved.walkHiddenSelector).toBe(".header-gnb .twoDepth_wrap")
    }

    const elsewhere = resolveSiteRule("https://example.com/", BUILT_IN_SITE_RULES, [], [])
    expect(elsewhere.walkHiddenSelector).toBeNull()
  })

  // A GameFAQs text guide is a text/html page whose whole body is a run of
  // `<pre id="faqspan-N">` blocks, so the PRE block left nothing to translate
  // but the page chrome. The plain-text exemption does not apply to text/html.
  it("un-blocks PRE on GameFAQs guide pages only", () => {
    for (const url of [
      "https://gamefaqs.gamespot.com/psp/611279-shin-megami-tensei-persona-2-innocent-sin/faqs/63674",
      "https://gamefaqs.gamespot.com/psp/611279-shin-megami-tensei-persona-2-innocent-sin/faqs/63674?page=2",
      "https://gamefaqs.gamespot.com/ps/197340-final-fantasy-vii/faqs/80373/materia",
    ]) {
      const resolved = resolveSiteRule(url, BUILT_IN_SITE_RULES, [], [])

      expect(resolved.matchedRuleIds).toContain("gamefaqs-guides")
      expect(resolved.dontWalkTags).not.toBeNull()
      expect(resolved.dontWalkTags!.has("PRE")).toBe(false)
      expect(resolved.dontWalkTags!.has("SCRIPT")).toBe(true)
      expect(resolved.dontWalkTagsExplicitAdds?.has("PRE") ?? false).toBe(false)
    }

    for (const url of [
      "https://gamefaqs.gamespot.com/",
      "https://gamefaqs.gamespot.com/psp/611279-shin-megami-tensei-persona-2-innocent-sin/faqs",
      "https://gamefaqs.gamespot.com/boards/611279-shin-megami-tensei-persona-2-innocent-sin",
    ]) {
      expect(resolveSiteRule(url, BUILT_IN_SITE_RULES, [], []).dontWalkTags).toBeNull()
    }

    const disabled = resolveSiteRule(
      "https://gamefaqs.gamespot.com/psp/611279-shin-megami-tensei-persona-2-innocent-sin/faqs/63674",
      BUILT_IN_SITE_RULES,
      [],
      ["gamefaqs-guides"],
    )
    expect(disabled.dontWalkTags).toBeNull()
  })

  // Stock Bugzilla renders every comment as <pre class="bz_comment_text">, so
  // the PRE block left a bug page's comments untranslated on instances using
  // that markup (#2686). bugzilla.mozilla.org and bugs.webkit.org render
  // comments as <div> and already translated. The rule matches show_bug.cgi on
  // any host; bugs.gentoo.org is listed too because its page script rewrites
  // every bug page's address to /<id>.
  it("un-blocks only the comment <pre> on Bugzilla bug pages, on any host", () => {
    for (const url of [
      "https://bugs.gentoo.org/988058",
      "https://bugs.gentoo.org/988058#c1",
      "https://bugs.gentoo.org/show_bug.cgi?id=988058",
      "https://bugzilla.kernel.org/show_bug.cgi?id=213143",
      "https://bugzilla.redhat.com/show_bug.cgi?id=2000000",
      "https://bugs.kde.org/show_bug.cgi?id=500000",
      "https://bugzilla.gnome.org/show_bug.cgi?id=700000",
      "https://gcc.gnu.org/bugzilla/show_bug.cgi?id=100000",
      "https://sourceware.org/bugzilla/show_bug.cgi?id=30000",
      "https://bugzilla.mozilla.org/show_bug.cgi?id=1500000",
      "http://bugzilla.example.internal/tracker/bugs/show_bug.cgi?id=7",
    ]) {
      const resolved = resolveSiteRule(url, BUILT_IN_SITE_RULES, [], [])

      expect(resolved.matchedRuleIds).toContain("bugzilla-comments")
      expect(resolved.dontWalkTags).not.toBeNull()
      expect(resolved.dontWalkTags!.has("PRE")).toBe(false)
      expect(resolved.dontWalkTags!.has("SCRIPT")).toBe(true)
    }

    for (const url of [
      "https://bugzilla.kernel.org/",
      "https://bugzilla.kernel.org/buglist.cgi?product=Drivers",
      "https://bugzilla.redhat.com/attachment.cgi?id=1234",
      "https://gcc.gnu.org/bugzilla/",
      "https://example.com/blog/show_bug.cgi.html",
    ]) {
      expect(resolveSiteRule(url, BUILT_IN_SITE_RULES, [], []).matchedRuleIds).not.toContain(
        "bugzilla-comments",
      )
    }

    const { excludeSelector } = resolveSiteRule(
      "https://bugzilla.mozilla.org/show_bug.cgi?id=1500000",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )
    expect(excludeSelector).not.toBeNull()

    document.body.innerHTML = `
      <pre class="bz_comment_text" id="comment">The system fails to boot.</pre>
      <pre class="bz_comment_text collapsed" id="collapsed">Marked as obsolete.</pre>
      <pre id="user-story">As a user, I want…</pre>
      <pre id="commit-urls">https://commits.webkit.org/1@main</pre>
      <div class="comment-text markdown-body"><pre id="fenced"><code>const x = 1</code></pre></div>
    `
    const matches = (id: string) => document.getElementById(id)!.matches(excludeSelector!)

    expect(matches("comment")).toBe(false)
    expect(matches("collapsed")).toBe(false)
    expect(matches("user-story")).toBe(true)
    expect(matches("commit-urls")).toBe(true)
    expect(matches("fenced")).toBe(true)
    document.body.innerHTML = ""

    const disabled = resolveSiteRule(
      "https://bugzilla.kernel.org/show_bug.cgi?id=213143",
      BUILT_IN_SITE_RULES,
      [],
      ["bugzilla-comments"],
    )
    expect(disabled.dontWalkTags).toBeNull()
  })

  // raea.io draws [data-ink] lines as canvas ink and sets their text to
  // transparent, so a translation inside them is invisible. While a translation
  // is on the page the rule restores the text color and hides that canvas.
  // See https://github.com/mengxi-ream/read-frog/issues/2515
  it("shows raea.io inked letter lines as plain text while translated (issue #2515)", () => {
    const resolved = resolveSiteRule("https://raea.io/why/", BUILT_IN_SITE_RULES, [], [])

    expect(resolved.matchedRuleIds).toContain("raea")
    expect(resolved.injectedCss).toContain("body .letter.ink-on [data-ink]")
    expect(resolved.injectedCss).toContain(".letter > canvas[aria-hidden='true']")

    const style = document.createElement("style")
    style.textContent = `
      :root { --foreground: rgb(245, 245, 245); }
      .letter.ink-on [data-ink] { color: #0000; }
      ${resolved.injectedCss}
    `
    const fixture = document.createElement("div")
    fixture.className = "letter ink-on"
    fixture.innerHTML = `
      <canvas aria-hidden="true"></canvas>
      <p data-ink id="bilingual">English<span class="read-frog-translated-content-wrapper">译文</span></p>
      <p data-ink data-read-frog-translation-only id="only">译文</p>
    `
    document.head.append(style)
    document.body.append(fixture)

    try {
      expect(window.getComputedStyle(fixture.querySelector("canvas")!).display).toBe("none")
      for (const id of ["bilingual", "only"]) {
        const color = window.getComputedStyle(fixture.querySelector(`#${id}`)!).color
        expect(color).not.toBe("rgba(0, 0, 0, 0)")
      }
    } finally {
      fixture.remove()
      style.remove()
    }

    const elsewhere = resolveSiteRule("https://example.com/", BUILT_IN_SITE_RULES, [], [])
    expect(elsewhere.matchedRuleIds).not.toContain("raea")
  })

  it("retains independently verified content roots that cover their full match scope", () => {
    const paulGraham = resolveSiteRule(
      "https://paulgraham.com/greatwork.html",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )
    expect(paulGraham.includeSelector).toBe("font[face=verdana]")

    const ubuntu = resolveSiteRule(
      "https://manpages.ubuntu.com/manpages/noble/man1/ls.1.html",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )
    expect(ubuntu.matchedRuleIds).toContain("ubuntu")
    expect(ubuntu.includeSelector).toBe("#manpage-content")
  })

  it("includes GitHub header and sidebar while keeping file tree and diffs excluded", () => {
    const repoResolved = resolveSiteRule(
      "https://github.com/owner/repo",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )

    expect(repoResolved.matchedRuleIds).toContain("github")
    expect(repoResolved.matchedRuleIds).toContain("readfrog-github")

    expect(repoResolved.excludeSelector).toContain("table.diff-table")
    expect(repoResolved.excludeSelector).toContain('[aria-labelledby="folders-and-files"] *')
    expect(repoResolved.excludeSelector).not.toContain("header *")
    expect(repoResolved.excludeSelector).not.toContain("#repository-container-header *")
    expect(repoResolved.excludeSelector).not.toContain(".BorderGrid-cell a[role='link']")
    expect(repoResolved.excludeSelector).not.toContain(".BorderGrid-cell .topic-tag-link")

    expect(repoResolved.includeSelector).toContain('header[aria-label="Global navigation menu"]')
    expect(repoResolved.includeSelector).toContain(
      'header[aria-label="Global navigation menu"] a[data-hovercard-type]',
    )
    expect(repoResolved.includeSelector).toContain(".AppHeader")
    expect(repoResolved.includeSelector).toContain(".AppHeader a[data-hovercard-type]")
    expect(repoResolved.includeSelector).toContain(
      "#repository-container-header a[data-hovercard-type]",
    )
    expect(repoResolved.includeSelector).toContain('nav[aria-label="Repository"]')
    expect(repoResolved.includeSelector).toContain(
      '[data-position="end"] [data-component="SplitPageLayout.Pane"]',
    )
    expect(repoResolved.includeSelector).toContain(
      '[data-position="end"] [data-component="SplitPageLayout.Pane"] a[data-hovercard-type]',
    )
    expect(repoResolved.includeSelector).toContain(".Layout-sidebar")
    expect(repoResolved.includeSelector).toContain(".Layout-sidebar a[data-hovercard-type]")

    expect(repoResolved.mainContentIgnoreTags).not.toBeNull()
    expect(repoResolved.mainContentIgnoreTags!.has("HEADER")).toBe(false)
    expect(repoResolved.mainContentIgnoreTags!.has("NAV")).toBe(false)
    expect(repoResolved.mainContentIgnoreTags!.has("FOOTER")).toBe(true)
    expect(repoResolved.mainContentIgnoreTags!.has("NOSCRIPT")).toBe(true)

    const excludedPathResolved = resolveSiteRule(
      "https://github.com/settings/profile",
      BUILT_IN_SITE_RULES,
      [],
      [],
    )
    expect(excludedPathResolved.includeSelector).toBeNull()
    expect(excludedPathResolved.excludeSelector).not.toContain("header *")
    expect(excludedPathResolved.excludeSelector).not.toContain("#repository-container-header *")
  })
})
