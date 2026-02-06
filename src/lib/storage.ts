import type { CouponResult } from "./firecrawl"

export interface CacheEntry {
  coupons: CouponResult[]
  timestamp: number
  url: string
}

interface CouponCache {
  [domain: string]: CacheEntry
}

export type ThemePreference = "light" | "dark" | "system"

export async function getCachedCoupons(
  domain: string
): Promise<CouponResult[] | null> {
  const result = await chrome.storage.local.get("coupon_cache")
  const cache: CouponCache = result.coupon_cache || {}
  const entry = cache[domain]
  if (!entry) return null
  return entry.coupons
}

export async function setCachedCoupons(
  domain: string,
  coupons: CouponResult[],
  url: string
): Promise<void> {
  const result = await chrome.storage.local.get("coupon_cache")
  const cache: CouponCache = result.coupon_cache || {}
  cache[domain] = {
    coupons: coupons.slice(0, 5),
    timestamp: Date.now(),
    url
  }
  await chrome.storage.local.set({ coupon_cache: cache })
}

export async function deleteCoupon(
  domain: string,
  couponCode: string
): Promise<void> {
  const result = await chrome.storage.local.get("coupon_cache")
  const cache: CouponCache = result.coupon_cache || {}
  const entry = cache[domain]
  if (!entry) return
  entry.coupons = entry.coupons.filter((c) => c.code !== couponCode)
  await chrome.storage.local.set({ coupon_cache: cache })
}

export async function clearCache(domain: string): Promise<void> {
  const result = await chrome.storage.local.get("coupon_cache")
  const cache: CouponCache = result.coupon_cache || {}
  delete cache[domain]
  await chrome.storage.local.set({ coupon_cache: cache })
}

export async function getApiKey(): Promise<string | null> {
  const result = await chrome.storage.sync.get("firecrawl_api_key")
  return result.firecrawl_api_key || null
}

export async function setApiKey(key: string): Promise<void> {
  await chrome.storage.sync.set({ firecrawl_api_key: key })
}

export async function getThemePreference(): Promise<ThemePreference> {
  const result = await chrome.storage.sync.get("theme_preference")
  return result.theme_preference || "system"
}

export async function setThemePreference(
  theme: ThemePreference
): Promise<void> {
  await chrome.storage.sync.set({ theme_preference: theme })
}

export function getDomainFromUrl(url: string): string {
  const parsed = new URL(url)
  return parsed.hostname
}
