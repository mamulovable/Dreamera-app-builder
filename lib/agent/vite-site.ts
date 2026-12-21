import { Agent, assistant, run, user, type AgentInputItem } from "@openai/agents"

import { vitePageComponentName, vitePagePath, type AppPlan, type PlannedScreen } from "@/lib/agent-protocol"
import { noteBuilderCall } from "@/lib/agent/call-scope"
import { BUILDER_MODEL, configureAgents } from "@/lib/agent/config"
import { visibleCode } from "@/lib/agent/validate-screen"
import { generatedImageUrlStart } from "@/lib/imagekit"
import { isImageGenerationEnabled } from "@/lib/ai-image"

const IMAGE_RULE = isImageGenerationEnabled()
  ? `Default photographs use <img> with src of the form "${generatedImageUrlStart()}<what the picture shows>/<short-file-name>.jpg". Encode spaces as %20. No commas, slashes, colons, or quotes in the description. Exception: when the person uploaded a photo or pasted an https image URL, put that exact URL in src. Home may use up to 6 generated photos; other pages up to 3.`
  : `Photographs use <img src="https://picsum.photos/seed/<word>/1200/800" alt="...">, or the person's exact https URL when they supplied one. Home may use up to 6; other pages up to 3.`

const PAGE_INSTRUCTIONS = `You are the AppForge Website v3 page builder. You write one React page for a Vite + React + TypeScript + Tailwind site that already has a starter template (like Lovable). Reply with ONLY the complete .tsx file. No markdown fences and no explanation.

# Stack
- React 19 function component, TypeScript, Tailwind utility classes.
- Default-export the page component.
- You may import from: "react", "react-router-dom", "lucide-react", "@/components/ui/button", "@/lib/utils", "@/lib/site".
- Do NOT import SiteHeader or SiteFooter — the shared App shell already draws them.
- Do NOT use React Native, Expo, StyleSheet, or View/Text.

# Lovable-style layout
- Desktop first (~1200px). Stack only with responsive Tailwind (md:/lg:).
- Home / landing first viewport: brand-level product cue, one giant headline, one short supporting sentence, one CTA group, one dominant visual. No feature card grids or stat strips in that first viewport.
- Later sections: full-width bands with max-w-6xl content, asymmetric splits, overlapping imagery, uneven grids — not three identical cards as the only idea.
- Never draw a sticky site header, sidebar, bottom tab bar, phone frame, or hamburger-first desktop nav.
- Write real copy for this business. Never lorem ipsum. Never a purple glow generic template.
- ${IMAGE_RULE}

# Code quality
- Use semantic HTML (section, h1/h2, p, a, form, button).
- Prefer Link from react-router-dom for in-site routes you are given.
- Keep the file focused; a landing page may be longer (~200–350 lines).`

const pageAgent = new Agent({ name: "AppForge Vite Page", model: BUILDER_MODEL, instructions: PAGE_INSTRUCTIONS })

function planBrief(plan: AppPlan) {
  return `# Site
${plan.appName}: ${plan.tagline}
${plan.summary}
For: ${plan.targetUsers}

# Design
Style: ${plan.design.style}
Mode: ${plan.design.mode}
Primary: ${plan.design.primaryColor}
Accent: ${plan.design.accentColor}
Background: ${plan.design.backgroundColor}

# Starter
This project already has a Vite + React + Tailwind starter with SiteHeader, SiteFooter, Button, and site metadata. Build only this page body.`
}

function pageList(plan: AppPlan) {
  return plan.screens
    .map((screen, index) => {
      const file = vitePagePath(screen.id, index)
      const route = index === 0 ? "/" : `/${screen.id}`
      const nav = screen.tab ? `, nav "${screen.tab.label}"` : ""
      return `- ${file} → ${route}: ${screen.name}. ${screen.purpose}${nav}`
    })
    .join("\n")
}

export function vitePageProblems(code: string, plan: AppPlan, screen: PlannedScreen, position: number) {
  const problems: string[] = []
  const name = vitePageComponentName(screen.id, position)
  if (!/export\s+default\s+function\s+\w+/.test(code) && !/export\s+default\s+\w+/.test(code)) {
    problems.push("Export a default React function component.")
  }
  if (/\b(StyleSheet|react-native|expo-router|SafeAreaView)\b/.test(code)) {
    problems.push("This is a Vite React website. Do not use React Native or Expo APIs.")
  }
  if (/SiteHeader|SiteFooter/.test(code)) {
    problems.push("Do not import SiteHeader or SiteFooter; the App shell already renders them.")
  }
  if (code.includes("```")) problems.push("Reply with the .tsx file only, without a markdown fence.")
  const routes = new Set(plan.screens.map((entry, index) => (index === 0 ? "/" : `/${entry.id}`)))
  const links = [...code.matchAll(/to=["']([^"']+)["']/g)].map((match) => match[1])
  const unknown = [...new Set(links.filter((href) => href.startsWith("/") && !routes.has(href) && href !== "#"))]
  if (unknown.length > 0) problems.push(`It links to ${unknown.join(", ")}, which is not a route of this site.`)
  if (!code.includes(name) && !/export\s+default\s+function/.test(code)) {
    problems.push(`Name the default export something like ${name}.`)
  }
  return problems
}

async function writeFile(
  agent: Agent,
  prompt: string,
  problems: (code: string) => string[],
  signal: AbortSignal,
  onDelta?: (delta: string) => void
) {
  const generate = async (input: AgentInputItem[]) => {
    const result = await run(agent, input, { stream: true, signal })
    let raw = ""
    let shown = ""
    for await (const event of result) {
      if (event.type !== "raw_model_stream_event" || event.data.type !== "output_text_delta") continue
      raw += event.data.delta
      const next = visibleCode(raw)
      if (onDelta && next.length > shown.length && next.startsWith(shown)) {
        onDelta(next.slice(shown.length))
        shown = next
      }
    }
    await result.completed
    signal.throwIfAborted()
    return `${visibleCode(raw).trim()}\n`
  }

  configureAgents()
  const first = user(prompt)
  let code = await generate([first])
  const found = problems(code)
  if (found.length === 0) return code
  return generate([
    first,
    assistant(code),
    user(`This file has problems:\n${found.map((problem) => `- ${problem}`).join("\n")}\nRewrite the complete file with these fixed. Reply with only the file.`),
  ])
}

export function generateVitePage(
  plan: AppPlan,
  screen: PlannedScreen,
  position: number,
  edit: { code: string; request: string } | null,
  signal: AbortSignal,
  onDelta: (delta: string) => void
) {
  noteBuilderCall("page", screen.name)
  const file = vitePagePath(screen.id, position)
  const name = vitePageComponentName(screen.id, position)
  const route = position === 0 ? "/" : `/${screen.id}`
  const prompt = `${planBrief(plan)}

# Pages / routes
${pageList(plan)}

# This page
File: ${file}
Component name: ${name}
Route: ${route}
Purpose: ${screen.purpose}
Key elements:
${screen.keyElements.map((element) => `- ${element}`).join("\n")}
${edit ? `\n# Current file\n${edit.code}\n\n# Requested change\n${edit.request}\n\nMake this change and keep everything else. Keep image urls already in the file unless the request asks to replace a specific image — then set that <img src> to the exact https URL named in the request.\n` : ""}
Write ${file} now. Default-export function ${name}.`
  return writeFile(pageAgent, prompt, (code) => vitePageProblems(code, plan, screen, position), signal, onDelta)
}
