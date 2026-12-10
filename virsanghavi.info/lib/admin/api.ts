import "server-only";
import { CmsError } from "../cms/github";
import { isAdmin } from "./auth";

/**
 * Wraps every /api/admin route: admin cookie required, and for anything that
 * writes, the request must come from this site's own pages (Origin and
 * Sec-Fetch-Site), so another site cannot make a signed-in browser publish.
 * Errors come back as `{ error }` with a status, never a stack trace.
 */
export function adminRoute<C>(handler: (request: Request, ctx: C) => Promise<unknown>) {
  return async (request: Request, ctx: C): Promise<Response> => {
    const headers = { "Cache-Control": "private, no-store" };
    if (!(await isAdmin())) return Response.json({ error: "Sign in again: your admin session has ended." }, { status: 401, headers });
    if (request.method !== "GET" && request.method !== "HEAD" && !sameOrigin(request)) {
      return Response.json({ error: "Refused: this request did not come from the admin page." }, { status: 403, headers });
    }
    try {
      const body = await handler(request, ctx);
      return Response.json(body ?? { ok: true }, { headers });
    } catch (err) {
      if (err instanceof CmsError) return Response.json({ error: err.message }, { status: err.status, headers });
      console.error("[admin api]", err);
      return Response.json({ error: `Something went wrong: ${err instanceof Error ? err.message : String(err)}` }, { status: 500, headers });
    }
  };
}

export function sameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body as Record<string, unknown>;
  } catch {
    throw new CmsError(400, "The request was not valid JSON.");
  }
}
