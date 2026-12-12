/**
 * Known third-party API recipes for the planner and screen builder.
 * Prefer these over guessing. Still call fetch_docs when the recipe is incomplete.
 */

export const API_RECIPES_DOC = `# Known external API recipes (use these; don't invent endpoints)

## OpenWeather (live weather)
- Secret name: OPENWEATHER_API_KEY
- Docs: https://openweathermap.org/current
- Auth: \`auth: { type: "query", name: "appid" }\` — NOT bearer
- Current weather by city:
  \`callExternalApi({ secretName: "OPENWEATHER_API_KEY", url: "https://api.openweathermap.org/data/2.5/weather?q=" + encodeURIComponent(city) + "&units=metric", method: "GET", auth: { type: "query", name: "appid" } })\`
- Read \`result.data.main.temp\`, \`result.data.weather[0].description\`, \`result.data.name\`. Check \`result.ok\` and \`result.status\`.
- Free key: https://home.openweathermap.org/users/sign_up then https://home.openweathermap.org/api_keys

## OpenRouter — TEXT chat (LLMs)
- Secret name: OPENROUTER_API_KEY
- Docs: https://openrouter.ai/docs/api-reference/overview
- Auth: \`auth: { type: "bearer" }\`
- Endpoint: POST \`https://openrouter.ai/api/v1/chat/completions\`
- Body: \`{ model: "<chat-model-id>", messages: [{ role: "user", content: prompt }] }\`
- Optional headers: \`{ "HTTP-Referer": "https://dreamera.app", "X-Title": "Dreamera App" }\`
- Free key: https://openrouter.ai/settings/keys

## OpenRouter — IMAGE generation (critical)
Image-only models such as \`qwen/qwen-image-2.1-turbo\`, Seedream, Flux image models, etc. do **NOT** work on chat/completions.
- Docs: https://openrouter.ai/docs/guides/overview/multimodal/image-generation
- **Prefer the helper** (already in \`@/lib/external\`):
  \`import { generateOpenRouterImage } from "@/lib/external"\`
  \`const imageUri = await generateOpenRouterImage({ prompt, model: "qwen/qwen-image-2.1-turbo" })\`
  Then show with \`<Image source={{ uri: imageUri }} />\`.
- Manual equivalent (only if you cannot use the helper):
  \`callExternalApi({ secretName: "OPENROUTER_API_KEY", url: "https://openrouter.ai/api/v1/images", method: "POST", auth: { type: "bearer" }, headers: { "HTTP-Referer": "https://dreamera.app", "X-Title": "Dreamera App" }, body: { model: "qwen/qwen-image-2.1-turbo", prompt, response_format: "url", aspect_ratio: "1:1" } })\`
- Parse \`result.data.data[0].url\` (preferred) or \`result.data.data[0].b64_json\` as a data URI. Never look in \`choices[0]\` for these models.
- Never PUT \`POST /api/v1/chat/completions\` for image-only models — OpenRouter will reject or never produce an image URL.
- Never invent "image too large"; only show \`error.message\` from the thrown Error.

## ElevenLabs Music
- Secret name: ELEVENLABS_API_KEY
- Docs: https://elevenlabs.io/docs/api-reference/music/compose
- Auth: \`auth: { type: "header", name: "xi-api-key" }\` — NOT bearer, NOT x-api-key
- Compose (returns binary audio; Dreamera wraps it as a data URL):
  \`callExternalApi({ secretName: "ELEVENLABS_API_KEY", url: "https://api.elevenlabs.io/v1/music", method: "POST", auth: { type: "header", name: "xi-api-key" }, body: { prompt: "a dreamy lo-fi beat", music_length_ms: 15000, force_instrumental: true } })\`
- On success, play \`result.data.dataUrl\` (e.g. \`data:audio/mpeg;base64,...\`) with expo-audio / Audio. Keep \`music_length_ms\` short (15000–30000) so the response fits the proxy.
- Paid ElevenLabs plans are required for Music. Key: https://elevenlabs.io/app/settings/api-keys
- Do not invent workarounds like "header isn't allowed" — that was a past platform bug; xi-api-key is supported.

## Remove.bg style background removal
- Often needs multipart file upload. Dreamera's proxy today accepts JSON bodies (including a base64 image field if the provider supports JSON). Prefer providers with a JSON base64 API, or tell the person honestly if only multipart is supported and you cannot send FormData through callExternalApi yet.
- Always fetch_docs for the exact provider before wiring.

## General rules
- Secrets are stored in the connected **Supabase** project (Powers → Supabase), not Dreamera Keys.
- Before wiring an unfamiliar API, call \`fetch_docs\` on the provider's docs URL.
- After the person saves a secret, call \`update_app\` so screens use \`callExternalApi\` / \`generateOpenRouterImage\` from \`@/lib/powers\` — storing the secret alone does nothing.
- On failure, show \`error.message\` from the thrown Error (messages are safe to show).
`

export const API_RECIPES_BUILDER = `When calling third-party APIs through "@/lib/powers" (or "@/lib/external"):
- Secrets must already exist in Supabase (Powers → Supabase). callExternalApi hits dreamera-external on that project.
- OpenWeather: query auth appid — GET https://api.openweathermap.org/data/2.5/weather?q=<city>&units=metric with auth { type: "query", name: "appid" }.
- OpenRouter TEXT: bearer — POST https://openrouter.ai/api/v1/chat/completions with messages.
- OpenRouter IMAGE (qwen/qwen-image-*, flux, seedream, etc.): NEVER use chat/completions. Import generateOpenRouterImage from "@/lib/powers" and await generateOpenRouterImage({ prompt, model: "<exact-model-id>" }). Show the returned URI with Image source={{ uri }}.
- ElevenLabs Music: auth { type: "header", name: "xi-api-key" } — POST https://api.elevenlabs.io/v1/music with JSON { prompt, music_length_ms }. Play result.data.dataUrl (audio data URI). Never use bearer for ElevenLabs.
- Prefer https image URLs from the API when available; for base64 use a data URI in Image or <img src>. Audio binary responses also arrive as data.dataUrl.
- Request bodies may include a data-URL or base64 field for image-to-image APIs that accept JSON (keep under ~3 MB).
- Do not invent a "too large to load" or "did not return an image" message unless generateOpenRouterImage / callExternalApi threw; prefer showing error.message.
`
