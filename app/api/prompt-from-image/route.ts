import { NextResponse } from "next/server"

import { AiProviderError, analyzeImage } from "@/lib/ai/providers"
import { MAX_PROMPT_LENGTH } from "@/lib/projects"
import { getCurrentUser } from "@/lib/session"

const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"])

export const maxDuration = 60

const DRAFT_QUESTION = `Look at this reference image and write a build prompt for an app or website that recreates this interface.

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
  if (!IMAGE_TYPES.has(file.type)) return NextResponse.json({ error: "Use a JPEG, PNG, WebP, or GIF image." }, { status: 400 })
  if (file.size > MAX_IMAGE_BYTES) return NextResponse.json({ error: "Choose an image under 4 MB." }, { status: 400 })

  try {
    const result = await analyzeImage(file, DRAFT_QUESTION, { maxTokens: 1800 })
    const prompt = result.text.trim().slice(0, MAX_PROMPT_LENGTH)
    if (!prompt) return NextResponse.json({ error: "Couldn't draft a prompt from that image. Try another one." }, { status: 502 })
    return NextResponse.json({ prompt })
  } catch (cause) {
    if (cause instanceof AiProviderError) return NextResponse.json({ error: cause.message }, { status: cause.status })
    console.error("Drafting a prompt from an image failed", cause)
    return NextResponse.json({ error: "Couldn't draft a prompt from that image. Try again." }, { status: 502 })
  }
}
