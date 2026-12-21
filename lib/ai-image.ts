// Server-only image generation: Cloudflare Workers AI draws the picture, Cloudflare R2 stores
// it, and ImageKit delivers the saved object. Never import this from client components.

import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3"

const FLUX_MODEL = "@cf/black-forest-labs/flux-1-schnell"
const DEFAULT_STEPS = 4
const MAX_STEPS = 8
const GENERATE_TIMEOUT_MS = 60_000

export type GenerateAiImageOptions = {
  width?: number
  height?: number
  steps?: number
}

/** A problem with a message that's safe to show the person. */
export class ImageGenerationError extends Error {
  constructor(
    message: string,
    readonly status = 502
  ) {
    super(message)
  }
}

/** Generation runs only when it's switched on and every Cloudflare, R2, and ImageKit delivery value is set. */
export function isImageGenerationEnabled() {
  const {
    IMAGEKIT_ENABLED,
    IMAGEKIT_URL_ENDPOINT,
    CLOUDFLARE_ACCOUNT_ID,
    CLOUDFLARE_API_TOKEN,
    R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY,
    R2_BUCKET_NAME,
  } = process.env
  return (
    IMAGEKIT_ENABLED === "true" &&
    Boolean(
      IMAGEKIT_URL_ENDPOINT &&
        CLOUDFLARE_ACCOUNT_ID &&
        CLOUDFLARE_API_TOKEN &&
        R2_ACCESS_KEY_ID &&
        R2_SECRET_ACCESS_KEY &&
        R2_BUCKET_NAME
    )
  )
}

function assertGenerationEnabled() {
  if (!isImageGenerationEnabled()) throw new ImageGenerationError("Image tools aren't turned on for this app.", 503)
}

/** The prompt has no encoded form in a marker url, so anything that would split the path or its string goes. */
export function cleanImagePrompt(prompt: string) {
  return prompt.replace(/['"`]/g, "").replace(/[/\\,:?#%]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 500)
}

export function imageSlug(prompt: string) {
  return cleanImagePrompt(prompt).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "image"
}

/** A stand-in photo, so a build can finish when generation is rate-limited or fails. */
export function placeholderImageUrl(prompt: string) {
  return `https://picsum.photos/seed/${imageSlug(prompt)}/800/600`
}

function imageKitEndpoint() {
  const endpoint = process.env.IMAGEKIT_URL_ENDPOINT?.replace(/\/+$/, "")
  if (!endpoint) throw new ImageGenerationError("Image tools aren't turned on for this app.", 503)
  return endpoint
}

/** ImageKit URL for an object in the connected R2 bucket. */
export function imageKitUrlForKey(key: string) {
  return `${imageKitEndpoint()}/${key.replace(/^\/+/, "")}`
}

function decodeBase64Image(image: string) {
  const base64 = image.includes(",") ? image.slice(image.indexOf(",") + 1) : image
  const bytes = Buffer.from(base64, "base64")
  if (bytes.length < 32) throw new ImageGenerationError("The AI couldn't make this image. Try describing it differently, or try again in a few minutes.")
  return new Uint8Array(bytes)
}

/**
 * Asks Cloudflare Workers AI for one JPEG. flux-1-schnell always draws a square image and
 * ignores width and height; ImageKit resizes the delivered URL instead. `steps` stays at 4
 * unless a caller asks for another value, and never goes above 8.
 */
export async function generateAiImage(prompt: string, options?: GenerateAiImageOptions) {
  assertGenerationEnabled()
  const text = cleanImagePrompt(prompt)
  if (!text) throw new ImageGenerationError("Describe the image in words.", 400)

  const steps = Math.min(MAX_STEPS, Math.max(1, Math.round(options?.steps ?? DEFAULT_STEPS)))
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID!
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${FLUX_MODEL}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ prompt: text, steps }),
    cache: "no-store",
    signal: AbortSignal.timeout(GENERATE_TIMEOUT_MS),
  }).catch((cause) => {
    console.error("Cloudflare Workers AI request failed", cause)
    throw new ImageGenerationError("The AI couldn't make this image. Try describing it differently, or try again in a few minutes.")
  })

  if (response.status === 429) {
    await response.body?.cancel()
    throw new ImageGenerationError("The image service is busy. Please try again in a minute.", 429)
  }

  const payload = (await response.json().catch(() => null)) as {
    success?: boolean
    result?: { image?: string }
    errors?: { message?: string }[]
  } | null

  const image = payload?.result?.image
  if (!response.ok || payload?.success === false || !image) {
    const details = payload?.errors?.map((error) => error.message).filter(Boolean).join("; ") || "no details"
    console.error(`Cloudflare Workers AI answered ${response.status}: ${details}`)
    throw new ImageGenerationError("The AI couldn't make this image. Try describing it differently, or try again in a few minutes.")
  }

  return decodeBase64Image(image)
}

let r2: S3Client | null = null

function getR2Client() {
  if (r2) return r2
  const { CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env
  if (!CLOUDFLARE_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
    throw new ImageGenerationError("Image tools aren't turned on for this app.", 503)
  }
  r2 = new S3Client({
    region: "auto",
    endpoint: `https://${CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
    forcePathStyle: true,
    // R2 rejects the AWS SDK's default upload checksum headers.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  })
  return r2
}

function getR2Bucket() {
  const bucket = process.env.R2_BUCKET_NAME
  if (!bucket) throw new ImageGenerationError("Image tools aren't turned on for this app.", 503)
  return bucket
}

/** Whether this generated picture is already saved in R2. */
export async function generatedImageStored(key: string) {
  assertGenerationEnabled()
  return r2ObjectExists(key)
}

async function r2ObjectExists(key: string) {
  try {
    await getR2Client().send(new HeadObjectCommand({ Bucket: getR2Bucket(), Key: key }))
    return true
  } catch (cause) {
    const status = (cause as { $metadata?: { httpStatusCode?: number }; name?: string }).$metadata?.httpStatusCode
    const name = (cause as { name?: string }).name
    if (status === 404 || name === "NotFound" || name === "NoSuchKey") return false
    throw cause
  }
}

async function uploadGeneratedImage(key: string, bytes: Uint8Array) {
  await getR2Client().send(
    new PutObjectCommand({
      Bucket: getR2Bucket(),
      Key: key,
      Body: bytes,
      ContentType: "image/jpeg",
    })
  )
}

export type StoreGeneratedImageOptions = GenerateAiImageOptions & {
  /** Reuse this object key when the same picture was already saved. */
  key?: string
  /** When the object is already in R2, return its ImageKit URL without generating again. */
  reuseExisting?: boolean
}

/** Generates a picture, saves it in R2, and returns the ImageKit URL for that object. */
export async function storeGeneratedImage(prompt: string, options?: StoreGeneratedImageOptions) {
  assertGenerationEnabled()
  const slug = imageSlug(prompt)
  const key = options?.key ?? `generated/${Date.now()}-${slug}.jpg`
  if (options?.reuseExisting && (await r2ObjectExists(key))) return imageKitUrlForKey(key)

  const bytes = await generateAiImage(prompt, options)
  await uploadGeneratedImage(key, bytes)
  return imageKitUrlForKey(key)
}

/**
 * Same as `storeGeneratedImage`, but a rate limit or any other failure becomes a placeholder
 * URL so a website or app build can finish.
 */
export async function storeGeneratedImageOrPlaceholder(prompt: string, options?: StoreGeneratedImageOptions) {
  try {
    return await storeGeneratedImage(prompt, options)
  } catch (cause) {
    console.error(`Generating an image failed: "${prompt}"`, cause)
    return placeholderImageUrl(prompt)
  }
}
