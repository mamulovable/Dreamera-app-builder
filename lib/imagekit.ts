// Server-only client for ImageKit. Uploads and prompt edits still go through ImageKit.
// New pictures are drawn by Cloudflare Workers AI, stored in R2, and delivered by ImageKit.
// Never import this from client components.
//
// The agent writes a marker url with the prompt in the path. The build replaces that marker
// with the ImageKit url of the saved R2 object before the code is kept. A transformed image
// is saved as a file of its own.

import { createHash, randomUUID } from "node:crypto"

import { eq, sql } from "drizzle-orm"
import ImageKit, { toFile } from "@imagekit/nodejs"

import { db, projects } from "@/db"
import {
  ImageGenerationError,
  cleanImagePrompt,
  generatedImageStored,
  imageSlug,
  isImageGenerationEnabled,
  placeholderImageUrl,
  storeGeneratedImage,
} from "@/lib/ai-image"
import { chargeForGeneratedImage, refundGeneratedImage } from "@/lib/billing/credits"
import { AUTO_IMAGE_LIMIT } from "@/lib/plans"

/** Can take up to a minute, according to ImageKit. */
const AI_TIMEOUT_MS = 90_000
const POLL_INTERVAL_MS = 3_000
/** The most images one build step generates, after the person has approved going past the automatic limit. */
const MAX_IMAGES_PER_STEP = 24

/** The build stopped so the person can approve more generated images. */
export class ImageApprovalNeeded extends Error {
  constructor(readonly made: number) {
    super("This app needs approval before it generates more images.")
  }
}

/** Marker the agent writes. The build replaces it with a real ImageKit URL. */
const GENERATED_IMAGE_PATH = "generated-prompt-"
/** Older builds wrote ImageKit's own generation path. Still recognized so those urls get replaced. */
const LEGACY_GENERATED_IMAGE_PATH = "ik-genimg-prompt-"

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
}

export const UPLOADABLE_IMAGE_TYPES = Object.keys(EXTENSIONS)

/** A problem with a message that's safe to show the person. */
export class ImageKitError extends Error {
  constructor(
    message: string,
    readonly status = 502
  ) {
    super(message)
  }
}

/** ImageKit uploads and prompt edits run only when ImageKit is switched on and has its keys. */
export function isImageKitEnabled() {
  const { IMAGEKIT_ENABLED, IMAGEKIT_PRIVATE_KEY, IMAGEKIT_URL_ENDPOINT } = process.env
  return IMAGEKIT_ENABLED === "true" && Boolean(IMAGEKIT_PRIVATE_KEY && IMAGEKIT_URL_ENDPOINT)
}

function assertEnabled() {
  if (!isImageKitEnabled()) throw new ImageKitError("Image tools aren't turned on for this app.", 503)
}

let client: ImageKit | null = null

function getClient() {
  assertEnabled()
  client ??= new ImageKit({ privateKey: process.env.IMAGEKIT_PRIVATE_KEY })
  return client
}

function getEndpoint() {
  const endpoint = process.env.IMAGEKIT_URL_ENDPOINT?.replace(/\/+$/, "")
  if (!endpoint) throw new ImageKitError("Image tools aren't turned on for this app.", 503)
  return endpoint
}

/** Edit-mode tools are on when pictures can be generated, or when ImageKit can store and edit them. */
export function imageToolsEnabled() {
  return isImageGenerationEnabled() || isImageKitEnabled()
}

function imageKitFailure(cause: unknown): never {
  if (cause instanceof ImageGenerationError) throw new ImageKitError(cause.message, cause.status)
  throw cause
}

const projectFolder = (projectId: string) => `/appforge/${projectId}`

async function saveFile(projectId: string, file: Parameters<ImageKit["files"]["upload"]>[0]["file"], fileName: string) {
  const uploaded = await getClient().files.upload({
    file,
    fileName,
    folder: projectFolder(projectId),
    useUniqueFileName: true,
  })
  if (!uploaded.filePath) throw new Error("ImageKit didn't say where it saved the file.")
  return `${getEndpoint()}${uploaded.filePath}`
}

async function saveBytes(projectId: string, bytes: Uint8Array, contentType: string, name: string) {
  const fileName = `${name}.${EXTENSIONS[contentType] ?? "jpg"}`
  return saveFile(projectId, await toFile(bytes, fileName, { type: contentType }), fileName)
}

/** Waits for ImageKit to finish an AI url. It answers with a 200 and a web page until then. */
async function waitForImage(url: string, timeoutMs = AI_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs
  while (true) {
    // Without this, ImageKit can answer with a format like AVIF that phones can't all show.
    const response = await fetch(url, {
      headers: { Accept: "image/jpeg,image/png" },
      cache: "no-store",
      signal: AbortSignal.timeout(Math.max(deadline - Date.now(), 1_000)),
    })
    if (response.headers.get("is-intermediate-response") === "true") {
      await response.body?.cancel()
      if (Date.now() + POLL_INTERVAL_MS > deadline) {
        throw new ImageKitError("The AI is taking longer than usual. Please try again in a minute.", 504)
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
      continue
    }
    const contentType = response.headers.get("content-type")?.split(";")[0].trim() ?? ""
    if (!response.ok || !contentType.startsWith("image/")) {
      await response.body?.cancel()
      console.error(`ImageKit answered an AI request with ${response.status} (${contentType}): ${response.headers.get("ik-error") ?? "no details"}`)
      throw new ImageKitError("The AI couldn't make this image. Try describing it differently, or try again in a few minutes.")
    }
    return { bytes: new Uint8Array(await response.arrayBuffer()), contentType }
  }
}

export async function uploadImage(projectId: string, bytes: Uint8Array, contentType: string) {
  return saveBytes(projectId, bytes, contentType, "upload")
}

/** The start of a generation marker url, for telling the agent how to write one. */
export function generatedImageUrlStart() {
  if (!isImageGenerationEnabled()) throw new ImageKitError("Image tools aren't turned on for this app.", 503)
  return `${getEndpoint()}/${GENERATED_IMAGE_PATH}`
}

/** Signs the ImageKit URL when a private key is set, so accounts that restrict unsigned URLs can still show it. */
function deliveryUrl(storedUrl: string) {
  const privateKey = process.env.IMAGEKIT_PRIVATE_KEY
  if (!privateKey || !storedUrl.startsWith(`${getEndpoint()}/`)) return storedUrl
  const src = storedUrl.slice(getEndpoint().length)
  return new ImageKit({ privateKey }).helper.buildSrc({ urlEndpoint: getEndpoint(), src, signed: true })
}

/** ImageKit has to fetch the R2 object before the app can show it. A missing origin or a bad key comes back as a 404. */
async function assertDeliveredImage(url: string) {
  const deadline = Date.now() + 20_000
  while (true) {
    const response = await fetch(url, {
      headers: { Accept: "image/jpeg,image/png,image/*" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    })
    const contentType = response.headers.get("content-type")?.split(";")[0].trim() ?? ""
    if (response.ok && contentType.startsWith("image/")) {
      await response.body?.cancel()
      return
    }
    const details = response.headers.get("ik-error") || contentType || "no details"
    await response.body?.cancel()
    if (Date.now() + 1_500 > deadline) {
      console.error(`ImageKit couldn't deliver a generated image (${response.status}): ${details}`)
      throw new ImageGenerationError("The AI couldn't make this image. Try describing it differently, or try again in a few minutes.")
    }
    await new Promise((resolve) => setTimeout(resolve, 1_500))
  }
}

async function readyDeliveryUrl(storedUrl: string) {
  const url = deliveryUrl(storedUrl)
  await assertDeliveredImage(url)
  return url
}

/** A new image each time, stored in R2 and delivered by ImageKit. */
export async function generateImage(projectId: string, prompt: string) {
  void projectId
  try {
    const stored = await storeGeneratedImage(prompt, { key: `generated/${Date.now()}-${imageSlug(prompt)}-${randomUUID().slice(0, 8)}.jpg` })
    return await readyDeliveryUrl(stored)
  } catch (cause) {
    imageKitFailure(cause)
  }
}

/** Where `url` is in this project's folder, or null if ImageKit has to fetch a copy first. */
function pathInProject(projectId: string, url: URL) {
  const start = `${getEndpoint()}${projectFolder(projectId)}/`
  const plain = `${url.origin}${url.pathname}`
  return plain.startsWith(start) && !url.search ? plain.slice(getEndpoint().length) : null
}

export async function transformImage(projectId: string, sourceUrl: string, prompt: string) {
  const urlEndpoint = getEndpoint()
  const imagekit = getClient()
  let source: URL
  try {
    source = new URL(sourceUrl)
  } catch {
    throw new ImageKitError("This image's url isn't valid, so it can't be changed.", 400)
  }
  if (source.protocol !== "https:" && source.protocol !== "http:") {
    throw new ImageKitError("This image's url isn't valid, so it can't be changed.", 400)
  }
  // ImageKit does the fetching here, so a url someone typed never reaches into our own network.
  let src = pathInProject(projectId, source)
  if (!src) {
    const copy = await saveFile(projectId, source.href, "source.jpg").catch((cause) => {
      console.error("ImageKit couldn't fetch an image to change", cause)
      throw new ImageKitError("Couldn't load this image. Check that its url opens in a browser, or replace it first.")
    })
    src = copy.slice(urlEndpoint.length)
  }
  // Encoded, since a comma or a slash in plain text would end the transformation.
  const encoded = encodeURIComponent(Buffer.from(prompt, "utf8").toString("base64"))
  const url = imagekit.helper.buildSrc({ urlEndpoint, src, transformation: [{ aiEdit: `prompte-${encoded}` }], signed: true })
  const { bytes, contentType } = await waitForImage(url)
  return saveBytes(projectId, bytes, contentType, "edited")
}

// ---------- Images the agent asks for ----------

/** Every string in `value`, changed by `change`. */
function mapStrings<T>(value: T, change: (text: string) => string): T {
  if (typeof value === "string") return change(value) as T
  if (Array.isArray(value)) return value.map((inner) => mapStrings(inner, change)) as T
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, mapStrings(inner, change)])) as T
  }
  return value
}

/** The generation marker urls in `text` that the agent wrote, which aren't ready to show yet. */
function replaceWrittenUrls(text: string, change: (written: { url: string; prompt: string; name: string }) => string) {
  if (!text.includes(GENERATED_IMAGE_PATH) && !text.includes(LEGACY_GENERATED_IMAGE_PATH)) return text
  const endpoint = getEndpoint().replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")
  const paths = `${GENERATED_IMAGE_PATH}|${LEGACY_GENERATED_IMAGE_PATH}`
  const written = new RegExp(`${endpoint}/(?:${paths})([^/"\`\\n]+)/([^"'\`\\s?]+)(?:\\?[^"'\`\\s]*)?`, "g")
  return text.replace(written, (url, prompt: string, name: string) => (name.startsWith("appforge/") ? url : change({ url, prompt, name })))
}

function decodedPrompt(prompt: string) {
  try {
    return decodeURIComponent(prompt)
  } catch {
    return prompt
  }
}

export function hasGeneratedImages(value: unknown) {
  if (!isImageGenerationEnabled()) return false
  let found = false
  mapStrings(value, (text) =>
    replaceWrittenUrls(text, ({ url }) => {
      found = true
      return url
    })
  )
  return found
}

/**
 * `value`, which is code or data the agent wrote, with its generation urls moved to the
 * project's folder and ready to show. The file name comes from the prompt as well, so a
 * rewrite of a screen keeps its image, and one image is never mistaken for another. An image
 * that can't be made gets a placeholder, so a build never fails or shows a broken image over it.
 */
export async function fillGeneratedImages<T>(projectId: string, value: T): Promise<T> {
  if (!hasGeneratedImages(value)) return value
  const written = new Map<string, { prompt: string; name: string }>()
  mapStrings(value, (text) =>
    replaceWrittenUrls(text, ({ url, prompt, name }) => {
      written.set(url, { prompt: decodedPrompt(prompt), name })
      return url
    })
  )

  const [project] = await db
    .select({ userId: projects.userId, plan: projects.plan })
    .from(projects)
    .where(eq(projects.id, projectId))
  if (!project?.plan) throw new Error(`Project ${projectId} has no plan to fill images for.`)

  let made = project.plan.generatedImages ?? 0
  const approved = project.plan.extraImagesApproved === true
  const declined = project.plan.extraImagesDeclined === true
  const finished = new Map<string, string>()

  // One at a time, so the automatic limit and the credit charge stay exact.
  for (const [url, { prompt, name }] of [...written].slice(0, MAX_IMAGES_PER_STEP)) {
    const hash = createHash("sha1").update(cleanImagePrompt(prompt)).digest("hex").slice(0, 8)
    const slug = name.split("/").pop()!.replace(/\.\w+$/, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 40) || imageSlug(prompt)
    // One picture per prompt, even when the agent writes it again under another file name.
    const key = `generated/${projectId}/${hash}.jpg`
    const legacyKey = `generated/${projectId}/${slug}-${hash}.jpg`
    try {
      let storeKey = key
      let reused = await generatedImageStored(key)
      if (!reused && (await generatedImageStored(legacyKey))) {
        reused = true
        storeKey = legacyKey
      }
      const chargeKey = reused && storeKey === legacyKey ? legacyKey : hash
      if (!reused && declined && made >= AUTO_IMAGE_LIMIT) {
        finished.set(url, placeholderImageUrl(prompt))
        continue
      }
      if (!reused && !approved && made >= AUTO_IMAGE_LIMIT) throw new ImageApprovalNeeded(made)

      // A saved picture was charged when it was first made. Charge again only when that charge was refunded.
      if (!(await chargeForGeneratedImage(project.userId, projectId, chargeKey))) {
        finished.set(url, placeholderImageUrl(prompt))
        continue
      }

      try {
        const stored = await storeGeneratedImage(prompt, { key: storeKey, reuseExisting: true })
        finished.set(url, await readyDeliveryUrl(stored))
      } catch (cause) {
        if (!reused) {
          await refundGeneratedImage(project.userId, projectId, chargeKey).catch((refundError) => {
            console.error(`Refunding a failed build image failed: ${storeKey}`, refundError)
          })
        }
        throw cause
      }

      if (!reused) {
        made += 1
        await db
          .update(projects)
          .set({
            plan: sql`jsonb_set(coalesce(${projects.plan}, '{}'::jsonb), '{generatedImages}', to_jsonb(${made}::int))`,
          })
          .where(eq(projects.id, projectId))
      }
    } catch (cause) {
      if (cause instanceof ImageApprovalNeeded) throw cause
      console.error(`Generating an image for a build failed: "${prompt}"`, cause)
      finished.set(url, placeholderImageUrl(prompt))
    }
  }
  if ([...written].length > MAX_IMAGES_PER_STEP && !approved && made >= AUTO_IMAGE_LIMIT && !declined) {
    throw new ImageApprovalNeeded(made)
  }
  return mapStrings(value, (text) => replaceWrittenUrls(text, ({ url, prompt }) => finished.get(url) ?? placeholderImageUrl(decodedPrompt(prompt))))
}
