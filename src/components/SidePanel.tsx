import { useState, useEffect, useCallback, useRef } from "react"
import {
  Sun,
  Moon,
  Settings,
  Trash2,
  Copy,
  Check,
  RefreshCw,
  AlertCircle,
  Flame,
  ExternalLink,
  Eye,
  EyeOff,
  X
} from "lucide-react"
import { cn } from "~/lib/utils"

// ── Types ──────────────────────────────────────────────────────────────────────

interface CouponResult {
  code: string
  reliabilityScore: number
  description: string
  discount: string
  order: number
}

interface ActiveContext {
  tabId: number
  frameId: number
  url: string
  pageTitle: string
  timestamp: number
}

interface CachedCoupons {
  domain: string
  coupons: CouponResult[]
  timestamp: number
}

type PanelState = "settings" | "idle" | "loading" | "results" | "error" | "empty"

// ── Helpers ────────────────────────────────────────────────────────────────────

function getDomain(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ""
  }
}

function cacheKey(domain: string) {
  return `coupon_cache_${domain}`
}

// ── Component ──────────────────────────────────────────────────────────────────

export function SidePanel() {
  // State
  const [panelState, setPanelState] = useState<PanelState>("idle")
  const [apiKey, setApiKey] = useState("")
  const [apiKeyInput, setApiKeyInput] = useState("")
  const [showApiKey, setShowApiKey] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [dark, setDark] = useState(false)
  const [context, setContext] = useState<ActiveContext | null>(null)
  const [coupons, setCoupons] = useState<CouponResult[]>([])
  const [isCached, setIsCached] = useState(false)
  const [cacheTimestamp, setCacheTimestamp] = useState<number | null>(null)
  const [errorMessage, setErrorMessage] = useState("")
  const [copiedCode, setCopiedCode] = useState<string | null>(null)
  const [appliedCode, setAppliedCode] = useState<string | null>(null)

  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // ── Theme ──────────────────────────────────────────────────────────────────

  const applyTheme = useCallback((isDark: boolean) => {
    setDark(isDark)
    if (isDark) {
      document.documentElement.classList.add("dark")
    } else {
      document.documentElement.classList.remove("dark")
    }
  }, [])

  const toggleTheme = useCallback(() => {
    const next = !dark
    applyTheme(next)
    chrome.storage.sync.set({ theme: next ? "dark" : "light" })
  }, [dark, applyTheme])

  // ── API Key ────────────────────────────────────────────────────────────────

  const saveApiKey = useCallback(() => {
    const trimmed = apiKeyInput.trim()
    if (!trimmed) return
    chrome.storage.sync.set({ firecrawlApiKey: trimmed }, () => {
      setApiKey(trimmed)
      setShowSettings(false)
    })
  }, [apiKeyInput])

  // ── Firecrawl Agent API ────────────────────────────────────────────────────

  const startSearch = useCallback(
    async (ctx: ActiveContext, key: string) => {
      setPanelState("loading")
      setIsCached(false)
      setCoupons([])
      setErrorMessage("")

      const domain = getDomain(ctx.url)
      const now = new Date()
      const locale = navigator.language || "en-US"

      const prompt = [
        `Find valid coupon codes, promo codes, and discount codes for ${domain}.`,
        `Website URL: ${ctx.url}`,
        `Page title: ${ctx.pageTitle}`,
        `Current date: ${now.toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric" })}`,
        `User locale: ${locale}`,
        "",
        "Search coupon aggregator sites, the retailer's own promotions page, and recent social media posts.",
        "Only return codes that are likely to be currently valid.",
        "Rank by reliability (how likely the code is to work). Return up to 5 results."
      ].join("\n")

      const schema = {
        type: "object" as const,
        properties: {
          coupons: {
            type: "array" as const,
            items: {
              type: "object" as const,
              properties: {
                code: {
                  type: "string" as const,
                  description: "The coupon or promo code"
                },
                reliabilityScore: {
                  type: "number" as const,
                  description: "Score from 0-100"
                },
                description: {
                  type: "string" as const,
                  description: "What the coupon offers"
                },
                discount: {
                  type: "string" as const,
                  description: "Discount amount e.g. '20%', '$10'"
                },
                order: {
                  type: "number" as const,
                  description: "Ranking, 1 = best"
                }
              },
              required: [
                "code",
                "reliabilityScore",
                "description",
                "discount",
                "order"
              ]
            },
            maxItems: 5
          }
        },
        required: ["coupons"]
      }

      try {
        // Start agent job
        const startRes = await fetch("https://api.firecrawl.dev/v2/agent", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${key}`
          },
          body: JSON.stringify({
            prompt,
            urls: [ctx.url],
            schema,
            model: "spark-1-mini"
          })
        })

        if (!startRes.ok) {
          const errBody = await startRes.text()
          throw new Error(
            startRes.status === 401
              ? "Invalid API key. Please check your Firecrawl API key in settings."
              : `Firecrawl API error (${startRes.status}): ${errBody}`
          )
        }

        const startData = await startRes.json()
        const jobId: string | undefined =
          startData.id || startData.jobId || startData.data?.id

        if (!jobId) {
          // Response may contain immediate results
          const immediate: CouponResult[] =
            startData.data?.coupons || startData.coupons || []
          if (immediate.length > 0) {
            const sorted = [...immediate].sort((a, b) => a.order - b.order)
            setCoupons(sorted)
            setPanelState("results")
            persistCache(domain, sorted)
            return
          }
          throw new Error("Unexpected API response: no job ID returned.")
        }

        // Poll for results
        pollingRef.current = setInterval(async () => {
          try {
            const pollRes = await fetch(
              `https://api.firecrawl.dev/v2/agent/${jobId}`,
              {
                headers: { Authorization: `Bearer ${key}` }
              }
            )

            if (!pollRes.ok) {
              throw new Error(`Polling error (${pollRes.status})`)
            }

            const pollData = await pollRes.json()
            const status = pollData.status || pollData.data?.status

            if (status === "completed" || status === "done") {
              if (pollingRef.current) clearInterval(pollingRef.current)
              pollingRef.current = null

              const results: CouponResult[] =
                pollData.data?.coupons ||
                pollData.result?.coupons ||
                pollData.coupons ||
                []

              if (results.length === 0) {
                setPanelState("empty")
              } else {
                const sorted = [...results].sort((a, b) => a.order - b.order)
                setCoupons(sorted)
                setPanelState("results")
                persistCache(domain, sorted)
              }
            } else if (status === "failed" || status === "error") {
              if (pollingRef.current) clearInterval(pollingRef.current)
              pollingRef.current = null
              setErrorMessage(
                pollData.error || "The search agent encountered an error."
              )
              setPanelState("error")
            }
            // else still processing, keep polling
          } catch (pollErr: unknown) {
            if (pollingRef.current) clearInterval(pollingRef.current)
            pollingRef.current = null
            setErrorMessage(
              pollErr instanceof Error ? pollErr.message : "Polling failed."
            )
            setPanelState("error")
          }
        }, 3000)
      } catch (err: unknown) {
        setErrorMessage(
          err instanceof Error ? err.message : "An unknown error occurred."
        )
        setPanelState("error")
      }
    },
    []
  )

  const persistCache = (domain: string, results: CouponResult[]) => {
    const data: CachedCoupons = {
      domain,
      coupons: results,
      timestamp: Date.now()
    }
    chrome.storage.local.set({ [cacheKey(domain)]: data })
  }

  // ── Coupon actions ─────────────────────────────────────────────────────────

  const copyCode = useCallback((code: string) => {
    navigator.clipboard.writeText(code).then(() => {
      setCopiedCode(code)
      setTimeout(() => setCopiedCode(null), 2000)
    })
  }, [])

  const applyCoupon = useCallback(
    (code: string) => {
      chrome.runtime.sendMessage(
        { type: "APPLY_COUPON", code },
        (response) => {
          if (response?.success) {
            setAppliedCode(code)
            setTimeout(() => setAppliedCode(null), 3000)
          } else {
            // Fallback to copy
            copyCode(code)
          }
        }
      )
    },
    [copyCode]
  )

  const deleteCoupon = useCallback(
    (code: string) => {
      const updated = coupons.filter((c) => c.code !== code)
      setCoupons(updated)
      if (updated.length === 0) {
        setPanelState("empty")
      }
      // Update cache
      if (context) {
        const domain = getDomain(context.url)
        if (updated.length > 0) {
          persistCache(domain, updated)
        } else {
          chrome.storage.local.remove(cacheKey(domain))
        }
      }
    },
    [coupons, context]
  )

  const searchAgain = useCallback(() => {
    if (context && apiKey) {
      const domain = getDomain(context.url)
      chrome.storage.local.remove(cacheKey(domain))
      startSearch(context, apiKey)
    }
  }, [context, apiKey, startSearch])

  // ── Init ───────────────────────────────────────────────────────────────────

  useEffect(() => {
    // Load theme
    chrome.storage.sync.get("theme", (res) => {
      if (res.theme === "dark") {
        applyTheme(true)
      } else if (res.theme === "light") {
        applyTheme(false)
      } else {
        const prefersDark = window.matchMedia(
          "(prefers-color-scheme: dark)"
        ).matches
        applyTheme(prefersDark)
      }
    })

    // Load API key
    chrome.storage.sync.get("firecrawlApiKey", (res) => {
      const key = (res.firecrawlApiKey as string) || ""
      setApiKey(key)
      setApiKeyInput(key)

      if (!key) {
        setPanelState("settings")
        setShowSettings(true)
        return
      }

      // Get context from background — small delay to let storage.session populate
      setTimeout(() => {
        chrome.runtime.sendMessage({ type: "GET_CONTEXT" }, (ctx) => {
          if (!ctx) {
            setPanelState("idle")
            return
          }

          setContext(ctx as ActiveContext)
          const domain = getDomain(ctx.url)

          // Check cache
          chrome.storage.local.get(cacheKey(domain), (cacheRes) => {
            const cached = cacheRes[cacheKey(domain)] as
              | CachedCoupons
              | undefined

            if (cached && cached.coupons.length > 0) {
              // Show cached results if less than 1 hour old
              const ONE_HOUR = 60 * 60 * 1000
              if (Date.now() - cached.timestamp < ONE_HOUR) {
                setCoupons(
                  [...cached.coupons].sort((a, b) => a.order - b.order)
                )
                setIsCached(true)
                setCacheTimestamp(cached.timestamp)
                setPanelState("results")
                return
              }
            }

            // Auto-start search
            startSearch(ctx as ActiveContext, key)
          })
        })
      }, 100)
    })

    // Cleanup polling on unmount
    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Reliability badge ──────────────────────────────────────────────────────

  const reliabilityBadge = (score: number) => {
    const color =
      score > 70
        ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
        : score >= 40
          ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
          : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"

    return (
      <span
        className={cn(
          "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
          color
        )}>
        {score}% reliable
      </span>
    )
  }

  // ── Domain display ─────────────────────────────────────────────────────────

  const domain = context ? getDomain(context.url) : ""

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="flex min-h-screen flex-col bg-[var(--firecrawl-bg)] text-[var(--firecrawl-text)]">
      {/* Header */}
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--firecrawl-border)] bg-[var(--firecrawl-surface)] px-4 py-3">
        <div />
        <div className="flex items-center gap-1">
          <button
            onClick={toggleTheme}
            className="rounded-lg p-1.5 transition-colors hover:bg-[var(--firecrawl-border)]"
            title={dark ? "Switch to light mode" : "Switch to dark mode"}>
            {dark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button
            onClick={() => setShowSettings((s) => !s)}
            className="rounded-lg p-1.5 transition-colors hover:bg-[var(--firecrawl-border)]"
            title="Settings">
            {showSettings ? <X size={16} /> : <Settings size={16} />}
          </button>
        </div>
      </header>

      {/* Settings overlay */}
      {showSettings && (
        <div className="border-b border-[var(--firecrawl-border)] bg-[var(--firecrawl-surface)] px-4 py-4">
          <label className="mb-1.5 block text-xs font-medium text-[var(--firecrawl-muted)]">
            Firecrawl API Key
          </label>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                type={showApiKey ? "text" : "password"}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="fc-..."
                className="w-full rounded-lg border border-[var(--firecrawl-border)] bg-[var(--firecrawl-bg)] px-3 py-2 pr-9 text-sm outline-none transition-colors focus:border-[#FF4C00]"
              />
              <button
                onClick={() => setShowApiKey((s) => !s)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--firecrawl-muted)] hover:text-[var(--firecrawl-text)]"
                title={showApiKey ? "Hide" : "Show"}>
                {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
            <button
              onClick={saveApiKey}
              className="rounded-lg bg-[#FF4C00] px-3 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90">
              Save
            </button>
          </div>
          <a
            href="https://www.firecrawl.dev"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex items-center gap-1 text-xs text-[#FF4D00] hover:underline">
            Get API key <ExternalLink size={10} />
          </a>
        </div>
      )}

      {/* Status bar */}
      {domain && !showSettings && (
        <div className="border-b border-[var(--firecrawl-border)] bg-[var(--firecrawl-surface)] px-4 py-2">
          <p className="truncate text-xs text-[var(--firecrawl-muted)]">
            Searching: <span className="font-medium text-[var(--firecrawl-text)]">{domain}</span>
          </p>
        </div>
      )}

      {/* Main content */}
      <main className="flex-1 overflow-y-auto px-4 py-4">
        {/* Settings prompt (no API key) */}
        {panelState === "settings" && !showSettings && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Settings size={32} className="mb-3 text-[var(--firecrawl-muted)]" />
            <p className="mb-1 text-sm font-medium">API key required</p>
            <p className="mb-4 text-xs text-[var(--firecrawl-muted)]">
              Add your Firecrawl API key to start finding coupons.
            </p>
            <button
              onClick={() => setShowSettings(true)}
              className="rounded-lg bg-[#FF4C00] px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90">
              Open Settings
            </button>
          </div>
        )}

        {/* Idle state */}
        {panelState === "idle" && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Flame size={32} className="mb-3 text-[#FF4C00]" />
            <p className="mb-1 text-sm font-medium">Ready to search</p>
            <p className="text-xs text-[var(--firecrawl-muted)]">
              Right-click a coupon input field on any checkout page and select
              "Search for coupons with Firecrawl".
            </p>
          </div>
        )}

        {/* Loading state */}
        {panelState === "loading" && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <div className="relative mb-4">
              <Flame
                size={36}
                className="animate-pulse text-[#FF4C00]"
              />
            </div>
            <p className="mb-2 text-sm font-medium">Searching for coupons...</p>
            <div className="flex items-center gap-1">
              <span
                className="inline-block h-1.5 w-1.5 animate-bounce rounded-full bg-[#FF4C00]"
                style={{ animationDelay: "0ms" }}
              />
              <span
                className="inline-block h-1.5 w-1.5 animate-bounce rounded-full bg-[#FF4C00]"
                style={{ animationDelay: "150ms" }}
              />
              <span
                className="inline-block h-1.5 w-1.5 animate-bounce rounded-full bg-[#FF4C00]"
                style={{ animationDelay: "300ms" }}
              />
            </div>
            <p className="mt-3 text-xs text-[var(--firecrawl-muted)]">
              The Firecrawl agent is browsing the web for valid codes.
            </p>
          </div>
        )}

        {/* Error state */}
        {panelState === "error" && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <AlertCircle size={32} className="mb-3 text-red-500" />
            <p className="mb-1 text-sm font-medium">Something went wrong</p>
            <p className="mb-4 max-w-[260px] text-xs text-[var(--firecrawl-muted)]">
              {errorMessage}
            </p>
            <button
              onClick={searchAgain}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF4C00] px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90">
              <RefreshCw size={14} />
              Retry
            </button>
          </div>
        )}

        {/* Empty state */}
        {panelState === "empty" && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Flame size={32} className="mb-3 text-[var(--firecrawl-muted)]" />
            <p className="mb-1 text-sm font-medium">No coupons found</p>
            <p className="mb-4 text-xs text-[var(--firecrawl-muted)]">
              We couldn't find any active coupon codes for this site. Try
              searching again later.
            </p>
            <button
              onClick={searchAgain}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--firecrawl-border)] px-4 py-2 text-sm font-medium transition-colors hover:bg-[var(--firecrawl-border)]">
              <RefreshCw size={14} />
              Search Again
            </button>
          </div>
        )}

        {/* Results */}
        {panelState === "results" && (
          <div className="space-y-3">
            {coupons.map((coupon) => (
              <div
                key={coupon.code}
                className="overflow-hidden rounded-lg border border-[var(--firecrawl-border)] bg-[var(--firecrawl-surface)] shadow-sm transition-shadow hover:shadow-md">
                {/* Card top */}
                <div className="flex items-center justify-between px-4 pt-3">
                  <span className="text-lg font-bold text-[#FF4C00]">
                    {coupon.discount}
                  </span>
                  {reliabilityBadge(coupon.reliabilityScore)}
                </div>

                {/* Code box */}
                <div className="px-4 py-2">
                  <button
                    onClick={() => copyCode(coupon.code)}
                    className="flex w-full items-center justify-between rounded-md border border-dashed border-[var(--firecrawl-border)] bg-[var(--firecrawl-bg)] px-3 py-2 font-mono text-sm transition-colors hover:border-[#FF4C00]">
                    <span>{coupon.code}</span>
                    {copiedCode === coupon.code ? (
                      <Check size={14} className="text-green-500" />
                    ) : (
                      <Copy size={14} className="text-[var(--firecrawl-muted)]" />
                    )}
                  </button>
                </div>

                {/* Description */}
                <p className="px-4 pb-2 text-xs text-[var(--firecrawl-muted)]">
                  {coupon.description}
                </p>

                {/* Actions */}
                <div className="flex items-center gap-2 border-t border-[var(--firecrawl-border)] px-4 py-2">
                  <button
                    onClick={() => applyCoupon(coupon.code)}
                    className={cn(
                      "flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-90",
                      appliedCode === coupon.code
                        ? "bg-green-500 text-white"
                        : "bg-[#FF4C00] text-white"
                    )}>
                    {appliedCode === coupon.code ? "Applied!" : "Add Coupon"}
                  </button>
                  <button
                    onClick={() => copyCode(coupon.code)}
                    className="rounded-md border border-[var(--firecrawl-border)] px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--firecrawl-border)]">
                    {copiedCode === coupon.code ? "Copied!" : "Copy"}
                  </button>
                  <button
                    onClick={() => deleteCoupon(coupon.code)}
                    className="rounded-md p-1.5 text-[var(--firecrawl-muted)] transition-colors hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/20"
                    title="Remove coupon">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Footer */}
      {panelState === "results" && (
        <div className="border-t border-[var(--firecrawl-border)] bg-[var(--firecrawl-surface)] px-4 py-3">
          <div className="flex items-center justify-between">
            <button
              onClick={searchAgain}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--firecrawl-border)] px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--firecrawl-border)]">
              <RefreshCw size={12} />
              Search Again
            </button>
            {isCached && cacheTimestamp && (
              <span className="text-[10px] text-[var(--firecrawl-muted)]">
                Cached{" "}
                {new Date(cacheTimestamp).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit"
                })}
              </span>
            )}
          </div>
        </div>
      )}

      <footer className="border-t border-[var(--firecrawl-border)] bg-[var(--firecrawl-surface)] px-4 py-2">
        <p className="text-center text-[10px] text-[var(--firecrawl-muted)]">
          Powered by{" "}
          <a
            href="https://firecrawl.dev"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#FF4D00] hover:underline">
            Firecrawl
          </a>
        </p>
      </footer>
    </div>
  )
}
