const FIRECRAWL_BASE_URL = "https://api.firecrawl.dev/v2"

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CouponResult {
  code: string
  reliabilityScore: number
  description: string
  discount: string
  order: number
}

export interface AgentResponse {
  coupons: CouponResult[]
}

export interface SearchContext {
  url: string
  pageTitle: string
  domain: string
}

interface StartJobResponse {
  success: boolean
  id: string
}

interface PollResponse {
  success: boolean
  status: "processing" | "completed" | "failed"
  data?: AgentResponse
  error?: string
  creditsUsed?: number
  expiresAt?: string
}

// ---------------------------------------------------------------------------
// Schema sent to the Firecrawl agent so it returns structured coupon data
// ---------------------------------------------------------------------------

const COUPON_SCHEMA = {
  type: "object",
  properties: {
    coupons: {
      type: "array",
      items: {
        type: "object",
        properties: {
          code: {
            type: "string",
            description: "The coupon or promo code"
          },
          reliabilityScore: {
            type: "number",
            description:
              "Score from 0-100 indicating how likely the coupon is to work"
          },
          description: {
            type: "string",
            description: "Brief description of what the coupon offers"
          },
          discount: {
            type: "string",
            description:
              "The discount amount (e.g., '20%', '$10', '\u20AC5')"
          },
          order: {
            type: "number",
            description:
              "Ranking order based on reliability and discount value, 1 being best"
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

// ---------------------------------------------------------------------------
// Prompt builder
// ---------------------------------------------------------------------------

export function buildPrompt(context: SearchContext): string {
  const now = new Date().toISOString()
  const locale =
    typeof navigator !== "undefined" ? navigator.language : "en-US"

  return [
    `Find valid, working coupon and promo codes for the website "${context.domain}".`,
    "",
    `Website URL: ${context.url}`,
    `Page title: ${context.pageTitle}`,
    `Current date: ${now}`,
    `User locale: ${locale}`,
    "",
    "Instructions:",
    "- Search coupon aggregator sites, deal forums, and the retailer's own promotions page.",
    "- Only include codes that are very likely to still be active and valid today.",
    "- Exclude expired codes, generic placeholder codes, and codes that require specific account eligibility.",
    "- For each code, assign a reliabilityScore from 0-100 based on how confident you are that the code currently works (100 = verified working today, 0 = almost certainly expired).",
    "- Order results by best overall value: prioritize higher reliability first, then larger discount.",
    "- Return at most 5 codes.",
    "- If no valid codes can be found, return an empty coupons array."
  ].join("\n")
}

// ---------------------------------------------------------------------------
// Start an agent job
// ---------------------------------------------------------------------------

export async function startAgentJob(
  apiKey: string,
  context: SearchContext
): Promise<string> {
  const prompt = buildPrompt(context)

  const response = await fetch(`${FIRECRAWL_BASE_URL}/agent`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      prompt,
      urls: [context.url],
      schema: COUPON_SCHEMA,
      model: "spark-1-mini"
    })
  })

  if (!response.ok) {
    const text = await response.text().catch(() => "")
    throw new Error(
      `Firecrawl agent start failed (${response.status}): ${text || response.statusText}`
    )
  }

  const data: StartJobResponse = await response.json()

  if (!data.success || !data.id) {
    throw new Error("Firecrawl agent did not return a job ID")
  }

  return data.id
}

// ---------------------------------------------------------------------------
// Poll for job completion (exponential back-off: 2s -> 5s, max 60 attempts)
// ---------------------------------------------------------------------------

export async function pollAgentStatus(
  apiKey: string,
  jobId: string
): Promise<AgentResponse> {
  const MAX_ATTEMPTS = 60
  const INITIAL_INTERVAL_MS = 2_000
  const MAX_INTERVAL_MS = 5_000

  let interval = INITIAL_INTERVAL_MS

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const response = await fetch(`${FIRECRAWL_BASE_URL}/agent/${jobId}`, {
      headers: {
        Authorization: `Bearer ${apiKey}`
      }
    })

    if (!response.ok) {
      const text = await response.text().catch(() => "")
      throw new Error(
        `Firecrawl poll failed (${response.status}): ${text || response.statusText}`
      )
    }

    const data: PollResponse = await response.json()

    if (data.status === "completed") {
      if (!data.data) {
        return { coupons: [] }
      }
      return data.data
    }

    if (data.status === "failed") {
      throw new Error(
        `Firecrawl agent job failed: ${data.error || "unknown error"}`
      )
    }

    // Still processing -- wait with exponential back-off capped at MAX_INTERVAL_MS
    await new Promise((resolve) => setTimeout(resolve, interval))
    interval = Math.min(interval * 1.5, MAX_INTERVAL_MS)
  }

  throw new Error("Firecrawl agent job timed out after 3 minutes")
}

// ---------------------------------------------------------------------------
// Main entry point: start job, poll, return sorted coupons
// ---------------------------------------------------------------------------

export async function searchCoupons(
  apiKey: string,
  context: SearchContext
): Promise<CouponResult[]> {
  const jobId = await startAgentJob(apiKey, context)
  const result = await pollAgentStatus(apiKey, jobId)

  if (!result.coupons || result.coupons.length === 0) {
    return []
  }

  return [...result.coupons].sort((a, b) => a.order - b.order)
}
