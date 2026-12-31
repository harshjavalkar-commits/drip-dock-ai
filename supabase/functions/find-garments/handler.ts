import { PROMPT, SCHEMA, readPieces } from "./pieces.ts";

export type Deps = {
  key: string | undefined;
  model: string;
  extraOrigins: string[];
  /** Resolves to true only for a signed-in user. */
  isSignedIn: (authorization: string) => Promise<boolean>;
  /** Counts this photo against the daily limits. Resolves to a message when a limit is reached. */
  reserve: (authorization: string) => Promise<string | null>;
  fetch: typeof fetch;
};

const MAX_BODY = 4 * 1024 * 1024;
const LOVABLE = /^https:\/\/[a-z0-9-]+\.(lovable\.app|lovableproject\.com)$/;
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;

class Refusal extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function readBody(req: Request) {
  const tooBig = () => new Refusal("This photo is too large to read.", 413);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) throw tooBig();
  const text = await req.text();
  if (text.length > MAX_BODY) throw tooBig();
  try {
    return JSON.parse(text) as { action?: unknown; image?: unknown };
  } catch {
    throw new Refusal("Bad request", 400);
  }
}

async function askGemini(image: string, deps: Deps) {
  const response = await deps.fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(deps.model)}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": deps.key! },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ inlineData: { mimeType: "image/jpeg", data: image } }, { text: PROMPT }],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: SCHEMA,
          maxOutputTokens: 16384,
          // Google's docs recommend minimal thinking for outlines.
          thinkingConfig: { thinkingLevel: "minimal" },
        },
      }),
      signal: AbortSignal.timeout(90000),
    },
  );
  if (!response.ok) {
    // Status only: the body can echo request details.
    console.error("Gemini refused a photo", response.status);
    throw response.status === 429
      ? new Refusal("Google's AI is busy. Try again shortly.", 429)
      : new Refusal("Google's AI could not read this photo. Try again.", 502);
  }
  const result = await response.json();
  const text = (result.candidates?.[0]?.content?.parts ?? [])
    .map((part: { text?: string; thought?: boolean }) => (part.thought ? "" : (part.text ?? "")))
    .join("");
  if (!text) throw new Refusal("Google's AI declined this photo. Try another.", 422);
  return readPieces(text);
}

/** The photo is passed to Gemini and never stored or logged here. */
export async function handle(req: Request, deps: Deps): Promise<Response> {
  const origin = req.headers.get("origin") ?? "";
  const reply = (value: unknown, status = 200) =>
    new Response(JSON.stringify(value), {
      status,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers":
          "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        Vary: "Origin",
      },
    });
  if (origin && !LOVABLE.test(origin) && !LOCAL.test(origin) && !deps.extraOrigins.includes(origin))
    return new Response(JSON.stringify({ error: "Origin not allowed" }), { status: 403 });
  if (req.method === "OPTIONS") return reply({});
  if (req.method !== "POST") return reply({ error: "Use POST" }, 405);
  try {
    const authorization = req.headers.get("authorization") ?? "";
    if (!authorization.startsWith("Bearer ") || !(await deps.isSignedIn(authorization)))
      throw new Refusal("Sign in again to find clothes in photos.", 401);
    const body = await readBody(req);
    if (body.action === "config") return reply({ configured: Boolean(deps.key) });
    if (body.action !== "find") throw new Refusal("Unknown action", 400);
    if (!deps.key) throw new Refusal("The clothes finder is not switched on yet.", 503);
    // Base64 of a JPEG always starts with /9j/.
    if (typeof body.image !== "string" || !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(body.image))
      throw new Refusal("Send one JPEG photo.", 400);
    const limit = await deps.reserve(authorization);
    if (limit) throw new Refusal(limit, 429);
    return reply({ pieces: await askGemini(body.image, deps) });
  } catch (error) {
    if (error instanceof Refusal) return reply({ error: error.message }, error.status);
    if (error instanceof Error && error.name === "TimeoutError")
      return reply({ error: "This photo took too long. Try it again." }, 504);
    console.error("find-garments failed", error instanceof Error ? error.message : "unknown");
    return reply({ error: "This photo could not be read. Try it again." }, 502);
  }
}
