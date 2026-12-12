export const DEFAULT_TRANSLATION_NODE_STYLE = "default"
export const TRANSLATION_NODE_STYLE_ON_INSTALLED = "textColor"

export const TRANSLATION_NODE_STYLE = [
  DEFAULT_TRANSLATION_NODE_STYLE,
  "blur",
  "blockquote",
  "weakened",
  "dashedLine",
  "border",
  "textColor",
  "background",
] as const

export const DEFAULT_TRANSLATION_FONT_STYLE = "default"

export const TRANSLATION_FONT_STYLES = [
  DEFAULT_TRANSLATION_FONT_STYLE,
  "adaptiveGreenKaiti",
  "adaptiveRedKaiti",
] as const

export const CUSTOM_TRANSLATION_NODE_ATTRIBUTE = "meowtabby-custom-translation-style"
export const TRANSLATION_FONT_STYLE_ATTRIBUTE = "meowtabby-translation-font-style"
