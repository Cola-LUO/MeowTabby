import type { CSSProperties } from "react"
import type { TranslationFontStyle } from "@/types/config/translate"
import { useAtom } from "jotai"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/base-ui/select"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import {
  DEFAULT_TRANSLATION_FONT_STYLE,
  TRANSLATION_FONT_STYLES,
} from "@/utils/constants/translation-node-style"
import { i18n } from "@/utils/i18n"
import { SELECT_CONTENT_PROPS } from "../../../components/select-content-props"

const FONT_STYLE_PREVIEW_STYLES: Record<TranslationFontStyle, CSSProperties> = {
  default: {
    color: "oklch(0.693 0.17 162.48)",
    fontFamily: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  },
  adaptiveGreenKaiti: {
    color: "color-mix(in oklch, #00BB7C 65%, oklch(from currentColor l 0.157 160.32))",
    fontFamily: '"Kaiti SC", "STKaiti", "KaiTi", "楷体", serif',
  },
  adaptiveRedKaiti: {
    color: "color-mix(in oklch, #ff0000 85%, oklch(from currentColor l 0.157 160.32))",
    fontFamily: '"Kaiti SC", "STKaiti", "KaiTi", "楷体", serif',
  },
}

/** Bare font-style control. Callers own the surrounding label and layout. */
export function FontStyleSelect() {
  const [translateConfig, setTranslateConfig] = useAtom(configFieldsAtomMap.pageTranslation)
  const { translationNodeStyle } = translateConfig
  const fontStyle = translationNodeStyle.fontStyle ?? DEFAULT_TRANSLATION_FONT_STYLE

  return (
    <Select
      value={fontStyle}
      onValueChange={(nextFontStyle: TranslationFontStyle | null) => {
        if (!nextFontStyle) return
        void setTranslateConfig({
          translationNodeStyle: { ...translationNodeStyle, fontStyle: nextFontStyle },
        })
      }}
    >
      <SelectTrigger size="sm">
        <SelectValue render={<span style={FONT_STYLE_PREVIEW_STYLES[fontStyle]} />}>
          {i18n.t(`options.translation.translationStyle.fontStyleOption.${fontStyle}`)}
        </SelectValue>
      </SelectTrigger>
      <SelectContent {...SELECT_CONTENT_PROPS}>
        <SelectGroup>
          {TRANSLATION_FONT_STYLES.map((option) => (
            <SelectItem key={option} value={option}>
              <span style={FONT_STYLE_PREVIEW_STYLES[option]}>
                {i18n.t(`options.translation.translationStyle.fontStyleOption.${option}`)}
              </span>
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
