import { Agent, assistant, run, user, type AgentInputItem } from "@openai/agents"

import { htmlPagePath, type AppPlan, type PlannedScreen } from "@/lib/agent-protocol"
import { noteBuilderCall } from "@/lib/agent/call-scope"
import { BUILDER_MODEL, configureAgents } from "@/lib/agent/config"
import { visibleCode } from "@/lib/agent/validate-screen"
import { generatedImageUrlStart } from "@/lib/imagekit"
import { isImageGenerationEnabled } from "@/lib/ai-image"

const IMAGE_RULE = isImageGenerationEnabled()
  ? `Default photographs use <img> with a plain src of the form "${generatedImageUrlStart()}<what the picture shows>/<short-file-name>.jpg". Write the description with %20 for each space, and without commas, slashes, colons, or quote marks. Describe a real picture with no text in it. Exception: when the person uploaded a photo or pasted an https image URL to use (hero, portrait, gallery), put that exact https URL in src — never replace their photo with a new generation URL. The home page may use up to 6 generated photos plus any user-supplied ones. Any other page may use up to 3 generated. Every image has a useful alt.`
  : `Photographs use <img src="https://picsum.photos/seed/<word>/1200/800" alt="...">, or — when the person supplied a photo/URL — that exact https URL in src. The home page may use up to 6. Any other page may use up to 3.`

const CSS_INSTRUCTIONS = `You are the AppForge site designer. You write the shared stylesheet for one Lovable-style marketing website. Reply with only the CSS. No markdown fences and no explanation.

The site is HTML, CSS, and JavaScript in a desktop browser. Design desktop-first (about 1200px+), then stack below 840px. It should feel like a modern AI-built marketing site: sticky header, full-bleed hero, asymmetric sections, overlapping photos, mixed type, and light motion — never a phone app stretched wide.

# Contract
Pages will use these hooks. Define all of them.
- :root holds --bg, --surface, --text, --muted, --primary, --on-primary, --accent, --font-heading, --font-body, --radius, --shadow, --header-h, --wrap, --section-y.
- *, *::before, *::after { box-sizing: border-box }. html { scroll-behavior: smooth }. body uses --bg, --text, --font-body, margin 0, and antialiased text.
- header.site-header is position: sticky; top: 0; z-index high; full width; min-height: var(--header-h) at least 72px on desktop. Prefer a soft translucent/blurred surface over a heavy solid bar. Inside: .brand (left), nav.site-nav (center or right of brand), and a .btn.btn-primary CTA. On desktop, nav links are always visible as a horizontal row — never hamburger-first.
- Below 840px only: hide nav.site-nav until it has .is-open, show button.menu-button, and let .is-open nav become a simple vertical panel under the header.
- .brand is the product name, large enough to read as the brand (not a tiny eyebrow). .btn and .btn-primary are pills; .btn-primary uses --primary and --on-primary.
- main is the page. .section is a vertical band with padding-block: var(--section-y). .section.alt uses --surface. .wrap is centered, max-width: var(--wrap) (~1120px), with horizontal padding.
- .hero is the first viewport: desktop split (copy + visual) or full-bleed image with overlay copy. .hero-copy and .hero-visual. .hero h1 is large (clamp roughly 2.75rem to 4.5rem). First viewport holds brand signal, one headline, one short support line, and one CTA group — not a card grid.
- Layout helpers: .row (flex, gap), .grid-2, .grid-3, .split (two columns, uneven ok), .stack (vertical gap). Cards use .card with hover lift. .stat, .quote, .logo-row, .cta-band, .site-footer.
- .reveal starts slightly down and faded. .reveal.is-in is in place. Transition about 0.6s.
- Images are object-fit: cover. Focus styles on links and buttons are visible.
- @media (max-width: 840px) stacks .row / .grid-2 / .grid-3 / .split / .hero, shrinks hero type, and shows the menu button.

# Design
Use the plan's two fonts, colors, and the two signature techniques named in the style. Do not invent a third palette. Text must stay readable on its background. No purple glow, no generic centered template as the only idea.`

const JS_INSTRUCTIONS = `You are the AppForge site engineer. You write the shared script for one static Lovable-style website. Reply with only the JavaScript. No markdown fences, no imports, and no explanation.

The script runs from <script src="site.js" defer>. It must:
- Toggle nav.site-nav.is-open when button.menu-button is clicked, and close it when a nav link is clicked or Escape is pressed.
- Add .is-in to each .reveal when it enters the viewport. If IntersectionObserver is missing, add .is-in immediately.
- On submit of a form, prevent the default, show a short confirmation in an element with [data-form-status] inside that form, and leave the fields in place.
Do not use a framework, do not fetch a backend, and do not navigate with location changes other than normal links.`

const PAGE_INSTRUCTIONS = `You are the AppForge page builder. You write one complete HTML page of a Lovable-style desktop marketing website. Reply with only the document, starting at <!DOCTYPE html>. No markdown fences and no explanation.

The page is a real document people open in a browser. It is not React and not React Native. Compose desktop-first like Lovable / modern SaaS landing pages — not a mobile app UI.
- The head loads the two fonts from fonts.googleapis.com, then <link rel="stylesheet" href="styles.css">.
- The body ends with <script src="site.js" defer></script>.
- Use header.site-header, .brand, button.menu-button, nav.site-nav, main, and footer.site-footer. Top-level pages listed in the prompt belong in the nav as text links. The current page's link has aria-current="page". Put one primary CTA button in the header when it fits (Contact, Book, Get started).
- On the home page, the first viewport is a .hero: product/brand name visible at hero scale or in the header, one headline, one short supporting sentence, one CTA group, and one dominant image or visual. Do not put feature card grids, stats strips, or secondary promos in that first viewport.
- After the hero, build the planned sections as .section bands with .wrap, using .split / .grid-2 / .grid-3 / .row for desktop composition. End with footer.site-footer (brand, link columns, contact, copyright).
- Sections that should animate in use class="reveal".
- A unique layout for this page goes in one <style> block in the head, using the CSS variables from styles.css. Shared chrome stays in the classes from styles.css.
- At 1100px and wider the page is a desktop composition: overlapping imagery, mixed type, uneven grids. Below 840px those rows stack. Do not draw a phone frame, bottom tab bar, app status bar, or hamburger menu as the desktop nav.
- Write real copy for this business. Never use lorem ipsum, and never the generic template of a small centered title plus three identical cards.
- ${IMAGE_RULE}
- Links to other pages of this site use the exact filenames you are given, such as href="index.html". External links use https and rel="noreferrer".`

const cssAgent = new Agent({ name: "AppForge Site Styles", model: BUILDER_MODEL, instructions: CSS_INSTRUCTIONS })
const jsAgent = new Agent({ name: "AppForge Site Script", model: BUILDER_MODEL, instructions: JS_INSTRUCTIONS })
const pageAgent = new Agent({ name: "AppForge HTML Page", model: BUILDER_MODEL, instructions: PAGE_INSTRUCTIONS })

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

# Build like Lovable
Desktop-first marketing site. Sticky top nav with text links. Full-bleed or split hero. Section bands — not phone list screens.`
}

function pageList(plan: AppPlan) {
  return plan.screens
    .map((screen, index) => {
      const file = htmlPagePath(screen.id, index)
      const nav = screen.tab ? `, nav label "${screen.tab.label}"` : ""
      return `- ${file}: ${screen.name}. ${screen.purpose}${nav}`
    })
    .join("\n")
}

export function htmlPageProblems(code: string, plan: AppPlan) {
  const problems: string[] = []
  const lower = code.toLowerCase()
  if (!lower.includes("<!doctype html") || !lower.includes("<html") || !lower.includes("</html>")) {
    problems.push("It must be one complete HTML document, from <!DOCTYPE html> through </html>.")
  }
  if (!/href=["']styles\.css["']/.test(code)) problems.push('The head must include <link rel="stylesheet" href="styles.css">.')
  if (!/src=["']site\.js["']/.test(code)) problems.push('The body must end with <script src="site.js" defer></script>.')
  if (!lower.includes("<header") || !lower.includes("<main") || !lower.includes("<footer")) {
    problems.push("The page needs a header, a main, and a footer.")
  }
  if (/\b(react|expo|jsx)\b/i.test(code)) problems.push("This is an HTML page. Do not mention React, Expo, or JSX.")
  if (/tab-bar|bottom-nav|phone-frame|notch/i.test(code)) {
    problems.push("This is a desktop website. Do not draw phone chrome, a notch, or a bottom tab bar.")
  }
  const files = new Set(plan.screens.map((screen, index) => htmlPagePath(screen.id, index)))
  const links = [...code.matchAll(/href=["']([^"']+\.html)["']/gi)].map((match) => match[1].split("/").pop()!)
  const unknown = [...new Set(links.filter((file) => !files.has(file) && file !== "index.html"))]
  if (unknown.length > 0) problems.push(`It links to ${unknown.join(", ")}, which is not a page of this site.`)
  return problems
}

export function cssProblems(code: string) {
  const problems: string[] = []
  if (!code.includes(":root")) problems.push("The stylesheet needs a :root block with the color and font variables.")
  if (!code.includes(".site-header") || !code.includes(".site-nav") || !code.includes(".btn-primary")) {
    problems.push("Define .site-header, .site-nav, and .btn-primary.")
  }
  if (!code.includes(".hero") || !code.includes(".wrap") || !code.includes(".section")) {
    problems.push("Define .hero, .wrap, and .section for the desktop landing layout.")
  }
  if (!code.includes("@media")) problems.push("Add a max-width: 840px media query that stacks the layout.")
  if (code.includes("```")) problems.push("Reply with CSS only, without a code fence.")
  return problems
}

export function jsProblems(code: string) {
  const problems: string[] = []
  if (!code.includes("menu-button") || !code.includes("site-nav")) problems.push("The script must open nav.site-nav from button.menu-button.")
  if (!code.includes("reveal")) problems.push("The script must reveal .reveal elements.")
  if (/\b(import|require|export)\b/.test(code)) problems.push("Use plain script. No imports or exports.")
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

export function generateSiteCss(plan: AppPlan, signal: AbortSignal, onDelta?: (delta: string) => void) {
  noteBuilderCall("page", "Styles")
  return writeFile(cssAgent, `${planBrief(plan)}\n\nWrite styles.css now.`, cssProblems, signal, onDelta)
}

export function generateSiteJs(plan: AppPlan, signal: AbortSignal, onDelta?: (delta: string) => void) {
  noteBuilderCall("page", "Script")
  return writeFile(jsAgent, `${planBrief(plan)}\n\nWrite site.js now.`, jsProblems, signal, onDelta)
}

export function generateHtmlPage(
  plan: AppPlan,
  screen: PlannedScreen,
  position: number,
  edit: { code: string; request: string } | null,
  signal: AbortSignal,
  onDelta: (delta: string) => void
) {
  noteBuilderCall("page", screen.name)
  const file = htmlPagePath(screen.id, position)
  const classes = [...new Set([...(plan.site?.css ?? "").matchAll(/\.([A-Za-z][\w-]*)/g)].map((match) => match[1]))].slice(0, 60)
  const prompt = `${planBrief(plan)}

# Pages
${pageList(plan)}

# Shared classes
${classes.join(", ") || "site-header, site-nav, menu-button, btn, btn-primary, wrap, section, hero, split, grid-2, grid-3, card, reveal, site-footer"}

# This page
File: ${file}
Name: ${screen.name}
Purpose: ${screen.purpose}
Key elements:
${screen.keyElements.map((element) => `- ${element}`).join("\n")}
${edit ? `\n# Current file\n${edit.code}\n\n# Requested change\n${edit.request}\n\nMake this change and keep everything else. Keep image urls already in the file unless the request asks to replace a specific image (hero, portrait, etc.) — then set that <img src> to the exact https URL named in the request (uploaded asset or pasted link). Never swap their photo for a generated or picsum URL.\n` : ""}
Write ${file} now.`
  return writeFile(pageAgent, prompt, (code) => htmlPageProblems(code, plan), signal, onDelta)
}
