/** Edge Function source Dreamera deploys into the user's Supabase project for third-party APIs. */

export const DREAMERA_EXTERNAL_FUNCTION_SLUG = "dreamera-external"

/**
 * Runs in Supabase Edge Functions. Reads secrets from Deno.env (Supabase secrets),
 * injects auth, and proxies HTTPS calls. The generated app never sees the key.
 */
export const DREAMERA_EXTERNAL_FUNCTION_SOURCE = `import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const BLOCKED_HEADER = /^(authorization|proxy-authorization|cookie|x-api-key|api-key|xi-api-key|host)$/i;
const ALLOWED_AUTH_HEADERS = new Set(["authorization", "x-api-key", "api-key", "xi-api-key"]);
const MAX_URL_LENGTH = 2048;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 180_000;

type Auth =
  | { type: "bearer" }
  | { type: "header"; name: string }
  | { type: "query"; name: string };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization, content-type, apikey, x-client-info",
      "access-control-allow-methods": "POST, OPTIONS",
    },
  });
}

function isPrivateIp(ip: string) {
  if (ip === "::1" || ip === "0.0.0.0") return true;
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return false;
  if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
  if (parts[0] === 169 && parts[1] === 254) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  return false;
}

async function assertPublicHttpsUrl(raw: string) {
  if (typeof raw !== "string" || !raw.trim() || raw.length > MAX_URL_LENGTH) {
    throw new Error("Give a valid https URL.");
  }
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error("Give a valid https URL.");
  }
  if (parsed.protocol !== "https:") throw new Error("Only https URLs are allowed.");
  if (parsed.username || parsed.password) throw new Error("URLs with credentials are not allowed.");
  const host = parsed.hostname.replace(/^\\[|\\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
    throw new Error("That host isn't allowed.");
  }
  if (/^\\d+\\.\\d+\\.\\d+\\.\\d+$/.test(host) && isPrivateIp(host)) {
    throw new Error("That host isn't allowed.");
  }
  return parsed;
}

function cleanHeaders(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {} as Record<string, string>;
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (typeof key !== "string" || typeof value !== "string") continue;
    if (!key.trim() || key.length > 64 || value.length > 1024) continue;
    if (BLOCKED_HEADER.test(key)) continue;
    headers[key] = value;
  }
  return headers;
}

function parseAuth(input: unknown): Auth {
  if (!input || typeof input !== "object") return { type: "bearer" };
  const auth = input as { type?: unknown; name?: unknown };
  if (auth.type === "query") {
    const name = typeof auth.name === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(auth.name) ? auth.name : "api_key";
    return { type: "query", name };
  }
  if (auth.type === "header") {
    const name = typeof auth.name === "string" ? auth.name.trim().toLowerCase() : "x-api-key";
    if (!ALLOWED_AUTH_HEADERS.has(name)) throw new Error("That auth header isn't allowed.");
    return { type: "header", name };
  }
  return { type: "bearer" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "authorization, content-type, apikey, x-client-info",
        "access-control-allow-methods": "POST, OPTIONS",
      },
    });
  }
  if (req.method !== "POST") return json({ message: "POST only." }, 405);

  try {
    const body = await req.json() as {
      secretName?: unknown;
      url?: unknown;
      method?: unknown;
      headers?: unknown;
      body?: unknown;
      auth?: unknown;
    };
    const secretName = typeof body.secretName === "string" ? body.secretName.trim().toUpperCase() : "";
    if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(secretName)) {
      return json({ message: "Send a secret name like OPENWEATHER_API_KEY." }, 400);
    }
    if (secretName.startsWith("SUPABASE_")) {
      return json({ message: "That secret name is reserved." }, 400);
    }
    const secretValue = Deno.env.get(secretName);
    if (!secretValue) {
      return json({ message: \`No Supabase secret named \${secretName}. Add it under Powers → Supabase.\` }, 404);
    }

    const target = await assertPublicHttpsUrl(typeof body.url === "string" ? body.url : "");
    const method = typeof body.method === "string" ? body.method.toUpperCase() : "GET";
    if (!ALLOWED_METHODS.has(method)) return json({ message: "That HTTP method isn't allowed." }, 400);

    const auth = parseAuth(body.auth);
    const headers = cleanHeaders(body.headers);
    headers.accept = headers.accept ?? "application/json, image/*, audio/*, */*";
    if (auth.type === "bearer") headers.authorization = \`Bearer \${secretValue}\`;
    else if (auth.type === "header") headers[auth.name] = secretValue;
    else target.searchParams.set(auth.name, secretValue);

    let payload: string | undefined;
    if (method !== "GET" && method !== "DELETE" && body.body !== undefined) {
      payload = typeof body.body === "string" ? body.body : JSON.stringify(body.body);
      if (new TextEncoder().encode(payload).byteLength > MAX_BODY_BYTES) {
        return json({ message: "That request body is too large." }, 413);
      }
      if (!headers["content-type"] && typeof body.body !== "string") headers["content-type"] = "application/json";
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(target.toString(), {
        method,
        headers,
        body: payload,
        redirect: "error",
        signal: controller.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return json({ message: "The external API took too long to answer." }, 504);
      }
      return json({ message: "Couldn't reach that API." }, 502);
    } finally {
      clearTimeout(timer);
    }

    const raw = new Uint8Array(await response.arrayBuffer());
    if (raw.byteLength > MAX_RESPONSE_BYTES) {
      return json({ message: "The external API response was too large." }, 502);
    }

    const contentType = response.headers.get("content-type") ?? "";
    let data: unknown = null;
    if (/^image\\//i.test(contentType) || /^audio\\//i.test(contentType)) {
      let binary = "";
      for (let i = 0; i < raw.length; i++) binary += String.fromCharCode(raw[i]);
      const mime = contentType.split(";")[0].trim().toLowerCase();
      data = { contentType: mime, dataUrl: \`data:\${mime};base64,\${btoa(binary)}\` };
    } else {
      const text = new TextDecoder().decode(raw);
      if (contentType.includes("application/json") || /^[\\[{]/.test(text.trim())) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      } else {
        data = text;
      }
    }

    return json({
      ok: response.ok,
      status: response.status,
      contentType: contentType || undefined,
      data,
    });
  } catch (error) {
    return json({ message: error instanceof Error ? error.message : "External call failed." }, 400);
  }
});
`
