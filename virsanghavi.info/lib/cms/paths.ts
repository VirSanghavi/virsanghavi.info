/**
 * What the CMS may write, and nothing else. Every path a commit touches is
 * checked here on the server, so even a stolen admin session can only change
 * content, never code, config or dependencies.
 *
 * Paths are relative to the app folder (`content/blog/x.md`); `repoPath`
 * prefixes the folder the app lives in inside the repository.
 */

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_SLUG = 80;

export const PROSE_PAGE_SLUGS = ["about", "contact", "privacy", "agents"] as const;

export const SETTINGS_PATH = "content/site.json";
export const REDIRECTS_PATH = "content/redirects.json";
export const RESUME_PATH = "public/Vir-Sanghavi-Resume.pdf";
export const UPLOADS_DIR = "public/uploads";

export const IMAGE_EXTENSIONS = ["jpg", "png", "webp", "gif"] as const;
export type ImageExtension = (typeof IMAGE_EXTENSIONS)[number];

export function isSlug(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_SLUG && SLUG.test(value);
}

export const postPath = (slug: string) => `content/blog/${slug}.md`;
export const pagePath = (slug: string) => `content/pages/${slug}.md`;

const UPLOAD = /^public\/uploads\/\d{4}\/[a-z0-9]+(?:-[a-z0-9]+)*-[0-9a-f]{8}\.(jpg|png|webp|gif)$/;

/** True only for paths the CMS is allowed to create, change or delete. */
export function isWritable(path: string): boolean {
  if (path === SETTINGS_PATH || path === REDIRECTS_PATH || path === RESUME_PATH) return true;
  const post = path.match(/^content\/blog\/([^/]+)\.md$/);
  if (post) return isSlug(post[1]);
  const page = path.match(/^content\/pages\/([^/]+)\.md$/);
  if (page) return (PROSE_PAGE_SLUGS as readonly string[]).includes(page[1]);
  return UPLOAD.test(path);
}

/** Folder of the app inside the repository (the site lives in `virsanghavi.info/`). */
export function cmsRoot(env: Record<string, string | undefined> = process.env): string {
  return (env.CMS_ROOT ?? "virsanghavi.info").replace(/^\/+|\/+$/g, "");
}

export function repoPath(path: string, root = cmsRoot()): string {
  return root ? `${root}/${path}` : path;
}

/** Turn any file name into a safe upload slug, e.g. "My Photo (2).PNG" -> "my-photo-2". */
export function fileSlug(name: string): string {
  const base = name.replace(/\.[^.]+$/, "");
  const s = base
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return s || "image";
}

/** Title -> URL slug, e.g. "The Future Is Ours to Build" -> "the-future-is-ours-to-build". */
export function slugify(title: string): string {
  return (
    title
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, MAX_SLUG)
      .replace(/-+$/g, "") || "untitled"
  );
}

/** Which image type the bytes really are (by magic number), never by the name. */
export function sniffImage(bytes: Uint8Array): ImageExtension | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return "gif";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return "webp";
  return null;
}

export function isPdf(bytes: Uint8Array): boolean {
  return bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}
