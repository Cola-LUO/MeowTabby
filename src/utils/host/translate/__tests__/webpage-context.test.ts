// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest"

const { mockCreateMarkdownContent, mockDefuddleConstructor, mockParse, mockWarn } = vi.hoisted(
  () => ({
    mockCreateMarkdownContent: vi.fn<(...args: any[]) => any>(),
    mockDefuddleConstructor: vi.fn<(...args: any[]) => any>(),
    mockParse: vi.fn<(...args: any[]) => any>(),
    mockWarn: vi.fn<(...args: any[]) => any>(),
  }),
)

vi.mock("@/utils/logger", () => ({
  logger: {
    warn: mockWarn,
  },
}))

vi.mock("defuddle/full", () => ({
  __esModule: true,
  createMarkdownContent: mockCreateMarkdownContent,
  default: class MockDefuddle {
    constructor(...args: unknown[]) {
      mockDefuddleConstructor(...args)
    }

    parse() {
      return mockParse()
    }
  },
}))

async function loadModule() {
  vi.resetModules()
  return await import("../webpage-context")
}

describe("getOrCreateWebPageContext", () => {
  beforeEach(() => {
    mockDefuddleConstructor.mockReset()
    mockCreateMarkdownContent.mockReset()
    mockParse.mockReset()
    mockWarn.mockReset()

    mockParse.mockReturnValue({ content: "<h1>Readable page body</h1>" })
    mockCreateMarkdownContent.mockReturnValue("# Readable page body")

    document.head.innerHTML = ""
    document.title = "Original Title"
    document.body.innerHTML = "<main>Page body</main>"
    window.history.replaceState({}, "", "/article")
  })

  it("keeps the original title stable on the same URL", async () => {
    const { getOrCreateWebPageContext } = await loadModule()

    const first = await getOrCreateWebPageContext()

    document.title = "Translated Browser Title"
    const second = await getOrCreateWebPageContext()

    expect(first?.webTitle).toBe("Original Title")
    expect(first?.webContent).toBe("# Readable page body")
    expect(second).toEqual({
      url: first?.url,
      webTitle: "Original Title",
      webDescription: "",
      webContent: first?.webContent,
    })
    expect(mockDefuddleConstructor).toHaveBeenCalledTimes(1)
  })

  it("builds the context once for callers that arrive while it is being built", async () => {
    const { getOrCreateWebPageContext } = await loadModule()

    // The first screen of a page starts all of its paragraphs at once.
    const results = await Promise.all(Array.from({ length: 5 }, () => getOrCreateWebPageContext()))

    expect(mockDefuddleConstructor).toHaveBeenCalledTimes(1)
    for (const result of results) {
      expect(result).toBe(results[0])
    }

    await getOrCreateWebPageContext()
    expect(mockDefuddleConstructor).toHaveBeenCalledTimes(1)
  })

  it("does not hand a build for the previous URL to a caller on the new one", async () => {
    const { getOrCreateWebPageContext } = await loadModule()

    const firstUrl = window.location.href
    const first = getOrCreateWebPageContext()
    document.title = "Next Article Title"
    window.history.replaceState({}, "", "/article-2")
    const second = getOrCreateWebPageContext()

    expect(await first).toMatchObject({ url: firstUrl, webTitle: "Original Title" })
    expect((await second)?.webTitle).toBe("Next Article Title")
    expect((await second)?.url).toBe(window.location.href)
    expect(mockDefuddleConstructor).toHaveBeenCalledTimes(2)
    expect(mockDefuddleConstructor).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Original Title" }),
      expect.objectContaining({ url: firstUrl }),
    )

    // The newer build is the one kept.
    expect(await getOrCreateWebPageContext()).toEqual(await second)
    expect(mockDefuddleConstructor).toHaveBeenCalledTimes(2)
  })

  it("extracts webpage content with Defuddle and converts it to markdown", async () => {
    const { getOrCreateWebPageContext } = await loadModule()

    const result = await getOrCreateWebPageContext()

    expect(result?.webContent).toBe("# Readable page body")
    expect(mockDefuddleConstructor).toHaveBeenCalledWith(
      expect.objectContaining({ title: document.title }),
      {
        url: window.location.href,
        useAsync: false,
      },
    )
    expect(mockCreateMarkdownContent).toHaveBeenCalledWith(
      "<h1>Readable page body</h1>",
      window.location.href,
    )
  })

  it("converts only the leading content that fits the context limit", async () => {
    const leading = `<p>${"a".repeat(1500)}</p><p>${"b".repeat(1500)}</p>`
    const cladogram =
      '<table class="clade"><tr><td>'.repeat(20) + "Anura" + "</td></tr></table>".repeat(20)
    mockParse.mockReturnValueOnce({
      content: `<article>${leading}<h2>Phylogeny</h2>${cladogram}</article>`,
    })
    const { getOrCreateWebPageContext } = await loadModule()

    await getOrCreateWebPageContext()

    expect(mockCreateMarkdownContent).toHaveBeenCalledWith(
      `<article>${leading}</article>`,
      window.location.href,
    )
  })

  it("flattens tables nested inside other tables before converting to markdown", async () => {
    const cladogram =
      '<table class="clade"><tr><td>'.repeat(20) + "Anura" + "</td></tr></table>".repeat(20)
    mockParse.mockReturnValueOnce({ content: `<article><p>Frogs</p>${cladogram}</article>` })
    const { getOrCreateWebPageContext } = await loadModule()

    await getOrCreateWebPageContext()

    const markdownSource = String(mockCreateMarkdownContent.mock.lastCall?.[0])
    expect(markdownSource.match(/<table/g)).toHaveLength(1)
    expect(markdownSource).toContain("Anura")
  })

  it("reads webpage description from meta tags", async () => {
    document.head.innerHTML = `<meta name="description" content="  Article   description  ">`
    const { getOrCreateWebPageContext } = await loadModule()

    const result = await getOrCreateWebPageContext()

    expect(result?.webDescription).toBe("Article description")
  })

  it("refreshes the cached title and content after the URL changes", async () => {
    const { getOrCreateWebPageContext } = await loadModule()

    const first = await getOrCreateWebPageContext()

    document.title = "Next Article Title"
    document.body.innerHTML = "<main>Next article body</main>"
    mockCreateMarkdownContent.mockReturnValueOnce("## Next readable page body")
    window.history.replaceState({}, "", "/article-2")

    const second = await getOrCreateWebPageContext()

    expect(first?.webTitle).toBe("Original Title")
    expect(second?.webTitle).toBe("Next Article Title")
    expect(second?.webContent).toBeTruthy()
    expect(second?.webContent).not.toBe(first?.webContent)
  })

  it("truncates webpage content to the shared limit when caching a new URL", async () => {
    const { getOrCreateWebPageContext } = await loadModule()

    const longContent = "x".repeat(2100)
    document.body.innerHTML = `<main>${longContent}</main>`
    mockCreateMarkdownContent.mockReturnValueOnce(longContent)

    const result = await getOrCreateWebPageContext()

    expect(result?.webContent).toHaveLength(2000)
    expect(result?.webContent).toBe(longContent.slice(0, 2000))
  })

  it("drops an emoji the content limit would split in half", async () => {
    const { getOrCreateWebPageContext } = await loadModule()

    const longContent = `${"x".repeat(1999)}😀${"y".repeat(100)}`
    mockCreateMarkdownContent.mockReturnValueOnce(longContent)

    const result = await getOrCreateWebPageContext()

    expect(result?.webContent).toBe("x".repeat(1999))
  })

  it("falls back to body text when Defuddle parsing fails", async () => {
    mockParse.mockImplementationOnce(() => {
      throw new Error("parse failed")
    })
    document.body.innerHTML = "<main>Fallback body text</main>"
    const { getOrCreateWebPageContext } = await loadModule()

    const result = await getOrCreateWebPageContext()

    expect(result?.webContent).toBe("Fallback body text")
    expect(mockWarn).toHaveBeenCalledWith(
      "Defuddle parsing failed, falling back to body text:",
      expect.any(Error),
    )
  })
})
