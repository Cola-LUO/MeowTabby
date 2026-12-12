// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest"
import { decorateTranslationNode } from "../decorate-translation"

const ensureCustomCSSMock = vi.fn<(root: Document | ShadowRoot, css: string) => Promise<void>>(
  async () => {},
)
const ensurePresetStylesMock = vi.fn<(root: Document | ShadowRoot) => void>()

vi.mock("../style-injector", () => ({
  ensureCustomCSS: (root: Document | ShadowRoot, css: string) => ensureCustomCSSMock(root, css),
  ensurePresetStyles: (root: Document | ShadowRoot) => ensurePresetStylesMock(root),
}))

describe("decorateTranslationNode", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = ""
  })

  it("sets and clears the font style attribute in preset mode", async () => {
    const node = document.createElement("span")
    document.body.appendChild(node)

    await decorateTranslationNode(node, {
      preset: "textColor",
      fontStyle: "adaptiveGreenKaiti",
      isCustom: false,
      customCSS: null,
    })

    expect(node.dataset.meowtabbyCustomTranslationStyle).toBe("textColor")
    expect(node.dataset.meowtabbyTranslationFontStyle).toBe("adaptiveGreenKaiti")
    expect(ensurePresetStylesMock).toHaveBeenCalledWith(document)

    await decorateTranslationNode(node, {
      preset: "textColor",
      fontStyle: "default",
      isCustom: false,
      customCSS: null,
    })

    expect(node.dataset.meowtabbyTranslationFontStyle).toBeUndefined()

    await decorateTranslationNode(node, {
      preset: "textColor",
      fontStyle: "adaptiveRedKaiti",
      isCustom: false,
      customCSS: null,
    })

    expect(node.dataset.meowtabbyTranslationFontStyle).toBe("adaptiveRedKaiti")
  })

  it("injects preset styles for adaptiveGreenKaiti even when custom CSS is enabled", async () => {
    const node = document.createElement("span")
    document.body.appendChild(node)

    await decorateTranslationNode(node, {
      preset: "textColor",
      fontStyle: "adaptiveGreenKaiti",
      isCustom: true,
      customCSS: "[data-meowtabby-custom-translation-style='custom'] { opacity: 0.9; }",
    })

    expect(node.dataset.meowtabbyCustomTranslationStyle).toBe("custom")
    expect(node.dataset.meowtabbyTranslationFontStyle).toBe("adaptiveGreenKaiti")
    expect(ensureCustomCSSMock).toHaveBeenCalledTimes(1)
    expect(ensurePresetStylesMock).toHaveBeenCalledWith(document)
  })
})
