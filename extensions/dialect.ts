/** A provider prefix wins over the model family. Only Codex uses Responses. */
export type PengepulDialect = "anthropic-messages" | "openai-responses" | "openai-completions"

/** Which wire pengepul serves a given model id on. */
export function dialectForModelId(id: string): PengepulDialect {
  const slash = id.indexOf("/")
  if (slash !== -1) {
    const prefix = id.slice(0, slash).toLowerCase()
    if (prefix === "codex") return "openai-responses"
    return prefix === "anthropic" ? "anthropic-messages" : "openai-completions"
  }

  const lower = id.toLowerCase()
  if (lower.startsWith("claude-") || lower.startsWith("anthropic")) {
    return "anthropic-messages"
  }
  if (lower.startsWith("gpt-") || lower.startsWith("codex-") || isOpenAIModelPattern(lower)) {
    return "openai-responses"
  }

  return "openai-completions"
}

function isOpenAIModelPattern(lower: string): boolean {
  // o1, o3-mini, o4, ... — the OpenAI reasoning-family names pengepul routes to codex.
  const first = lower[0]
  const second = lower[1]
  if (first === undefined || second === undefined) return false
  if (lower.length >= 2 && first === "o" && /^[1-9]/.test(second)) return true
  return false
}

/**
 * The base URL pi's built-in stream should use for a dialect.
 *
 * Accepts a relay base that may or may not end in `/v1` (pengepul's own config
 * notes "the base url may end in /v1"); we normalize so the Anthropic Messages
 * SDK gets the root and the OpenAI SDK gets `/v1`, and neither
 * produces a doubled `/v1/v1`.
 */
export function baseUrlForDialect(baseUrl: string, dialect: PengepulDialect): string {
  const root = normalizeRootBaseUrl(baseUrl)
  return dialect === "anthropic-messages" ? root : `${root}/v1`
}

/** Strip a trailing `/v1` (and any trailing slashes) so we can re-add it per dialect. */
export function normalizeRootBaseUrl(baseUrl: string): string {
  let out = baseUrl.replace(/\/+$/g, "")
  if (out.endsWith("/v1")) out = out.slice(0, -3)
  return out.replace(/\/+$/g, "")
}

/** The discovery endpoint for a relay base. */
export function modelsUrl(baseUrl: string): string {
  return `${normalizeRootBaseUrl(baseUrl)}/v1/models`
}
