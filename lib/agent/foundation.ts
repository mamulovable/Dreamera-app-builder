import { Agent } from "@openai/agents"
import { z } from "zod"

import { DATA_FIELD_TYPES, type AppPlan, type DataCollection } from "@/lib/agent-protocol"
import { BUILDER_MODEL } from "@/lib/agent/config"
import { DATA_CHANGE_INSTRUCTIONS, FOUNDATION_INSTRUCTIONS, dataChangePrompt, foundationPrompt } from "@/lib/agent/instructions"
import { streamRunText, type StreamHandlers } from "@/lib/agent/stream-run"
import {
  BASE_THEME_TOKENS,
  HEX_COLOR,
  completeTheme,
  fallbackThemePackage,
  themeFromDesign,
  type BaseThemeToken,
  type ThemePackage,
} from "@/lib/themes"

const foundationAgent = new Agent({
  name: "AppForge Foundation Designer",
  model: BUILDER_MODEL,
  instructions: FOUNDATION_INSTRUCTIONS,
})

const dataChangeAgent = new Agent({
  name: "AppForge Data Designer",
  model: BUILDER_MODEL,
  instructions: DATA_CHANGE_INSTRUCTIONS,
})

const foundationSchema = z.object({
  themes: z
    .array(
      z.object({
        name: z.string().min(1),
        mode: z.enum(["light", "dark"]),
        colors: z.object(
          Object.fromEntries(BASE_THEME_TOKENS.map((token) => [token, z.string().regex(HEX_COLOR)])) as Record<
            BaseThemeToken,
            z.ZodString
          >
        ),
      })
    )
    .min(2)
    .max(8),
  collections: z
    .array(
      z.object({
        name: z.string().min(1),
        typeName: z.string().min(1),
        fields: z.array(
          z.object({ name: z.string().min(1), type: z.enum(DATA_FIELD_TYPES), references: z.string().nullable().optional() })
        ),
        items: z.array(z.record(z.string(), z.unknown())),
        shared: z.boolean().optional(),
      })
    )
    .max(8),
})

const dataChangeSchema = foundationSchema.pick({ collections: true }).extend({
  continue: z.string().nullable().optional(),
})

const MAX_ATTEMPTS = 2
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/
const RESERVED_FIELDS = new Set(["id", "createdAt", "updatedAt"])

export type { StreamHandlers }

function slug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "theme"
}

function toThemePackage(plan: AppPlan, themes: z.infer<typeof foundationSchema>["themes"]): ThemePackage {
  // The first theme is the design the person confirmed, so its main colors are kept exactly.
  const planned = themeFromDesign(plan.design)
  const used = new Set<string>([planned.id])
  const others = themes.slice(1).map((theme) => {
    let id = slug(theme.name)
    for (let n = 2; used.has(id); n++) id = `${slug(theme.name)}-${n}`
    used.add(id)
    return completeTheme({ ...theme, id })
  })
  const first = completeTheme({
    id: planned.id,
    name: themes[0].name,
    mode: plan.design.mode,
    colors: {
      ...themes[0].colors,
      primary: plan.design.primaryColor,
      accent: plan.design.accentColor,
      background: plan.design.backgroundColor,
    },
  })
  return { activeThemeId: first.id, themes: [first, ...others] }
}

function toCollections(collections: z.infer<typeof foundationSchema>["collections"], known: string[] = []): DataCollection[] {
  const usable = collections.filter((c) => IDENTIFIER.test(c.name) && IDENTIFIER.test(c.typeName))
  const names = new Set([...known, ...usable.map((c) => c.name)])
  return usable.map((collection) => ({
    name: collection.name,
    typeName: collection.typeName,
    fields: collection.fields
      .filter((field) => IDENTIFIER.test(field.name) && !RESERVED_FIELDS.has(field.name))
      .map(({ name, type, references }) => ({
        name,
        type,
        references: type === "string" && references && names.has(references) ? references : null,
      })),
    items: collection.items.map((item, i) => ({ ...item, id: String(item.id ?? `${collection.name}-${i + 1}`) })),
    shared: collection.shared === true,
  }))
}

/**
 * Each field is a column once an app is on its backend, and built screens rely on
 * them, so what a field was stays as it was, and one left out of a change is kept.
 */
function keepExistingFields(next: DataCollection, current: DataCollection | undefined): DataCollection {
  if (!current) return next
  const added = next.fields.filter((field) => !current.fields.some((c) => c.name === field.name))
  return {
    ...next,
    fields: [
      ...current.fields.map((field) => ({
        ...field,
        references: field.references ?? next.fields.find((n) => n.name === field.name && n.type === field.type)?.references ?? null,
      })),
      ...added,
    ],
  }
}

/** Merges a patched collection into the current one: fields are kept, items update by id. */
function mergeCollection(next: DataCollection, current: DataCollection | undefined): DataCollection {
  const withFields = keepExistingFields(next, current)
  if (!current) return withFields
  const items = [...current.items]
  for (const item of next.items) {
    const id = String(item.id)
    const index = items.findIndex((row) => String(row.id) === id)
    if (index >= 0) items[index] = { ...items[index], ...item, id }
    else items.push({ ...item, id })
  }
  return { ...withFields, items, shared: next.shared || current.shared }
}

/**
 * One chunk of a multi-part data request. Blank-line separated paragraphs each
 * become their own job step so a giant curriculum update cannot hang one run.
 */
export function takeDataChunk(data: string): { chunk: string; rest: string | null } {
  const parts = data
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length > 1) {
    return { chunk: parts[0], rest: parts.slice(1).join("\n\n") }
  }
  return { chunk: data.trim(), rest: null }
}

/**
 * The parts every screen is built on: the theme package and the app's data with
 * its sample records. A failure here doesn't stop the build. It falls back to
 * themes worked out from the plan's colors, and screens start with no records.
 */
export async function generateFoundation(plan: AppPlan, handlers?: StreamHandlers) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const text = await streamRunText(foundationAgent, foundationPrompt(plan), handlers)
      const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)
      const foundation = foundationSchema.parse(JSON.parse(json))
      return {
        themePackage: toThemePackage(plan, foundation.themes),
        collections: toCollections(foundation.collections),
      }
    } catch (error) {
      console.error(`Generating the app foundation failed (attempt ${attempt})`, error)
    }
  }
  return { themePackage: fallbackThemePackage(plan.design), collections: [] }
}

export type DataChangeResult = {
  collections: DataCollection[]
  /** What's still left from this request, for the next build step. */
  continue: string | null
}

/**
 * The app's collections after one chunk of `change`. Built screens rely on the
 * current ones, so none are dropped. A failure doesn't stop the build: they stay
 * as they are. Large requests leave a `continue` string for the next step.
 */
export async function changeCollections(
  plan: AppPlan,
  change: string,
  handlers?: StreamHandlers
): Promise<DataChangeResult> {
  const current = plan.collections ?? []
  const text = await streamRunText(dataChangeAgent, dataChangePrompt(plan, change), handlers)
  try {
    const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)
    const parsed = dataChangeSchema.parse(JSON.parse(json))
    const patched = toCollections(parsed.collections, current.map((c) => c.name)).map((collection) =>
      mergeCollection(collection, current.find((c) => c.name === collection.name))
    )
    const collections = [...patched, ...current.filter((c) => !patched.some((n) => n.name === c.name))]
    const leftover = typeof parsed.continue === "string" ? parsed.continue.trim() : ""
    // Same instruction again would loop forever across job steps.
    return { collections, continue: leftover && leftover !== change.trim() ? leftover : null }
  } catch (error) {
    console.error("Changing the app's data failed", error)
    // Retry this step via the job runner; don't re-queue the same chunk as "continue".
    throw error
  }
}
