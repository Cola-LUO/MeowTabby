import { browser } from "#imports"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/base-ui/tooltip"
import {
  PDF_TRANSLATE_OPTIONS_ROUTE,
  PDF_TRANSLATE_PAGE_PATH,
} from "@/utils/constants/pdf-translate"
import { i18n } from "@/utils/i18n"
import { openOptionsPage } from "@/utils/navigation"
import { looksLikePdfUrl } from "@/utils/pdf-detect"

function PdfRibbonIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="1em"
      height="1em"
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path d="M0 0h16v16H0z" fill="none" />
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M2.8 14.34c1.81-1.25 3.02-3.16 3.91-5.5c.9-2.33 1.86-4.33 1.44-6.63c-.06-.36-.57-.73-.83-.7c-1.02.06-.95 1.21-.85 1.9c.24 1.71 1.56 3.7 2.84 5.56c1.27 1.87 2.32 2.16 3.78 2.26c.5.03 1.25-.14 1.37-.58c.77-2.8-9.02-.54-12.28 2.08c-.4.33-.86 1-.6 1.46c.2.36.87.4 1.23.15h0Z"
      />
    </svg>
  )
}

export function PdfTranslateButton() {
  const handleClick = async () => {
    const viewerUrl = browser.runtime.getURL(PDF_TRANSLATE_PAGE_PATH)
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
    // PDF 页直达对照翻译；其他页打开设置页并定位到「PDF 翻译」入口分页。
    // 不带 to 参数 → 目标语走扩展自己的设置（与其他功能默认一致）。
    if (tab?.url && looksLikePdfUrl(tab.url)) {
      await browser.tabs.create({ url: `${viewerUrl}?url=${encodeURIComponent(tab.url)}` })
      return
    }
    await openOptionsPage({ route: PDF_TRANSLATE_OPTIONS_ROUTE })
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            onClick={handleClick}
            aria-label={i18n.t("popup.pdfTranslate.tooltip")}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[linear-gradient(135deg,#FFC44D_0%,#FFA01A_100%)] px-2.5 text-[12px] font-medium text-[#262629] transition-transform duration-150 ease-out active:scale-[0.97]"
          />
        }
      >
        <PdfRibbonIcon className="size-3.5" />
        <span>PDF</span>
      </TooltipTrigger>
      <TooltipContent className="max-w-[200px] text-wrap">
        {i18n.t("popup.pdfTranslate.tooltip")}
      </TooltipContent>
    </Tooltip>
  )
}
