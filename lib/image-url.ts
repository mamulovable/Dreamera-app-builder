/** ImageKit delivery URL with resize, quality, and automatic format. Safe to import from client components. */
export function getOptimizedImageUrl(imagekitUrl: string, width?: number, quality = 80) {
  if (!imagekitUrl) return imagekitUrl
  let url: URL
  try {
    url = new URL(imagekitUrl)
  } catch {
    return imagekitUrl
  }
  // Placeholders and pasted photos aren't ImageKit URLs, so leave them alone.
  const imageKitHost = url.hostname === "imagekit.io" || url.hostname.endsWith(".imagekit.io")
  const generatedPath = url.pathname.startsWith("/generated/")
  if ((!imageKitHost && !generatedPath) || url.searchParams.has("tr")) return imagekitUrl
  const transforms = [width ? `w-${width}` : null, `q-${quality}`, "f-auto"].filter(Boolean).join(",")
  const joiner = imagekitUrl.includes("?") ? "&" : "?"
  return `${imagekitUrl}${joiner}tr=${transforms}`
}
