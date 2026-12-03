import { browser, storage } from "#imports"
import { getSelectionToolbarHiddenKey } from "@/utils/constants/storage-keys"
import { logger } from "@/utils/logger"
import { onMessage, sendMessage } from "@/utils/message"

/** 临时隐藏按标签页保存在 session 中，后台重启后仍保留；主框架导航时清除。 */
export async function isSelectionToolbarHiddenInTab(tabId: number): Promise<boolean> {
  return (await storage.getItem<boolean>(getSelectionToolbarHiddenKey(tabId))) === true
}

function clearSelectionToolbarHidden(tabId: number) {
  void storage.removeItem(getSelectionToolbarHiddenKey(tabId))
}

export function setupSelectionToolbarHiddenUntilReload() {
  onMessage("hideSelectionToolbarUntilReload", async ({ sender }) => {
    const tabId = sender.tab?.id
    if (tabId === undefined) return
    await storage.setItem<boolean>(getSelectionToolbarHiddenKey(tabId), true)
    // 通知标签页中的全部框架，包括发起隐藏的框架。
    void sendMessage("selectionToolbarHiddenUntilReload", undefined, tabId).catch((error) =>
      logger.log("Failed to hide the selection toolbar in the tab's frames", { error }),
    )
  })

  onMessage("isSelectionToolbarHiddenUntilReload", async ({ sender }) => {
    const tabId = sender.tab?.id
    // 预渲染页面属于下一页，不继承当前页面的隐藏状态。
    const prerendering = "documentLifecycle" in sender && sender.documentLifecycle === "prerender"
    return tabId !== undefined && !prerendering && (await isSelectionToolbarHiddenInTab(tabId))
  })

  browser.tabs.onRemoved.addListener(clearSelectionToolbarHidden)
  browser.webNavigation.onCommitted.addListener((details) => {
    if (details.frameId === 0) clearSelectionToolbarHidden(details.tabId)
  })
}
