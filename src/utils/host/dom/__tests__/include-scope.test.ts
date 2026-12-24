// @vitest-environment jsdom
import type { Config } from "@/types/config/config"
import type { SiteRule } from "@/types/config/site-rules"
import { afterEach, describe, expect, it } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { PARAGRAPH_ATTRIBUTE, WALKED_ATTRIBUTE } from "@/utils/constants/dom-labels"
import { extractTextContent, walkAndLabelElement } from "../traversal"

function setHost(host: string) {
  setUrl(`https://${host}/some/path`)
}

function setUrl(url: string) {
  Object.defineProperty(window, "location", {
    value: new URL(url),
    writable: true,
  })
}

function configWithUserRule(rule: Partial<SiteRule>): Config {
  const config = structuredClone(DEFAULT_CONFIG)
  config.siteRules = {
    userRules: [{ id: "test-rule", matches: "include-example.org", ...rule }],
    disabledBuiltInRules: [],
  }
  return config
}

describe("includeSelectors whitelist", () => {
  afterEach(() => {
    document.body.innerHTML = ""
  })

  it("only labels paragraphs inside the whitelisted subtree", () => {
    setHost("include-example.org")
    document.body.innerHTML = `
      <article><p id="inside">Inside the whitelist</p></article>
      <div class="sidebar"><p id="outside">Outside the whitelist</p></div>
    `

    walkAndLabelElement(document.body, "w1", configWithUserRule({ includeSelectors: ["article"] }))

    expect(document.querySelector("#inside")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
    expect(document.querySelector("#outside")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(false)
  })

  it("labels everything when the rule has no includeSelectors", () => {
    setHost("include-example.org")
    document.body.innerHTML = `
      <article><p id="inside">Inside</p></article>
      <div class="sidebar"><p id="outside">Outside</p></div>
    `

    walkAndLabelElement(
      document.body,
      "w1",
      configWithUserRule({ excludeSelectors: [".unrelated"] }),
    )

    expect(document.querySelector("#inside")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
    expect(document.querySelector("#outside")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
  })

  it("labels Steam app descriptions without the obsolete iframe include (issue #1923)", () => {
    setUrl("https://store.steampowered.com/app/2453660/Hoop_Land/")
    document.body.innerHTML = `
      <div class="game_description_snippet">
        <p id="description">Build a basketball legacy across seasons and leagues.</p>
      </div>
    `

    walkAndLabelElement(document.body, "w1", structuredClone(DEFAULT_CONFIG))

    expect(document.querySelector("#description")!.hasAttribute(WALKED_ATTRIBUTE)).toBe(true)
    expect(document.querySelector("#description")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
  })

  it("labels a YouTube watch title when the A/B layout has no h1 ancestor", () => {
    setUrl("https://www.youtube.com/watch?v=video-id")
    document.body.innerHTML = `
      <div id="title-row">
        <yt-formatted-string class="ytd-watch-metadata" id="watch-title">
          A visible video title rendered without a heading wrapper
        </yt-formatted-string>
      </div>
    `

    const title = document.querySelector("#watch-title") as HTMLElement
    walkAndLabelElement(title, "hover-walk", structuredClone(DEFAULT_CONFIG))

    expect(title.hasAttribute(WALKED_ATTRIBUTE)).toBe(true)
    expect(title.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
  })

  it("lets excludeSelectors carve holes inside the whitelisted subtree", () => {
    setHost("include-example.org")
    document.body.innerHTML = `
      <article>
        <p id="kept">Translate me</p>
        <div class="code-sample"><p id="carved">Do not translate</p></div>
      </article>
    `

    walkAndLabelElement(
      document.body,
      "w1",
      configWithUserRule({
        includeSelectors: ["article"],
        excludeSelectors: [".code-sample"],
      }),
    )

    expect(document.querySelector("#kept")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
    expect(document.querySelector("#carved")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(false)
  })

  it("does not apply the whitelist on other sites", () => {
    setHost("other-site.org")
    document.body.innerHTML = `<div class="sidebar"><p id="outside">Text</p></div>`

    walkAndLabelElement(document.body, "w1", configWithUserRule({ includeSelectors: ["article"] }))

    expect(document.querySelector("#outside")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
  })

  it("does not descend into an excluded subtree for nested include targets", () => {
    setHost("include-example.org")
    document.body.innerHTML = `
      <div class="sidebar">
        <p id="noise">Ad text that stays untranslated</p>
        <div class="recommended"><p id="nested-include">Recommended article title</p></div>
      </div>
    `

    walkAndLabelElement(
      document.body,
      "w1",
      configWithUserRule({
        excludeSelectors: [".sidebar"],
        includeSelectors: [".sidebar .recommended"],
      }),
    )

    expect(document.querySelector("#nested-include")!.hasAttribute(WALKED_ATTRIBUTE)).toBe(false)
    expect(document.querySelector("#nested-include")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(false)
    expect(document.querySelector("#noise")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(false)
  })

  it("still blocks excluded subtrees without include targets", () => {
    setHost("include-example.org")
    document.body.innerHTML = `
      <div class="sidebar"><p id="blocked">Sidebar text</p></div>
      <div class="recommended"><p id="kept">Recommended outside sidebar</p></div>
    `

    walkAndLabelElement(
      document.body,
      "w1",
      configWithUserRule({
        excludeSelectors: [".sidebar"],
        includeSelectors: [".recommended"],
      }),
    )

    expect(document.querySelector("#blocked")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(false)
    expect(document.querySelector("#kept")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
  })

  it("re-includes an excluded element that also matches an include selector", () => {
    setHost("include-example.org")
    document.body.innerHTML = `
      <a data-kind="issue" id="reincluded">Bug: something is broken</a>
      <a data-kind="user" id="stays-excluded">octocat</a>
    `

    walkAndLabelElement(
      document.body,
      "w1",
      configWithUserRule({
        excludeSelectors: ["a[data-kind]"],
        includeSelectors: ["a[data-kind='issue']"],
      }),
    )

    expect(document.querySelector("#reincluded")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
    expect(document.querySelector("#stays-excluded")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(false)
  })

  // Regression: github issue-list titles are <a data-hovercard-type="issue"
  // data-testid="issue-pr-title-link">, which the built-in github rule both
  // excludes (a[data-hovercard-type]) and whitelists — the whitelist must win.
  it("labels github issue titles through the built-in rule", () => {
    setHost("github.com")
    document.body.innerHTML = `
      <ul>
        <li>
          <h3><a data-hovercard-type="issue" data-testid="issue-pr-title-link" href="/facebook/react/issues/1" id="issue-title">Bug: useEffect fires twice in strict mode</a></h3>
        </li>
        <li>
          <a data-hovercard-type="user" href="/gaearon" id="user-link">gaearon</a>
        </li>
      </ul>
    `

    walkAndLabelElement(document.body, "w1", structuredClone(DEFAULT_CONFIG))

    expect(document.querySelector("#issue-title")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
    expect(document.querySelector("#user-link")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(false)
  })

  // Regression: the current issue list renders titles as
  // <a data-testid="issue-listitem-title-link"> with no hovercard attribute,
  // so only a testid include selector brings them into the whitelist.
  it("labels github issue-list titles that only carry the issue-listitem testid", () => {
    setHost("github.com")
    document.body.innerHTML = `
      <ul>
        <li>
          <h3><a data-testid="issue-listitem-title-link" href="/HakanSeven12/OpenCADStudio/issues/1878" id="issue-title"><span><span data-component="Text">[REQ] OsnapZ Replace Z value with current elevation</span></span></a></h3>
        </li>
      </ul>
    `

    walkAndLabelElement(document.body, "w1", structuredClone(DEFAULT_CONFIG))

    expect(document.querySelector("#issue-title")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
  })

  it("labels GitHub header, nav, and sidebar in both all and main ranges while keeping file tree and diffs blocked", () => {
    setUrl("https://github.com/owner/repo")

    for (const range of ["all", "main"] as const) {
      document.body.innerHTML = `
        <header aria-label="Global navigation menu">
          <div class="AppHeader">
            <a href="/owner/repo" data-hovercard-type="repository" id="header-repo-link">owner/repo</a>
            <span id="header-nav-label">Dashboard</span>
          </div>
        </header>
        <div id="repository-container-header">
          <a data-hovercard-type="organization" href="/owner" id="repo-header-owner">owner</a>
          <nav aria-label="Repository">
            <a href="/owner/repo/issues" id="repo-nav-issues">Issues</a>
          </nav>
        </div>
        <div class="Layout-sidebar">
          <div class="BorderGrid-cell">
            <a role="link" href="https://example.com" id="sidebar-homepage">example.com</a>
            <a class="topic-tag-link" href="/topics/ts" id="sidebar-topic">typescript</a>
            <a data-hovercard-type="user" href="/alice" id="sidebar-user">alice</a>
          </div>
        </div>
        <div data-position="end">
          <div data-component="SplitPageLayout.Pane">
            <a data-hovercard-type="user" href="/bob" id="pane-user">bob</a>
            <p id="pane-text">No assignee</p>
          </div>
        </div>
        <div aria-labelledby="folders-and-files">
          <a href="/owner/repo/blob/main/README.md" id="tree-file">README.md</a>
        </div>
        <table class="diff-table">
          <tbody>
            <tr><td id="diff-cell">const x = 1</td></tr>
          </tbody>
        </table>
      `

      const config = structuredClone(DEFAULT_CONFIG)
      config.pageTranslation.page.range = range
      walkAndLabelElement(document.body, `w-${range}`, config)

      for (const id of [
        "header-repo-link",
        "header-nav-label",
        "repo-header-owner",
        "repo-nav-issues",
        "sidebar-homepage",
        "sidebar-topic",
        "sidebar-user",
        "pane-user",
        "pane-text",
      ]) {
        expect(
          document.getElementById(id)!.hasAttribute(PARAGRAPH_ATTRIBUTE),
          `${range}:${id}`,
        ).toBe(true)
      }

      for (const id of ["tree-file", "diff-cell"]) {
        expect(document.getElementById(id)!.hasAttribute(WALKED_ATTRIBUTE), `${range}:${id}`).toBe(
          false,
        )
        expect(
          document.getElementById(id)!.hasAttribute(PARAGRAPH_ATTRIBUTE),
          `${range}:${id}`,
        ).toBe(false)
      }
    }
  })

  // Markup trimmed from lowendtalk.com (Vanilla Forums): the category list,
  // a search result, a comment and the sidebar. The built-in rule used to
  // whitelist headings, post bodies, the sidebar and discussion-list meta, so
  // descriptions, search results and comment headers were never labeled.
  it("labels LowEndTalk descriptions, search results and comment headers but not usernames", () => {
    setUrl("https://lowendtalk.com/categories")
    document.body.innerHTML = `
      <div class="Column PanelColumn" id="Panel">
        <div class="Box BoxInThisDiscussion">
          <h4 id="panel-heading">In this Discussion</h4>
          <ul class="PanelInfo PanelInThisDiscussion" id="participants">
            <li><a href="/profile/batra"><span class="Aside"><span><time>12:21PM</time></span></span> <span><span class="Username">batra</span></span></a></li>
          </ul>
        </div>
      </div>
      <div class="Column ContentColumn">
        <div class="P PageDescription" id="page-description">LowEndTalk is a leading community forum for hosting professionals and enthusiasts.</div>
        <div class="ItemContent Category">
          <div role="heading" aria-level="3" class="TitleWrap"><a href="/categories/offers" class="Title">Offers</a></div>
          <div class="CategoryDescription" id="category-description">Hosting providers may post promotional offers that meet community rules.</div>
        </div>
        <ol id="search-results">
          <li class="Item-Search">
            <h3 id="search-title"><a href="/discussion/1">Paid for a dedicated server, still waiting on delivery</a></h3>
            <div class="Media-Body"><div class="Summary" id="search-summary">The provider has not answered a ticket in two weeks.</div></div>
          </li>
        </ol>
        <div class="Comment">
          <div class="Item-Header CommentHeader">
            <div class="AuthorWrap" id="author-wrap">
              <span class="Author" id="author"><a href="/profile/PuDLeZ" class="PhotoWrap" title="PuDLeZ"><img alt="PuDLeZ"></a><a href="/profile/PuDLeZ" class="Username" id="username">PuDLeZ</a></span>
              <span class="AuthorInfo"><span class="MItem RoleTitle">Member</span></span>
            </div>
          </div>
          <div class="Message userContent"><p id="comment-body">Thanks for running the giveaway again.</p></div>
          <div class="ThankedByBox" id="thanked-by"><span class="ThankedBy">Thanked by <span>2</span></span><a href="/profile/dsbnoob">dsbnoob</a> <a href="/profile/noob404">noob404</a></div>
        </div>
      </div>
    `

    walkAndLabelElement(document.body, "w1", structuredClone(DEFAULT_CONFIG))

    const has = (id: string, attribute: string) =>
      document.getElementById(id)!.hasAttribute(attribute)
    const unlabeled = [
      "page-description",
      "category-description",
      "search-title",
      "search-summary",
      "author-wrap",
      "comment-body",
      "panel-heading",
    ].filter((id) => !has(id, PARAGRAPH_ATTRIBUTE))
    const walkedNames = ["author", "username", "thanked-by", "participants"].filter((id) =>
      has(id, WALKED_ATTRIBUTE),
    )

    expect(unlabeled).toEqual([])
    expect(walkedNames).toEqual([])
  })

  it("keeps X usernames excluded when a nested span matches a broad include selector", () => {
    setHost("x.com")
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="User-Name" id="user-name">
          <div class="css-175oi2r">
            <span id="display-name" style="-webkit-line-clamp: 1">Read Frog</span>
            <span id="handle">@read_frog</span>
          </div>
        </div>
        <div data-testid="tweetText" id="tweet-text">
          <span>Translate this tweet</span>
        </div>
      </article>
    `

    walkAndLabelElement(document.body, "w1", structuredClone(DEFAULT_CONFIG))

    expect(document.querySelector("#user-name")!.hasAttribute(WALKED_ATTRIBUTE)).toBe(false)
    expect(document.querySelector("#display-name")!.hasAttribute(WALKED_ATTRIBUTE)).toBe(false)
    expect(document.querySelector("#display-name")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(false)
    expect(document.querySelector("#handle")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(false)
    expect(document.querySelector("#tweet-text")!.hasAttribute(WALKED_ATTRIBUTE)).toBe(true)
    expect(document.querySelector("#tweet-text")!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
  })

  // X Articles in the updated Tailwind web app render without
  // data-testid="twitterArticleReadView"; prose lives under
  // [data-article-part="title"] and [data-article-part="body"].
  it("labels X Articles in status view and excludes code block chrome", () => {
    setUrl("https://x.com/_philschmid/status/2125579472594223340")
    document.body.innerHTML = `
      <main>
        <article class="flex flex-col gap-1">
          <div id="author-name">Philipp Schmid</div>
          <div dir="auto" class="max-w-full text-lead font-normal text-primary whitespace-pre-wrap" id="intro-post"><span>Here are 5 things I changed.</span></div>
          <h1 dir="auto" data-article-part="title" class="font-article" id="article-title">5 Habits i changed when working with Gemini 4 Neon</h1>
          <div data-article-part="byline"><span id="read-time">6 min read</span></div>
          <div data-article-part="body">
            <style>.x-article-body {}</style>
            <div class="x-article-body">
              <div class="contents">
                <p class="font-article whitespace-pre-wrap" id="article-p"><span>When you use a coding agent every day, your prompt is only a small part.</span></p>
                <h3 class="font-article" id="article-h3"><strong>Remove strict rules</strong></h3>
                <blockquote class="font-article" id="article-quote"><span>A short quote inside the article.</span></blockquote>
                <ul><li class="font-article" id="article-li">Keep your global rules short.</li></ul>
                <figure><figcaption id="article-caption">Legacy vs lean stack</figcaption></figure>
                <div class="x-article-code">
                  <div><span class="x-article-code-font" id="code-lang">markdown</span><button aria-label="Copy code" id="code-copy">Copy</button></div>
                  <div class="x-article-code-body"><pre class="highlights"><code id="code-body">const x = 1</code></pre></div>
                </div>
              </div>
            </div>
          </div>
        </article>
      </main>
      <div id="S:1" style="display: none">
        <h1 dir="auto" data-article-part="title" id="ssr-duplicate-title">5 Habits i changed when working with Gemini 4 Neon</h1>
      </div>
    `

    walkAndLabelElement(document.body, "w1", structuredClone(DEFAULT_CONFIG))

    for (const id of [
      "intro-post",
      "article-title",
      "article-p",
      "article-h3",
      "article-quote",
      "article-li",
      "article-caption",
    ]) {
      expect(document.getElementById(id)!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
    }

    for (const id of [
      "author-name",
      "read-time",
      "code-lang",
      "code-copy",
      "code-body",
      "ssr-duplicate-title",
    ]) {
      expect(document.getElementById(id)!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(false)
    }
    expect(document.getElementById("code-lang")!.hasAttribute(WALKED_ATTRIBUTE)).toBe(false)
  })

  // X Articles in focus mode (/article/...) render outside <main> and <article>,
  // and may embed tweet cards (<article>) inside [data-article-part="body"].
  it("labels X Articles in focus mode and excludes embedded post chrome", () => {
    setUrl("https://x.com/poteto/article/2069824386283319343")
    document.body.innerHTML = `
      <div class="bg-primary min-h-dvh w-full">
        <div class="contents">
          <h1 dir="auto" data-article-part="title" class="font-article" id="focus-title">Loops You Can Trust</h1>
          <div data-article-part="byline"><span id="focus-read-time">12 min read</span></div>
          <div data-article-part="body">
            <div class="x-article-body">
              <div class="contents">
                <p class="font-article whitespace-pre-wrap" id="focus-p"><span>The best way to manage agents starts with a three minute egg.</span></p>
              </div>
              <div class="my-6">
                <div role="link">
                  <article class="flex flex-col gap-1">
                    <div class="x-middot-group">
                      <a href="/systematicls"><div dir="auto" id="embedded-author">sysls</div></a>
                      <a href="/systematicls"><span id="embedded-handle">@systematicls</span></a>
                      <a href="/systematicls/status/2068744484259827902" id="embedded-date">Jun 21</a>
                    </div>
                    <div dir="auto" class="text-body whitespace-pre-wrap" id="embedded-post"><span>Being a great agentic engineer is actually just being a great manager.</span> <button id="embedded-show-more">Show more</button></div>
                    <div role="group">
                      <div data-engagement-action="generic"><button aria-label="View count"><span class="x-animated-count-visual" id="embedded-views">25K</span></button></div>
                    </div>
                  </article>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `
    const config = structuredClone(DEFAULT_CONFIG)

    walkAndLabelElement(document.body, "w1", config)

    for (const id of ["focus-title", "focus-p", "embedded-post"]) {
      expect(document.getElementById(id)!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(true)
    }

    for (const id of [
      "focus-read-time",
      "embedded-author",
      "embedded-handle",
      "embedded-date",
      "embedded-show-more",
      "embedded-views",
    ]) {
      expect(document.getElementById(id)!.hasAttribute(PARAGRAPH_ATTRIBUTE)).toBe(false)
    }

    for (const id of ["embedded-author", "embedded-date", "embedded-show-more", "embedded-views"]) {
      expect(document.getElementById(id)!.hasAttribute(WALKED_ATTRIBUTE)).toBe(false)
    }

    const embeddedText = extractTextContent(document.getElementById("embedded-post")!, config)
    expect(embeddedText).toContain("Being a great agentic engineer")
    expect(embeddedText).not.toContain("Show more")
  })
})
