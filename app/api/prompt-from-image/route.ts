import { NextResponse } from "next/server"
import { and, asc, eq } from "drizzle-orm"

import { db, projects, screens } from "@/db"
import { AiProviderError, analyzeImage } from "@/lib/ai/providers"
import { PlanLimitError, planLimitResponse, refundCredits, spendCredits } from "@/lib/billing/credits"
import { IMAGE_CREDITS } from "@/lib/plans"
import { MAX_PROMPT_LENGTH } from "@/lib/projects"
import { getCurrentUser } from "@/lib/session"

const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"])
const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif"])
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const maxDuration = 60

const NEW_APP_QUESTION = `Look at this reference image and write a build prompt for an app or website that recreates this interface.

Include:
- what the product is and who it is for
- the overall theme and mood
- the approximate colors: backgrounds, cards, text, and accents
- the layout, screens or sections, and the main controls
- typography and card style when they are visible

Treat names, labels, prices, dates, and other text in the image as sample content, not as requirements. Say they are examples the app can replace.

Write the prompt as instructions the person can edit before building. Do not mention these rules. Reply with only the prompt.`

/** Drafts a build prompt from a reference image. The person reviews it before anything is built. */
export async function POST(request: Request) {
  const user = await getCurrentUser().catch(() => null)
  if (!user) return NextResponse.json({ error: "Please sign in to draft a prompt from an image." }, { status: 401 })

  const form = await request.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose an image first." }, { status: 400 })
  const extension = file.name.split(".").pop()?.toLowerCase() ?? ""
  const imageType = IMAGE_TYPES.has(file.type) ? (file.type === "image/jpg" ? "image/jpeg" : file.type) : IMAGE_EXTENSIONS.has(extension) ? `image/${extension === "jpg" ? "jpeg" : extension}` : ""
  if (!imageType) return NextResponse.json({ error: "Use a JPEG, PNG, WebP, or GIF image." }, { status: 400 })
  if (file.size > MAX_IMAGE_BYTES) return NextResponse.json({ error: "Choose an image under 4 MB." }, { status: 400 })

  const typed = String(form?.get("prompt") ?? "").trim().slice(0, MAX_PROMPT_LENGTH)
  const projectId = String(form?.get("projectId") ?? "").trim()
  let question = typed
    ? `${NEW_APP_QUESTION}\n\nThe person already wrote this, and the draft should keep their intent:\n${typed}`
    : NEW_APP_QUESTION
  let chargeProjectId: string | null = null

  if (projectId) {
    if (!UUID_PATTERN.test(projectId)) return NextResponse.json({ error: "Project not found." }, { status: 404 })
    const [project] = await db
      .select({ id: projects.id, title: projects.title, prompt: projects.prompt, platform: projects.platform, plan: projects.plan })
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.userId, user.id)))
    if (!project) return NextResponse.json({ error: "Project not found." }, { status: 404 })
    const screenRows = await db
      .select({ name: screens.name })
      .from(screens)
      .where(eq(screens.projectId, project.id))
      .orderBy(asc(screens.position))
    question = followUpQuestion(project, screenRows.map((row) => row.name), typed)
    chargeProjectId = project.id
  }

  const reference = `image-draft:${crypto.randomUUID()}`
  try {
    await spendCredits(user.id, IMAGE_CREDITS, { reason: "image", projectId: chargeProjectId, reference })
  } catch (cause) {
    if (cause instanceof PlanLimitError) return planLimitResponse(cause)
    throw cause
  }

  try {
    const picture = file.type === imageType ? file : new File([file], file.name, { type: imageType })
    const result = await analyzeImage(picture, question, { maxTokens: 1800 })
    const prompt = result.text.trim().slice(0, MAX_PROMPT_LENGTH)
    if (!prompt) {
      await refundCredits(user.id, IMAGE_CREDITS, { reference: `refund:${reference}` })
      return NextResponse.json({ error: "Couldn't draft a prompt from that image. Try another one." }, { status: 502 })
    }
    return NextResponse.json({ prompt, credits: IMAGE_CREDITS })
  } catch (cause) {
    await refundCredits(user.id, IMAGE_CREDITS, { reference: `refund:${reference}` })
    if (cause instanceof AiProviderError) return NextResponse.json({ error: cause.message }, { status: cause.status })
    console.error("Drafting a prompt from an image failed", cause)
    return NextResponse.json({ error: "Couldn't draft a prompt from that image. Try again." }, { status: 502 })
  }
}

function followUpQuestion(
  project: { title: string; prompt: string; platform: string; plan: { appName?: string; tagline?: string; summary?: string; targetUsers?: string; screens?: { name: string }[] } | null },
  screenNames: string[],
  typed: string
) {
  const plan = project.plan
  const screens = screenNames.length > 0 ? screenNames : (plan?.screens ?? []).map((screen) => screen.name)
  return `The person is editing an existing app. Write a follow-up instruction they can send to the builder. The instruction must change this app. It must not describe a new app.

Current app:
- name: ${plan?.appName || project.title}
- platform: ${project.platform}
- tagline: ${plan?.tagline || "none yet"}
- summary: ${plan?.summary || project.prompt}
- audience: ${plan?.targetUsers || "the people this app is already for"}
- screens: ${screens.length > 0 ? screens.join(", ") : "none built yet"}
- original request: ${project.prompt.slice(0, 1200)}

${typed ? `What they already typed in the follow-up box:\n${typed}\n` : "They have not typed a follow-up yet.\n"}
The attached image is a visual reference for the change. Use its layout, structure, and style. Keep this app's purpose, name, audience, and content. Names, labels, prices, and other text in the image are sample content from the reference. Do not copy the reference product, brand, or subject into this app.

If they typed a request, the instruction must carry out that request and use the image as the reference for how the change should look or be structured.
If they typed nothing, infer the change the image suggests, and write it as an edit to this existing app.

Write the instruction so they can edit it before sending. Do not mention these rules. Reply with only the instruction.`
}
