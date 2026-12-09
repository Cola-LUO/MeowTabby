import { IconX } from "@tabler/icons-react"
import { useAtom, useSetAtom } from "jotai"
import { useState } from "react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/base-ui/dropdown-menu"
import { SELECTION_CONTENT_OVERLAY_LAYERS } from "@/entrypoints/selection.content/overlay-layers"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { i18n } from "@/utils/i18n"
import { addSitePattern } from "@/utils/url"
import { shadowWrapper } from "../mount-selection-ui"
import { hideSelectionToolbarUntilReloadAtom } from "./atoms"

export const DropEvent = "rf-dropdown-change"

export function CloseButton() {
  const [selectionToolbar, setSelectionToolbar] = useAtom(configFieldsAtomMap.selectionToolbar)
  const hideUntilReload = useSetAtom(hideSelectionToolbarUntilReloadAtom)
  const [isDropdownOpen, setIsDropdownOpen] = useState(false)

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <DropdownMenu
      open={isDropdownOpen}
      onOpenChange={(open) => {
        setIsDropdownOpen(open)
        window.dispatchEvent(new CustomEvent(DropEvent, { detail: { open } }))
      }}
    >
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            title={i18n.t("options.selectionToolbar.closeMenu.title")}
            className={`absolute -top-1 -right-1 cursor-pointer rounded-full border border-border bg-neutral-100 dark:bg-neutral-900 ${isDropdownOpen ? "block" : "hidden group-hover:block"}`}
            onMouseDown={handleMouseDown}
          />
        }
      >
        <IconX className="h-3 w-3 text-neutral-400 dark:text-neutral-600" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        container={shadowWrapper}
        align="start"
        side="right"
        className={`${SELECTION_CONTENT_OVERLAY_LAYERS.selectionOverlay} w-fit! whitespace-nowrap`}
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {i18n.t("options.selectionToolbar.closeMenu.title")}
          </DropdownMenuLabel>
          <DropdownMenuItem onMouseDown={handleMouseDown} onClick={hideUntilReload}>
            {i18n.t("options.selectionToolbar.closeMenu.untilReload")}
          </DropdownMenuItem>
          {window.location.hostname && (
            <DropdownMenuItem
              title={window.location.hostname}
              onMouseDown={handleMouseDown}
              onClick={() => {
                void setSelectionToolbar({
                  disabledSelectionToolbarPatterns: addSitePattern(
                    selectionToolbar.disabledSelectionToolbarPatterns ?? [],
                    window.location.hostname,
                  ),
                })
              }}
            >
              {i18n.t("options.selectionToolbar.closeMenu.onSite")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onMouseDown={handleMouseDown}
            onClick={() => {
              void setSelectionToolbar({ visible: false })
            }}
          >
            {i18n.t("options.selectionToolbar.closeMenu.onAllSites")}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <p className="max-w-64 px-1.5 py-1 text-xs whitespace-normal text-muted-foreground">
          {i18n.t("options.selectionToolbar.closeMenu.restoreHint", [
            `${i18n.t("popup.options")} → ${i18n.t("options.selectionToolbar.title")}`,
          ])}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
