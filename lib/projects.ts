// Project rules shared by the composer (client) and the projects API (server).

export const PROJECT_PLATFORMS = ["ios-android", "ios", "android", "web-v3", "web-v2", "web"] as const
export type ProjectPlatform = (typeof PROJECT_PLATFORMS)[number]

export const AGENT_MODES = ["build", "plan", "chat"] as const
export type AgentMode = (typeof AGENT_MODES)[number]

export const AGENT_MODE_LABELS: Record<AgentMode, string> = {
  build: "Build",
  plan: "Plan",
  chat: "Chat",
}

export const AGENT_MODE_DESCRIPTIONS: Record<AgentMode, string> = {
  build: "Build or update screens right away",
  plan: "Plan step by step with AI recommendations",
  chat: "Chat with your project & get suggestions",
}

export function isAgentMode(value: unknown): value is AgentMode {
  return AGENT_MODES.includes(value as AgentMode)
}

export const PLATFORM_LABELS: Record<ProjectPlatform, string> = {
  "ios-android": "iOS & Android",
  ios: "iOS only",
  android: "Android only",
  web: "Expo Website",
  "web-v2": "Website",
  "web-v3": "Website v3",
}

/** One line under the platform name in the prompt, so the website choices stay distinct. */
export const PLATFORM_DESCRIPTIONS: Record<ProjectPlatform, string> = {
  "ios-android": "iPhone and Android",
  ios: "iPhone",
  android: "Android",
  web: "Expo app that also runs in the browser",
  "web-v2": "Desktop-first HTML site",
  "web-v3": "Vite + React + Tailwind (Lovable-style starter)",
}

/** Any website: browser frame instead of a phone. */
export function isWebsitePlatform(platform: ProjectPlatform) {
  return platform === "web" || platform === "web-v2" || platform === "web-v3"
}

/** The HTML, CSS, and JavaScript website. The Expo website stays on "web". */
export function isHtmlWebsite(platform: ProjectPlatform) {
  return platform === "web-v2"
}

/** Vite + React + Tailwind website that starts from a starter template. */
export function isViteWebsite(platform: ProjectPlatform) {
  return platform === "web-v3"
}

/** HTML or Vite websites — planned and built as pages, not mobile screens. */
export function isStaticWebsite(platform: ProjectPlatform) {
  return isHtmlWebsite(platform) || isViteWebsite(platform)
}

/** Phone-shaped canvas and native store builds. */
export function isMobilePlatform(platform: ProjectPlatform) {
  return !isWebsitePlatform(platform)
}

export function isProjectPlatform(value: unknown): value is ProjectPlatform {
  return PROJECT_PLATFORMS.includes(value as ProjectPlatform)
}

export const PROJECT_STATUSES = ["planning", "building", "ready", "failed"] as const
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

export const STATUS_STYLES: Record<ProjectStatus, { label: string; dot: string }> = {
  planning: { label: "Planning", dot: "bg-violet-500" },
  building: { label: "Building", dot: "bg-amber-500 animate-pulse" },
  ready: { label: "Ready", dot: "bg-emerald-500" },
  failed: { label: "Failed", dot: "bg-red-500" },
}

export const MAX_PROJECT_NAME_LENGTH = 80

/** What a project card shows. It has none of the project's prompt or code, unless the prompt is its owner's own description. */
export type ProjectSummary = {
  id: string
  name: string
  description: string
  status: ProjectStatus
  platform: ProjectPlatform
  isPublic: boolean
  /** Whether any screen has code to run. */
  hasPreview: boolean
  updatedAt: string
  /** The app's main color, if it has a plan. */
  accentColor: string | null
  role: "owner" | "viewer"
  /** Who made it, for projects that aren't the person's own. */
  owner: string | null
}

export const MAX_PROMPT_LENGTH = 5000
export const MAX_ASSETS = 5
export const MAX_ASSET_SIZE = 10 * 1024 * 1024 // 10 MB

/** Value for the file input's `accept` attribute. */
export const ACCEPTED_ASSET_TYPES = "image/*,.pdf,.txt,.md,.json,.csv"

const ACCEPTED_EXTENSIONS = ["pdf", "txt", "md", "json", "csv"]
const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif"]

/** Browsers often leave `type` empty, so the extension counts too. */
export function isAcceptedAsset(name: string, type: string) {
  if (type.startsWith("image/")) return true
  const extension = name.split(".").pop()?.toLowerCase() ?? ""
  return IMAGE_EXTENSIONS.includes(extension) || ACCEPTED_EXTENSIONS.includes(extension)
}

// Phrases people open a prompt with ("Build me an app…", "I want a…").
const LEADING_FILLER =
  /^(?:(?:please|can you|could you|i want(?: to)?|i'd like(?: to)?|i need|let's|help me)\s+)*(?:(?:build|create|make|design|develop|generate)\s+(?:me\s+|us\s+)?)?(?:(?:an|a|the|my|our)\s+)?(?:(?:mobile\s+)?apps?\s+(?:for|to|that)\s+(?:(?:an|a|the)\s+)?)?/i

// Words that end the app's name and start describing it.
const NAME_BREAK =
  /\s(?:app|application|that|which|where|with|for|to|using|so|and|in|on|like|who|featuring|including)\b|[,.;:!?()\-–—]/i

const SMALL_WORDS = new Set(["a", "an", "and", "of", "the", "to", "for", "in", "on", "with"])

function toTitleCase(words: string[]) {
  return words
    .map((word, i) =>
      i > 0 && SMALL_WORDS.has(word.toLowerCase())
        ? word.toLowerCase()
        : word.charAt(0).toUpperCase() + word.slice(1)
    )
    .join(" ")
}

/**
 * A short, readable project name from the user's prompt, e.g.
 * "A habit tracker app with daily streaks…" → "Habit Tracker".
 * Falls back to the start of the prompt when no name stands out.
 */
export function projectNameFromPrompt(prompt: string) {
  const firstLine = prompt.trim().split("\n")[0].replace(/\s+/g, " ")
  const subject = firstLine.replace(LEADING_FILLER, "")
  const breakAt = subject.search(NAME_BREAK)
  const words = (breakAt === -1 ? subject : subject.slice(0, breakAt))
    .split(" ")
    .filter(Boolean)
    .slice(0, 4)

  if (words.length === 0) return titleFromPrompt(prompt)
  const name = toTitleCase(words)
  // A one-word name like "Recipe" reads better as "Recipe App".
  return words.length === 1 ? `${name} App` : name
}

/** A short title for a new project, taken from the start of its prompt. */
export function titleFromPrompt(prompt: string, maxLength = 60) {
  const firstLine = prompt.trim().split("\n")[0].replace(/\s+/g, " ")
  if (firstLine.length <= maxLength) return firstLine
  const cut = firstLine.slice(0, maxLength)
  const lastSpace = cut.lastIndexOf(" ")
  return `${(lastSpace > maxLength / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}
