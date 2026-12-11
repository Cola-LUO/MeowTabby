import type { TranslationNodeStyleConfig } from "@/types/config/translate"
import { camelCase } from "case-anything"
import { translationNodeStylePresetSchema } from "@/types/config/translate"
import {
  CUSTOM_TRANSLATION_NODE_ATTRIBUTE,
  DEFAULT_TRANSLATION_FONT_STYLE,
  TRANSLATION_FONT_STYLE_ATTRIBUTE,
} from "@/utils/constants/translation-node-style"
import { getContainingShadowRoot } from "../../dom/node"
import { ensureCustomCSS, ensurePresetStyles } from "./style-injector"

const customTranslationNodeAttribute = camelCase(CUSTOM_TRANSLATION_NODE_ATTRIBUTE)
const translationFontStyleAttribute = camelCase(TRANSLATION_FONT_STYLE_ATTRIBUTE)

export async function decorateTranslationNode(
  translatedNode: HTMLElement,
  styleConfig: TranslationNodeStyleConfig,
): Promise<void> {
  if (translationNodeStylePresetSchema.safeParse(styleConfig.preset).error) return

  const fontStyle = styleConfig.fontStyle ?? DEFAULT_TRANSLATION_FONT_STYLE
  if (fontStyle !== DEFAULT_TRANSLATION_FONT_STYLE) {
    translatedNode.dataset[translationFontStyleAttribute] = fontStyle
  } else {
    delete translatedNode.dataset[translationFontStyleAttribute]
  }

  const root = getContainingShadowRoot(translatedNode) ?? document

  if (styleConfig.isCustom && styleConfig.customCSS) {
    translatedNode.dataset[customTranslationNodeAttribute] = "custom"
    await ensureCustomCSS(root, styleConfig.customCSS)
    if (fontStyle !== DEFAULT_TRANSLATION_FONT_STYLE) {
      ensurePresetStyles(root)
    }
    return
  }

  translatedNode.dataset[customTranslationNodeAttribute] = styleConfig.preset
  ensurePresetStyles(root)
}
