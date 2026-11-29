import { Icon } from "@iconify/react"
import { UserAccountMenuPopup } from "@/components/user-account-menu"
import { i18n } from "@/utils/i18n"
import { openOptionsPage } from "@/utils/navigation"
import { version } from "../../../package.json"
import { AISmartContext } from "./components/ai-smart-context"
import { AlwaysTranslate } from "./components/always-translate"
import LanguageOptionsSelector from "./components/language-options-selector"
import { MoreMenu } from "./components/more-menu"
import Hotkey from "./components/node-translation-hotkey-selector"
import { PdfTranslateButton } from "./components/pdf-translate-button"
import ProvidersField from "./components/providers-field"
import { SiteControlToggle } from "./components/site-control-toggle"
import TranslateButton from "./components/translate-button"
import TranslatePromptSelector from "./components/translate-prompt-selector"
import { TranslationHubButton } from "./components/translation-hub-button"
import TranslationModeSelector from "./components/translation-mode-selector"

function App() {
  return (
    <>
      <div className="flex flex-col gap-4 bg-background bg-[radial-gradient(175px_135px_at_94%_3%,rgba(255,176,59,0.18)_0%,rgba(255,176,59,0.05)_55%,transparent_100%)] px-6 pt-5 pb-4 text-[#262629] dark:bg-[radial-gradient(175px_135px_at_94%_3%,rgba(255,176,59,0.14)_0%,rgba(255,176,59,0.04)_55%,transparent_100%)] dark:text-[#ececee]">
        {/* gap-2 + a non-shrinking icon rail is what bounds the account menu:
            whatever is left of the 320px popup is its width, and a long display
            name ellipses inside that instead of pushing the icons off. */}
        <div className="flex items-center justify-between gap-2">
          <UserAccountMenuPopup />
          <div className="flex shrink-0 items-center gap-1.5">
            <PdfTranslateButton />
            <TranslationHubButton />
          </div>
        </div>
        <LanguageOptionsSelector />
        <ProvidersField />
        <TranslatePromptSelector />
        <div className="flex w-full items-center gap-2">
          <TranslationModeSelector />
          <TranslateButton className="min-w-0 flex-1" />
        </div>
        <SiteControlToggle />
        <AlwaysTranslate />
        <Hotkey />
        <AISmartContext />
      </div>
      <div className="flex items-center justify-between bg-neutral-200 px-2 py-1 text-[#262629] dark:bg-neutral-800 dark:text-[#ececee]">
        <button
          type="button"
          className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 hover:bg-neutral-300 dark:hover:bg-neutral-700"
          onClick={() => {
            void openOptionsPage()
          }}
        >
          <Icon icon="tabler:settings" className="size-4" strokeWidth={1.6} />
          <span className="text-[13px] font-medium">{i18n.t("popup.options")}</span>
        </button>
        <span className="text-sm text-neutral-500 dark:text-neutral-400">{version}</span>
        <MoreMenu />
      </div>
    </>
  )
}

export default App
