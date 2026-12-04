import type { WebPageContext } from "@/types/content"
import { getDocumentDescription } from "@/utils/content/metadata"
import { logger } from "@/utils/logger"
import { truncateWebPageContent, WEB_PAGE_CONTENT_CHAR_LIMIT } from "./webpage-content"

export interface CachedWebPageContext extends WebPageContext {
  url: string
  webContent: string
}

let cachedWebPageContext: CachedWebPageContext | null = null

/**
 * The build in progress, shared by every caller that arrives while it runs.
 * Page translation asks for the context once per paragraph, and the first
 * screen starts all of its paragraphs at once. Each build clones and parses the
 * whole document, so without this every one of them ran its own.
 */
let pendingWebPageContext: { url: string; promise: Promise<CachedWebPageContext> } | null = null
let defuddleModule: Promise<typeof import("defuddle/full")> | undefined

function isInPageAnchorChange(prevUrl: string, nextUrl: string): boolean {
  return prevUrl !== nextUrl && prevUrl.split("#")[0] === nextUrl.split("#")[0]
}

function createDefuddleSnapshotDocument() {
  const clonedDoc = document.implementation.createHTMLDocument(document.title)
  clonedDoc.documentElement.innerHTML = document.documentElement.outerHTML
  return clonedDoc
}

function keepLeadingText(node: Node, budget: number) {
  let remaining = budget
  for (const child of Array.from(node.childNodes)) {
    if (remaining <= 0) {
      child.remove()
      continue
    }
    const length = (child.textContent ?? "").replace(/\s+/g, " ").length
    if (length > remaining) {
      keepLeadingText(child, remaining)
    }
    remaining -= length
  }
}

function flattenNestedTables(root: Element) {
  for (const table of Array.from(root.querySelectorAll<HTMLTableElement>("table table"))) {
    const block = table.ownerDocument.createElement("div")
    if (table.caption) {
      block.append(...table.caption.childNodes)
    }
    for (const row of Array.from(table.rows)) {
      for (const cell of Array.from(row.cells)) {
        const cellBlock = table.ownerDocument.createElement("div")
        cellBlock.append(...cell.childNodes)
        block.append(cellBlock)
      }
    }
    table.replaceWith(block)
  }
}

function prepareMarkdownSource(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html")
  keepLeadingText(doc.body, WEB_PAGE_CONTENT_CHAR_LIMIT)
  flattenNestedTables(doc.body)
  return doc.body.innerHTML
}

async function extractWebpageContent(url: string): Promise<string> {
  let snapshotDoc: Document | undefined
  try {
    snapshotDoc = createDefuddleSnapshotDocument()
    const { default: Defuddle, createMarkdownContent } = await (defuddleModule ??=
      import("defuddle/full").catch((error: unknown) => {
        defuddleModule = undefined
        throw error
      }))
    const result = new Defuddle(snapshotDoc, {
      url,
      useAsync: false,
    }).parse()

    if (result.content) {
      return createMarkdownContent(prepareMarkdownSource(result.content), url)
    }
  } catch (error) {
    logger.warn("Defuddle parsing failed, falling back to body text:", error)
  }
  return (snapshotDoc ?? document).body?.textContent || ""
}

export async function getOrCreateWebPageContext(): Promise<CachedWebPageContext | null> {
  if (typeof window === "undefined" || typeof document === "undefined") return null

  const currentUrl = window.location.href
  if (
    cachedWebPageContext &&
    (cachedWebPageContext.url === currentUrl ||
      isInPageAnchorChange(cachedWebPageContext.url, currentUrl))
  ) {
    cachedWebPageContext = { ...cachedWebPageContext, url: currentUrl }
    return cachedWebPageContext
  }

  if (
    pendingWebPageContext &&
    (pendingWebPageContext.url === currentUrl ||
      isInPageAnchorChange(pendingWebPageContext.url, currentUrl))
  ) {
    return await pendingWebPageContext.promise
  }

  const pending = { url: currentUrl, promise: buildWebPageContext(currentUrl) }
  pendingWebPageContext = pending
  try {
    const context = await pending.promise
    // A build started for a newer URL meanwhile is the one to keep.
    if (pendingWebPageContext === pending) {
      cachedWebPageContext = context
    }
    return context
  } finally {
    if (pendingWebPageContext === pending) {
      pendingWebPageContext = null
    }
  }
}

async function buildWebPageContext(url: string): Promise<CachedWebPageContext> {
  return {
    url,
    webTitle: document.title || "",
    webDescription: getDocumentDescription(document),
    webContent: truncateWebPageContent(await extractWebpageContent(url)),
  }
}
