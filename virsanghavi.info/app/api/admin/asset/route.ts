import { isAdmin } from "@/lib/admin/auth";
import { readUpload } from "@/lib/cms/content";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };

/**
 * An uploaded image straight from the repositories, for the admin's own
 * previews: images in private drafts (never on the site) and images saved a
 * moment ago that the next deploy has not published yet.
 */
export async function GET(request: Request) {
  if (!(await isAdmin())) return new Response("Sign in again.", { status: 401 });
  const path = new URL(request.url).searchParams.get("path") ?? "";
  try {
    const found = await readUpload(path);
    if (!found) return new Response("Not found.", { status: 404 });
    return new Response(new Uint8Array(found.bytes), {
      headers: {
        "Content-Type": TYPES[found.ext] ?? "application/octet-stream",
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  } catch {
    return new Response("Could not load the image.", { status: 502 });
  }
}
