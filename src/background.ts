// Plasmo background service worker
// Context menu, side panel, and on-demand script injection (no persistent content scripts)

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "firecrawl-coupon-search",
    title: "Search for coupons with Firecrawl",
    contexts: ["editable"]
  })

  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
})

// ── Context menu click ────────────────────────────────────────────────────────

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "firecrawl-coupon-search" && tab?.id) {
    const tabId = tab.id

    // Inject a tiny script that marks the currently focused input for later use
    chrome.scripting.executeScript({
      target: { tabId, frameIds: [info.frameId ?? 0] },
      func: () => {
        // Tag the active element so we can find it later
        const el = document.activeElement
        if (
          el instanceof HTMLInputElement ||
          el instanceof HTMLTextAreaElement
        ) {
          el.dataset.firecrawlTarget = "true"
        }
      }
    })

    // Store context (fire-and-forget)
    chrome.storage.session.set({
      activeContext: {
        tabId,
        frameId: info.frameId ?? 0,
        url: tab.url || "",
        pageTitle: tab.title || "",
        timestamp: Date.now()
      }
    })

    // Open side panel — must be synchronous within user gesture
    chrome.sidePanel.open({ tabId })
  }
})

// ── Message handler ───────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "APPLY_COUPON") {
    chrome.storage.session.get("activeContext", (result) => {
      const ctx = result.activeContext
      if (!ctx) {
        sendResponse({ success: false, method: "none" })
        return
      }

      // Inject a script that finds the tagged input and sets its value
      chrome.scripting.executeScript(
        {
          target: { tabId: ctx.tabId, frameIds: [ctx.frameId] },
          func: (code: string) => {
            const el =
              document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
                '[data-firecrawl-target="true"]'
              )

            if (!el) return { success: false, method: "none" }

            // Use native setter to trigger React / Vue / Angular change detection
            const setter =
              Object.getOwnPropertyDescriptor(
                HTMLInputElement.prototype,
                "value"
              )?.set ??
              Object.getOwnPropertyDescriptor(
                HTMLTextAreaElement.prototype,
                "value"
              )?.set

            if (setter) {
              setter.call(el, code)
            } else {
              el.value = code
            }

            el.dispatchEvent(new Event("input", { bubbles: true }))
            el.dispatchEvent(new Event("change", { bubbles: true }))

            return { success: true, method: "input" }
          },
          args: [message.code]
        },
        (results) => {
          const result = results?.[0]?.result
          sendResponse(result || { success: false, method: "none" })
        }
      )
    })
    return true // async response
  }

  if (message.type === "GET_CONTEXT") {
    chrome.storage.session.get("activeContext", (result) => {
      sendResponse(result.activeContext || null)
    })
    return true
  }
})

export {}
