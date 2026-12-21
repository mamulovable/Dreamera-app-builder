// Types shared by the AppForge agent (server) and the workspace (client).
// The agent route streams `AgentEvent`s as newline-delimited JSON.

import type { Screen } from "@/db/schema"
import type { AppBackend, BackendStatus } from "@/lib/backend-protocol"
import type { UpgradeReason } from "@/lib/plans"
import { isAgentMode, type AgentMode, type ProjectStatus } from "@/lib/projects"
import type { ThemePackage } from "@/lib/themes"

export const SCREEN_LAYOUTS = ["home", "list", "detail", "profile", "landing", "content", "dashboard"] as const
export type ScreenLayout = (typeof SCREEN_LAYOUTS)[number]

/** Navigation styles. Mobile apps use tabs or stack; websites use a top nav or sidebar. */
export const APP_NAVIGATIONS = ["tabs", "stack", "top-nav", "sidebar"] as const
export type AppNavigation = (typeof APP_NAVIGATIONS)[number]

export const MOBILE_NAVIGATIONS = ["tabs", "stack"] as const
export const WEB_NAVIGATIONS = ["top-nav", "sidebar"] as const

export const SCREEN_STATUSES = ["pending", "generating", "done", "failed"] as const
export type ScreenStatus = (typeof SCREEN_STATUSES)[number]

/** How a screen appears in the app's shared tab bar. */
export type ScreenTab = {
  label: string
  /** An Ionicons name, e.g. "home-outline". */
  icon: string
}

export const MIN_TABS = 2
export const MAX_TABS = 5

export type PlannedScreen = {
  /** kebab-case slug, also the Expo Router route (`/${id}`). */
  id: string
  name: string
  purpose: string
  keyElements: string[]
  /** Which wireframe the canvas draws until real previews exist. */
  layout: ScreenLayout
  /** Ids of the screens this one links to. */
  navigatesTo: string[]
  /** Set when the screen is a tab of the shared tab layout. Apps built before that layout have none. */
  tab?: ScreenTab | null
}

export const DATA_FIELD_TYPES = ["string", "number", "boolean", "string[]"] as const
export type DataFieldType = (typeof DATA_FIELD_TYPES)[number]

/** One kind of record the generated app stores, with the sample records it starts with. */
export type DataCollection = {
  /** camelCase plural, e.g. "habits". */
  name: string
  /** PascalCase singular, e.g. "Habit". */
  typeName: string
  /** `references` names the collection whose record id a string field holds. */
  fields: { name: string; type: DataFieldType; references?: string | null }[]
  items: ({ id: string } & Record<string, unknown>)[]
  /** On a cloud backend, whether everyone sees these records. Otherwise each person only sees their own. */
  shared?: boolean
}

/** A piece of UI that screens share, in a file of its own so a change to it doesn't touch them. */
export type AppComponent = {
  /** PascalCase, e.g. "HabitCard". Also its file name. */
  name: string
  purpose: string
  code: string
}

/** Changes to a built app that the current build is still making. */
export type PendingChanges = {
  /** What to change about the app's data, until that's done. */
  data: string | null
  /** What to change about each built screen, by id, until that's done. */
  edits: Record<string, string>
  /** Shared components to write or change, by name, until that's done. */
  components?: Record<string, { purpose: string; request: string }>
  /** Shared components that couldn't be changed, which stay as they were. */
  failed?: string[]
  added: string[]
  updated: string[]
  removed: string[]
}

export type AppPlan = {
  appName: string
  tagline: string
  summary: string
  targetUsers: string
  navigation: AppNavigation
  design: {
    style: string
    mode: "light" | "dark"
    primaryColor: string
    accentColor: string
    backgroundColor: string
  }
  screens: PlannedScreen[]
  /** The themes the person can switch between. Set when the build starts. */
  themePackage?: ThemePackage
  /** What the app stores, shared by all its screens. Set when the build starts. */
  collections?: DataCollection[]
  /** What the screens are built from. Set when the build starts. Apps built before these existed have none. */
  components?: AppComponent[]
  pendingChanges?: PendingChanges | null
  /** Set once the app runs on its CloudHike backend. Everything in here ships inside the app. */
  backend?: AppBackend | null
  /** Website v2 / v3 only. Set once the pages have been built. */
  approved?: boolean
  /**
   * Website shared assets.
   * - web-v2: `css` + `js`
   * - web-v3: `kind: "vite"` + `files` (starter template tree)
   */
  site?: {
    css?: string
    js?: string
    kind?: "html" | "vite"
    files?: Record<string, string>
  }
  /** When true, generated apps include the Ops in-app inbox (bell + /inbox). Off until they enable it. */
  inboxEnabled?: boolean
  /** New pictures this app has generated. A picture that was already saved is not counted again. */
  generatedImages?: number
  /** The person approved generating more than the automatic limit. */
  extraImagesApproved?: boolean
  /** The person chose placeholders instead of generating more than the automatic limit. */
  extraImagesDeclined?: boolean
  /** Set while a build is waiting for that choice. */
  imageApproval?: { made: number } | null
}

/** Where a Website v2 page lives. The first page is the site entry. */
export function htmlPagePath(slug: string, position: number) {
  return position === 0 ? "index.html" : `${slug}.html`
}

/** Where a Website v3 (Vite) page component lives. */
export function vitePagePath(slug: string, position: number) {
  const name = position === 0 ? "Home" : slug.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("")
  return `src/pages/${name}.tsx`
}

/** PascalCase page component name for a Vite route. */
export function vitePageComponentName(slug: string, position: number) {
  if (position === 0) return "Home"
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("") || "Page"
}

export type ChatMessage = {
  id: string
  role: "user" | "assistant"
  content: string
  /** Set on the assistant message that proposed (or revised) a plan. */
  plan?: AppPlan | null
}

export type ProjectScreen = {
  id: string
  slug: string
  name: string
  position: number
  status: ScreenStatus
  filePath: string
  layout: ScreenLayout
  code: string | null
}

export function toProjectScreen(row: Screen): ProjectScreen {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    position: row.position,
    status: row.status,
    filePath: row.filePath,
    layout: row.layout,
    code: row.code,
  }
}

/** Whether the screen has finished code to run. A screen waiting for an edit keeps its old code until then. */
export function isRunnable(screen: Pick<ProjectScreen, "status" | "code">) {
  return screen.code !== null && screen.status !== "generating"
}

/** The element selected on the canvas when a message was sent, so "this button" means something. */
export type ElementContext = {
  file: string
  line: number
  /** What the person would call it, such as "Button". */
  label: string
  screen: string
  /** The code that draws it. */
  snippet: string
}

export const MAX_ELEMENT_SNIPPET = 2000

export type MessageAsset = {
  id: string
  fileName: string
  contentType: string
  url: string | null
  size?: number
}

export type PlanQuestionOption = {
  id: string
  label: string
  description: string
  recommended?: boolean
}

export type PlanQuestion = {
  id: string
  /** Short category badge, e.g. "App Name", "Core Flow", "Visual Style", "Final Result". */
  stepLabel: string
  question: string
  /** Options (typically 4), with the AI's genuine recommendation marked `recommended: true` first. */
  options: PlanQuestionOption[]
}

export type ChangePlan = {
  title: string
  summary: string
  items: string[]
}

const MODE_BLOCK = /^<agent-mode mode="([^"]*)" \/>\n\n/
const ASSETS_BLOCK = /^<attached-assets>\n([\s\S]*?)\n<\/attached-assets>\n\n/
const ELEMENT_BLOCK = /^<selected-element file="([^"]*)" line="(\d+)" label="([^"]*)" screen="([^"]*)">\n[\s\S]*?\n<\/selected-element>\n\n/
const QUESTIONS_BLOCK = /\n*<plan-questions>\n([\s\S]*?)\n<\/plan-questions>$/
const CHANGE_PLAN_BLOCK = /\n*<change-plan>\n([\s\S]*?)\n<\/change-plan>$/

const attributeText = (value: string) => value.replace(/["\n]/g, "")

/** Formats a message with optional mode, attached assets, and selected element in front of it. */
export function messageWithAssetsAndElement(
  content: string,
  element?: ElementContext | null,
  assets?: MessageAsset[] | null,
  mode?: AgentMode | null
) {
  let prefix = ""
  if (mode && mode !== "build") {
    prefix += `<agent-mode mode="${attributeText(mode)}" />\n\n`
  }
  if (assets && assets.length > 0) {
    prefix += `<attached-assets>\n${JSON.stringify(assets)}\n</attached-assets>\n\n`
  }
  if (element) {
    const attributes = `file="${attributeText(element.file)}" line="${element.line}" label="${attributeText(element.label)}" screen="${attributeText(element.screen)}"`
    prefix += `<selected-element ${attributes}>\n${element.snippet.slice(0, MAX_ELEMENT_SNIPPET)}\n</selected-element>\n\n`
  }
  return prefix + content
}

/** A chat message with its element in front of it. It's saved like this, so the agent still knows on later turns. */
export function messageWithElement(content: string, element: ElementContext) {
  return messageWithAssetsAndElement(content, element, null)
}

/** Parses what the person wrote, the mode they chose, the element they attached, and any attached assets. */
export function parseMessageContent(content: string): {
  text: string
  mode: AgentMode
  element: ElementContext | null
  assets: MessageAsset[]
} {
  let remaining = content
  let mode: AgentMode = "build"
  let assets: MessageAsset[] = []
  let element: ElementContext | null = null

  const modeMatch = remaining.match(MODE_BLOCK)
  if (modeMatch) {
    if (isAgentMode(modeMatch[1])) mode = modeMatch[1]
    remaining = remaining.slice(modeMatch[0].length)
  }

  const assetsMatch = remaining.match(ASSETS_BLOCK)
  if (assetsMatch) {
    try {
      assets = JSON.parse(assetsMatch[1])
    } catch {
      // ignore
    }
    remaining = remaining.slice(assetsMatch[0].length)
  }

  const elementMatch = remaining.match(ELEMENT_BLOCK)
  if (elementMatch) {
    element = { file: elementMatch[1], line: Number(elementMatch[2]), label: elementMatch[3], screen: elementMatch[4], snippet: "" }
    remaining = remaining.slice(elementMatch[0].length)
  }

  return { text: remaining, mode, element, assets }
}

/** Formats an assistant message with optional interactive planning questions or a change plan card. */
export function formatAssistantMessage(
  text: string,
  extras?: { questions?: PlanQuestion[] | null; changePlan?: ChangePlan | null }
) {
  let output = text
  if (extras?.questions && extras.questions.length > 0) {
    output += `\n\n<plan-questions>\n${JSON.stringify(extras.questions)}\n</plan-questions>`
  }
  if (extras?.changePlan) {
    output += `\n\n<change-plan>\n${JSON.stringify(extras.changePlan)}\n</change-plan>`
  }
  return output
}

/** Extracts clean assistant text and any attached planning questions or change plan. */
export function parseAssistantMessage(content: string): {
  text: string
  questions: PlanQuestion[] | null
  changePlan: ChangePlan | null
} {
  let remaining = content
  let questions: PlanQuestion[] | null = null
  let changePlan: ChangePlan | null = null

  const changeMatch = remaining.match(CHANGE_PLAN_BLOCK)
  if (changeMatch) {
    try {
      const parsed = JSON.parse(changeMatch[1])
      if (parsed && typeof parsed.title === "string" && Array.isArray(parsed.items)) {
        changePlan = parsed as ChangePlan
      }
    } catch {
      // ignore
    }
    remaining = remaining.slice(0, remaining.length - changeMatch[0].length)
  }

  const questionsMatch = remaining.match(QUESTIONS_BLOCK)
  if (questionsMatch) {
    try {
      const parsed = JSON.parse(questionsMatch[1])
      if (Array.isArray(parsed) && parsed.length > 0) {
        questions = parsed as PlanQuestion[]
      }
    } catch {
      // ignore
    }
    remaining = remaining.slice(0, remaining.length - questionsMatch[0].length)
  }

  return { text: remaining.trim(), questions, changePlan }
}

/** What the person wrote, and the element they attached to it. */
export function splitElementMessage(content: string) {
  const { text, element } = parseMessageContent(content)
  return { text, element }
}

/** What the client asks the agent to do. */
export type AgentRequest =
  /** Pick up where the project is: answer a waiting prompt or resume a build. */
  | { action: "start" }
  | { action: "message"; content: string; mode?: AgentMode; element?: ElementContext; assets?: MessageAsset[] }
  | { action: "confirm" }
  /** Generate the images past the automatic limit, then keep building. */
  | { action: "approve-images" }
  /** Keep building with placeholders instead of more generated images. */
  | { action: "decline-images" }
  /** Rebuild one screen that failed. Finished screens stay as they are. */
  | { action: "retry"; screenId: string }

export type AgentEvent =
  /** What the agent is doing right now. `null` clears it. */
  | { type: "status"; label: string | null }
  | { type: "reasoning-delta"; delta: string }
  | { type: "text-delta"; delta: string }
  /** Live model output for non-screen build work (data, themes, components). */
  | { type: "work-delta"; delta: string }
  /** The build process is still alive while the model is quiet. */
  | { type: "pulse" }
  /** The finished assistant reply, as saved. Ends the streamed text. */
  | { type: "message"; message: ChatMessage }
  | { type: "plan"; plan: AppPlan }
  | { type: "project-status"; status: ProjectStatus }
  | { type: "screens"; screens: ProjectScreen[] }
  | { type: "screen"; screen: ProjectScreen }
  | { type: "code-delta"; screenId: string; delta: string }
  | { type: "backend"; backend: BackendStatus }
  /** @deprecated Dreamera Keys — kept so old streams don't break. Prefer power-secret-request. */
  | { type: "secret-request"; name: string; label: string }
  /** Opens the Powers dialog focused on one Power (supabase | resend | brevo | paystack). */
  | { type: "power-request"; powerId: "supabase" | "resend" | "brevo" | "paystack" }
  /** Opens Powers → Supabase to store a third-party API secret in Supabase (never in chat). */
  | { type: "power-secret-request"; name: string; label: string }
  | { type: "error"; message: string }
  /** The person hit a plan limit, so they're shown what upgrading gets them. */
  | { type: "upgrade"; reason: UpgradeReason }
  /** Final credit usage for a planner turn or settled build. */
  | { type: "credits"; used: number; reserved?: number; refunded?: number }
  | { type: "done" }

/**
 * Where a planned screen's file lives in the generated Expo Router app. The first screen is the
 * entry. Tabs sit in a route group, which doesn't change their route.
 */
export function screenFilePath(slug: string, position: number, tab?: ScreenTab | null) {
  const folder = tab ? "app/(tabs)" : "app"
  return position === 0 ? `${folder}/index.tsx` : `${folder}/${slug}.tsx`
}

/** Whether the app's tab bar is one shared layout. Tab apps built before it draw the bar in each screen. */
export function hasTabLayout(plan: Pick<AppPlan, "navigation" | "screens">) {
  return plan.navigation === "tabs" && plan.screens.some((screen) => screen.tab)
}

/** Whether top-level pages share a generated header or sidebar shell. */
export function hasWebShell(plan: Pick<AppPlan, "navigation" | "screens">) {
  return (plan.navigation === "top-nav" || plan.navigation === "sidebar") && plan.screens.some((screen) => screen.tab)
}

/** Whether a planned screen sits in the shared shell (tabs, top nav, or sidebar). */
export function hasSharedShell(plan: Pick<AppPlan, "navigation" | "screens">) {
  return hasTabLayout(plan) || hasWebShell(plan)
}

export function screenRoute(slug: string, position: number) {
  return position === 0 ? "/" : `/${slug}`
}

export const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]*$/

export function componentFilePath(name: string) {
  return `components/${name}.tsx`
}

/** Whether this file imports the shared component. */
export function usesComponent(code: string, name: string) {
  return new RegExp(`["']@/components/${name}["']`).test(code)
}

/** A shared component's name as the person would say it: "HabitCard" is "Habit Card". */
export function componentLabel(name: string) {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
}
