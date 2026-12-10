import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"

import { db, projects } from "@/db"
import { getProjectAccess } from "@/lib/project-access"
import { getCurrentUser } from "@/lib/session"
import { getObjectUrl, safeFileName, uploadObject } from "@/lib/storage"

const MAX_ICON_BYTES = 5 * 1024 * 1024
const ACCEPTED = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp"])

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status })
}

async function ownedProject(projectId: string) {
  const user = await getCurrentUser().catch(() => null)
  if (!user) return { failure: error("Please sign in to continue.", 401) as NextResponse }
  const access = await getProjectAccess(projectId, user.id)
  if (access?.role !== "owner") return { failure: error("Project not found.", 404) as NextResponse }
  return { user, project: access.project }
}

/** Saves the home-screen icon used by native builds and ZIP/GitHub exports. */
export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const owned = await ownedProject(projectId)
  if (owned.failure) return owned.failure

  const form = await request.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File) || file.size === 0) return error("Choose a square PNG or JPG for the app icon.", 400)
  if (file.size > MAX_ICON_BYTES) return error("Keep the icon under 5 MB.", 400)
  const contentType = (file.type || "application/octet-stream").toLowerCase()
  if (!ACCEPTED.has(contentType) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
    return error("Use a PNG, JPG, or WebP image for the app icon.", 400)
  }

  const buffer = new Uint8Array(await file.arrayBuffer())
  const storageKey = `users/${owned.user.id}/projects/${owned.project.id}/app-icon/${safeFileName(file.name) || "icon.png"}`

  let iconUrl: string
  try {
    await uploadObject(storageKey, buffer, contentType.startsWith("image/") ? contentType : "image/png")
    iconUrl = await getObjectUrl(storageKey)
    await db.update(projects).set({ iconStorageKey: storageKey }).where(eq(projects.id, owned.project.id))
  } catch {
    // Local/dev without S3: keep the image on the project as a data URL.
    const dataUrl = `data:${contentType.startsWith("image/") ? contentType : "image/png"};base64,${Buffer.from(buffer).toString("base64")}`
    await db.update(projects).set({ iconStorageKey: dataUrl }).where(eq(projects.id, owned.project.id))
    iconUrl = dataUrl
  }

  return NextResponse.json({ iconUrl })
}

/** Clears a custom icon so the next export uses the branded fallback again. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const owned = await ownedProject(projectId)
  if (owned.failure) return owned.failure
  await db.update(projects).set({ iconStorageKey: null }).where(eq(projects.id, owned.project.id))
  return NextResponse.json({ iconUrl: null })
}
