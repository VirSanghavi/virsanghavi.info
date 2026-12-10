import "server-only";
import { createHash } from "node:crypto";
import matter from "gray-matter";
import { renderMarkdown } from "../markdown";
import { parseProsePage, type ProseSlug } from "../pages";
import { POST_STATUSES, toIsoDate, toPostImage, toPostStatus, toPostVideo, toTiltDebateId, type PostStatus } from "../posts";
import { site, type SiteSettings } from "../site";
import { CmsError, ConflictError, commitChanges, draftsStore, readBlob, siteStore, snapshot, type Change, type GitHubConfig, type Snapshot, type Store } from "./github";
import {
  PROSE_PAGE_SLUGS,
  REDIRECTS_PATH,
  RESUME_PATH,
  SETTINGS_PATH,
  fileSlug,
  isPdf,
  isSlug,
  pagePath,
  postPath,
  sniffImage,
} from "./paths";

/**
 * Everything /admin can do to the site, as plain functions over the GitHub
 * store. Each save is validated with the same parsers the build uses, so a
 * save that would break the build is refused here instead of on Vercel.
 */

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

function bad(message: string): never {
  throw new CmsError(400, message);
}

function text(v: unknown, field: string, { min = 1, max = 500, multiline = false }: { min?: number; max?: number; multiline?: boolean } = {}): string {
  if (typeof v !== "string") bad(`${field} is missing.`);
  const t = v.trim();
  if (t.length < min) bad(`${field} is empty.`);
  if (t.length > max) bad(`${field} is longer than ${max} characters.`);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(t)) bad(`${field} has control characters.`);
  if (!multiline && /[\r\n]/.test(t)) bad(`${field} must be a single line.`);
  return t;
}

function optionalText(v: unknown, field: string, max = 500): string | undefined {
  if (v === undefined || v === null || (typeof v === "string" && !v.trim())) return undefined;
  return text(v, field, { max });
}

function isoDate(v: unknown, field: string): string {
  if (typeof v !== "string" || !DATE.test(v)) bad(`${field} must be a date like 2026-12-10.`);
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) bad(`${field} is not a real date.`);
  return v;
}

function httpsUrl(v: unknown, field: string): string {
  const t = text(v, field, { max: 300 });
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    bad(`${field} must be a full link starting with https://.`);
  }
  if (u.protocol !== "https:") bad(`${field} must start with https://.`);
  return t;
}

/** A YAML double-quoted scalar. JSON string syntax is valid YAML for it. */
const q = (s: string) => JSON.stringify(s);

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------

/** `year` is the browser's UTC year when it named the file; trusted only within a year of the server's. */
export type UploadInput = { name: string; dataBase64: string; year?: number };

export type PreparedUpload = { path: string; publicPath: string; bytes: Buffer };

function decode(dataBase64: unknown, field: string): Buffer {
  if (typeof dataBase64 !== "string" || !dataBase64) bad(`${field} is empty.`);
  const bytes = Buffer.from(dataBase64.replace(/^data:[^,]*,/, ""), "base64");
  if (!bytes.length) bad(`${field} is empty.`);
  if (bytes.length > MAX_UPLOAD_BYTES) bad(`${field} is over 4 MB. Images are resized before upload; try a smaller file.`);
  return bytes;
}

/**
 * The content-addressed path an image is stored at. The browser computes the
 * same path before upload (so the editor can insert it right away); the
 * server recomputes it from the bytes and never trusts the claim.
 */
export function uploadPathFor(name: string, bytes: Uint8Array, ext: string, now = new Date()): string {
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
  return `public/uploads/${now.getUTCFullYear()}/${fileSlug(name)}-${hash}.${ext}`;
}

export function prepareImage(upload: UploadInput, now = new Date()): PreparedUpload {
  const bytes = decode(upload.dataBase64, `The image "${upload.name}"`);
  const ext = sniffImage(bytes);
  if (!ext) bad(`"${upload.name}" is not a JPEG, PNG, WebP or GIF image.`);
  const serverYear = now.getUTCFullYear();
  const year = Number.isInteger(upload.year) && Math.abs(Number(upload.year) - serverYear) <= 1 ? Number(upload.year) : serverYear;
  const path = uploadPathFor(String(upload.name ?? "image"), bytes, ext, new Date(Date.UTC(year, 0, 1)));
  return { path, publicPath: path.slice("public".length), bytes };
}

function prepareImages(uploads: unknown, now: Date): PreparedUpload[] {
  if (uploads === undefined || uploads === null) return [];
  if (!Array.isArray(uploads)) bad("uploads must be a list.");
  if (uploads.length > 20) bad("At most 20 images per save.");
  const out = new Map<string, PreparedUpload>();
  for (const u of uploads) {
    const p = prepareImage(u as UploadInput, now);
    out.set(p.path, p);
  }
  return [...out.values()];
}

const uploadChanges = (uploads: PreparedUpload[]): Change[] => uploads.map((u) => ({ path: u.path, content: u.bytes }));

/** True when a site path (`/uploads/x.jpg`, `/vir3.png`) is a file in the repo or in this save. */
function assetExists(snap: Snapshot, uploads: PreparedUpload[], sitePath: string): boolean {
  if (!sitePath.startsWith("/") || sitePath.includes("..")) return false;
  const repo = `public${sitePath}`;
  return snap.files.has(repo) || uploads.some((u) => u.path === repo);
}

// ---------------------------------------------------------------------------
// Posts
// ---------------------------------------------------------------------------

export type PostSummary = {
  slug: string;
  title: string;
  date: string;
  description: string;
  status: PostStatus;
  readingTime: number;
  sha: string;
  /** Where the file lives: the public site repository, or the private drafts store. */
  location: "site" | "drafts";
  /** Set when the file could not be parsed; the admin shows it instead of hiding the post. */
  error?: string;
};

export type PostDoc = {
  slug: string;
  sha: string;
  title: string;
  date: string;
  description: string;
  readingTime: number;
  status: PostStatus;
  image: string;
  imageAlt: string;
  tiltDebateId: string;
  body: string;
  /** Frontmatter keys the editor does not manage (e.g. video, poster), kept as they are. */
  extra: Record<string, unknown>;
};

const MANAGED = new Set(["title", "pubDatetime", "description", "readingTime", "status", "image", "imageAlt", "tiltDebateId"]);

function parsePostFile(slug: string, sha: string, raw: string): PostDoc {
  const { data, content } = matter(raw);
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) if (!MANAGED.has(k)) extra[k] = v;
  return {
    slug,
    sha,
    title: String(data.title ?? slug),
    date: toIsoDate(data.pubDatetime),
    description: String(data.description ?? ""),
    readingTime: Number(data.readingTime ?? 0) || estimateReadingTime(content),
    status: toPostStatus(data),
    image: typeof data.image === "string" ? data.image : "",
    imageAlt: typeof data.imageAlt === "string" ? data.imageAlt : "",
    tiltDebateId: data.tiltDebateId ? String(data.tiltDebateId) : "",
    body: content.replace(/^\n+/, "").replace(/\s+$/, ""),
    extra,
  };
}

/** Minutes at ~230 words a minute, at least one. */
export function estimateReadingTime(markdown: string): number {
  const words = markdown.replace(/```[\s\S]*?```/g, " ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 230));
}

function yamlValue(v: unknown): string {
  if (typeof v === "string") return q(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return JSON.stringify(v);
}

/** The post file, in the same shape as the hand-written ones (see HOW_TO_POST.md). */
export function serializePost(doc: Omit<PostDoc, "sha" | "slug">): string {
  const lines = [
    `title: ${q(doc.title)}`,
    `pubDatetime: ${doc.date}`,
    `description: ${q(doc.description)}`,
    `readingTime: ${doc.readingTime}`,
  ];
  if (doc.status !== "published") lines.push(`status: ${doc.status}`);
  if (doc.image) {
    lines.push(`image: ${q(doc.image)}`);
    lines.push(`imageAlt: ${q(doc.imageAlt)}`);
  }
  for (const [k, v] of Object.entries(doc.extra)) lines.push(`${k}: ${yamlValue(v)}`);
  if (doc.tiltDebateId) lines.push(`tiltDebateId: ${doc.tiltDebateId}`);
  return `---\n${lines.join("\n")}\n---\n\n${doc.body.replace(/\s+$/, "")}\n`;
}

type Loaded = { store: Store; snap: Snapshot };

async function load(store: Store): Promise<Loaded> {
  return { store, snap: await snapshot(store.cfg, store.root) };
}

async function readText(l: Loaded, path: string): Promise<string | null> {
  const e = l.snap.files.get(path);
  return e ? (await readBlob(l.store.cfg, e.sha)).toString("utf8") : null;
}

/** The site repository (public) and the drafts repository (private), read together. */
async function stores(): Promise<{ site: Loaded; drafts: Loaded }> {
  const [site, drafts] = await Promise.all([load(siteStore()), load(draftsStore())]);
  return { site, drafts };
}

async function withRepo<T>(fn: (cfg: GitHubConfig, root: string, snap: Snapshot) => Promise<T>): Promise<T> {
  const l = await load(siteStore());
  return fn(l.store.cfg, l.store.root, l.snap);
}

export type PostLocation = "site" | "drafts";

function summarize(slug: string, location: PostLocation, entrySha: string, raw: string | null, err?: unknown): PostSummary {
  if (raw !== null) {
    try {
      const d = parsePostFile(slug, entrySha, raw);
      return { slug, title: d.title, date: d.date, description: d.description, status: location === "drafts" ? "draft" : d.status, readingTime: d.readingTime, sha: d.sha, location };
    } catch (e) {
      err = e;
    }
  }
  return { slug, title: slug, date: "1970-01-01", description: "", status: "draft", readingTime: 0, sha: entrySha, location, error: err instanceof Error ? err.message : String(err ?? "unreadable") };
}

async function postsIn(l: Loaded): Promise<PostSummary[]> {
  const files = [...l.snap.files.entries()].filter(([p]) => /^content\/blog\/[^/]+\.md$/.test(p));
  return Promise.all(
    files.map(async ([path, entry]) => {
      const slug = path.slice("content/blog/".length, -3);
      try {
        return summarize(slug, l.store.name, entry.sha, (await readBlob(l.store.cfg, entry.sha)).toString("utf8"));
      } catch (err) {
        return summarize(slug, l.store.name, entry.sha, null, err);
      }
    }),
  );
}

/** Every post: published and archived ones from the site, drafts from the private store. */
export async function listPosts(): Promise<PostSummary[]> {
  const { site, drafts } = await stores();
  const [pub, priv] = await Promise.all([postsIn(site), postsIn(drafts)]);
  const onSite = new Set(pub.map((p) => p.slug));
  // A slug in both means a move was interrupted halfway; the site copy is the real one.
  const all = [...pub, ...priv.filter((p) => !onSite.has(p.slug))];
  return all.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.slug.localeCompare(b.slug)));
}

export async function getPostDoc(slug: string): Promise<(PostDoc & { location: PostLocation }) | null> {
  if (!isSlug(slug)) return null;
  const { site, drafts } = await stores();
  for (const l of [site, drafts]) {
    const entry = l.snap.files.get(postPath(slug));
    if (!entry) continue;
    const doc = parsePostFile(slug, entry.sha, (await readBlob(l.store.cfg, entry.sha)).toString("utf8"));
    return { ...doc, status: l.store.name === "drafts" ? "draft" : doc.status, location: l.store.name };
  }
  return null;
}

export type SavePostInput = {
  /** Slug of the post as it was opened; null when creating a new one. */
  originalSlug: string | null;
  /** Blob sha of the file as it was opened; null when creating. */
  sha: string | null;
  slug: string;
  title: string;
  date: string;
  description: string;
  readingTime: number;
  status: PostStatus;
  image?: string;
  imageAlt?: string;
  tiltDebateId?: string;
  body: string;
  uploads?: UploadInput[];
};

/**
 * `commitSha` is the site commit to watch deploy, or null when only the
 * private drafts store changed (nothing on the site moves).
 */
export type SaveResult = { commitSha: string | null; slug: string; sha: string | null; location: PostLocation; warning?: string };

type Redirect = { from: string; to: string };

async function readRedirects(site: Loaded): Promise<{ list: Redirect[]; sha: string | null }> {
  const raw = await readText(site, REDIRECTS_PATH);
  if (raw === null) return { list: [], sha: null };
  const list = JSON.parse(raw) as Redirect[];
  return { list: Array.isArray(list) ? list : [], sha: site.snap.files.get(REDIRECTS_PATH)!.sha };
}

/** Point every redirect that ended at `from` at `to`, add from -> to, and drop any that now shadow a real post. */
export function withRename(list: Redirect[], from: string, to: string): Redirect[] {
  const next = list.map((r) => (r.to === from ? { ...r, to } : r)).filter((r) => r.from !== to && r.from !== r.to);
  if (!next.some((r) => r.from === from)) next.push({ from, to });
  return next;
}

/** Site paths (/uploads/...) that a post shows: inline images and the hero. */
function imagesUsed(doc: { body: string; image: string }): string[] {
  const out = new Set<string>();
  for (const m of doc.body.matchAll(/!\[[^\]]*\]\((\/uploads\/[^)\s]+)\)/g)) out.add(m[1]);
  if (doc.image.startsWith("/uploads/")) out.add(doc.image);
  return [...out];
}

export async function savePost(input: SavePostInput, now = new Date()): Promise<SaveResult> {
  const slug = typeof input.slug === "string" ? input.slug.trim() : "";
  if (!isSlug(slug)) bad("The URL can use lowercase letters, numbers and single dashes only, like my-new-post.");
  const original = input.originalSlug === null || input.originalSlug === undefined ? null : String(input.originalSlug);
  if (original !== null && !isSlug(original)) bad("The original URL is invalid.");
  if (!(POST_STATUSES as readonly string[]).includes(input.status)) bad("Status must be published, draft or archived.");
  const readingTime = Number(input.readingTime);
  if (!Number.isInteger(readingTime) || readingTime < 1 || readingTime > 240) bad("Reading time must be a whole number of minutes.");
  if (typeof input.body !== "string") bad("The post body is missing.");
  if (input.body.length > 300_000) bad("The post body is over 300,000 characters.");

  const doc: Omit<PostDoc, "sha" | "slug"> = {
    title: text(input.title, "Title", { max: 200 }),
    date: isoDate(input.date, "Date"),
    description: text(input.description, "Description", { max: 400 }),
    readingTime,
    status: input.status,
    image: optionalText(input.image, "Hero image", 300) ?? "",
    imageAlt: optionalText(input.imageAlt, "Hero image description", 300) ?? "",
    tiltDebateId: optionalText(input.tiltDebateId, "Tilt debate id", 64) ?? "",
    body: input.body,
    extra: {},
  };
  if (doc.tiltDebateId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(doc.tiltDebateId)) {
    bad("The Tilt debate id must be the debate's UUID, like bd8a6b15-db40-44de-ba34-028968b1fa03.");
  }
  if (doc.image && !doc.imageAlt) bad("Describe the hero image for people who cannot see it.");
  const uploads = prepareImages(input.uploads, now);

  let { site, drafts } = await stores();
  // A read right after a push can trail it; re-read before treating a mismatch as someone else's edit.
  for (let i = 0; i < 2 && original !== null; i++) {
    const where = site.snap.files.get(postPath(original)) ?? drafts.snap.files.get(postPath(original));
    if (where?.sha === input.sha) break;
    await new Promise((r) => setTimeout(r, Number(process.env.CMS_SETTLE_MS ?? 1200) * (i + 1)));
    ({ site, drafts } = await stores());
  }

  // Where the post is now, and where it goes: drafts are private, everything else is on the site.
  let from: Loaded | null = null;
  let previous: PostDoc | null = null;
  if (original !== null) {
    from = site.snap.files.has(postPath(original)) ? site : drafts.snap.files.has(postPath(original)) ? drafts : null;
    if (!from) bad("That post no longer exists. It may have been deleted in another tab.");
    const entry = from.snap.files.get(postPath(original))!;
    if (entry.sha !== input.sha) throw new ConflictError(postPath(original));
    previous = parsePostFile(original, entry.sha, (await readBlob(from.store.cfg, entry.sha)).toString("utf8"));
    doc.extra = previous.extra;
  }
  const to = doc.status === "draft" ? drafts : site;

  // Validate with the build's own parsers so this save cannot break the build.
  const fm = matter(serializePost(doc)).data;
  try {
    toPostStatus(fm);
    toPostImage(fm);
    toPostVideo(fm);
    toTiltDebateId(fm);
    renderMarkdown(doc.body);
  } catch (err) {
    bad(err instanceof Error ? err.message : String(err));
  }
  const inUpload = (p: string) => uploads.some((u) => u.publicPath === p);
  for (const p of imagesUsed(doc)) {
    if (!site.snap.files.has(`public${p}`) && !drafts.snap.files.has(`public${p}`) && !inUpload(p)) bad(`The image ${p} is not uploaded. Add it again.`);
  }
  if (doc.image && !doc.image.startsWith("/uploads/") && !site.snap.files.has(`public${doc.image}`)) bad(`The hero image ${doc.image} is not on the site.`);

  const moving = from !== null && from !== to;
  const renamed = original !== null && original !== slug;
  if ((original === null || renamed || moving) && (site.snap.files.has(postPath(slug)) || drafts.snap.files.has(postPath(slug))) && !(moving && !renamed && slug === original)) {
    bad(`A post already uses /posts/${slug}. Pick another URL.`);
  }
  if (moving && !renamed && to.snap.files.has(postPath(slug))) bad(`A leftover copy of /posts/${slug} is in the way. Delete it first.`);

  // 1) Write the post where it now belongs, with its new images, and (when it
  //    goes public) the images it uses that so far only exist with the drafts.
  const changes: Change[] = uploadChanges(uploads.filter((u) => !to.snap.files.has(u.path)));
  if (to === site) {
    for (const p of imagesUsed(doc)) {
      const repoPath = `public${p}`;
      if (site.snap.files.has(repoPath) || inUpload(p)) continue;
      changes.push({ path: repoPath, content: await readBlob(drafts.store.cfg, drafts.snap.files.get(repoPath)!.sha) });
    }
  }
  changes.push({ path: postPath(slug), content: serializePost(doc), expectedSha: from === to && !renamed ? input.sha : null });
  if (from === to && renamed) changes.push({ path: postPath(original!), content: null, expectedSha: input.sha });
  if (from === site && to === site && renamed && previous && previous.status !== "draft") {
    const r = await readRedirects(site);
    changes.push({ path: REDIRECTS_PATH, content: `${JSON.stringify(withRename(r.list, original!, slug), null, 2)}\n`, expectedSha: r.sha });
  }
  const label =
    to === drafts ? (from === site ? "Unpublish" : original === null ? "Draft" : "Update draft") : from === drafts || original === null ? (doc.status === "archived" ? "Archive" : "Publish") : renamed ? `Rename ${original} to ${slug}, update` : doc.status === "archived" && previous?.status !== "archived" ? "Archive" : "Update";
  const first = await commitChanges(to.store.cfg, to.store.root, `CMS: ${label} post “${doc.title}”`, changes);

  // 2) Then remove it from where it was. If this fails the post is in both
  //    places; the site copy wins everywhere and the next save tidies up.
  let siteCommit = to === site ? first.commitSha : null;
  let warning: string | undefined;
  if (moving) {
    try {
      const second = await commitChanges(from!.store.cfg, from!.store.root, `CMS: ${to === site ? "Published" : "Unpublished"} “${doc.title}”, removing the old copy`, [
        { path: postPath(original!), content: null, expectedSha: input.sha },
      ]);
      if (from === site) siteCommit = second.commitSha;
    } catch (err) {
      warning = `Saved, but the old copy could not be removed: ${err instanceof Error ? err.message : err}`;
    }
  }
  return { commitSha: siteCommit, slug, sha: first.files[postPath(slug)] ?? null, location: to.store.name, ...(warning ? { warning } : {}) };
}

export async function setPostStatus(slug: string, sha: string, status: PostStatus): Promise<SaveResult> {
  if (!(POST_STATUSES as readonly string[]).includes(status)) bad("Status must be published, draft or archived.");
  let doc = await getPostDoc(slug);
  for (let i = 0; i < 2 && doc && doc.sha !== sha; i++) {
    await new Promise((r) => setTimeout(r, Number(process.env.CMS_SETTLE_MS ?? 1200) * (i + 1)));
    doc = await getPostDoc(slug);
  }
  if (!doc) bad("That post no longer exists.");
  if (doc.sha !== sha) throw new ConflictError(postPath(slug));
  const { extra: _extra, location: _location, ...rest } = doc;
  void _extra;
  void _location;
  return savePost({ ...rest, originalSlug: slug, sha, status });
}

export async function deletePost(slug: string, sha: string): Promise<SaveResult> {
  if (!isSlug(slug)) bad("Unknown post.");
  const { site, drafts } = await stores();
  const where = site.snap.files.has(postPath(slug)) ? site : drafts.snap.files.has(postPath(slug)) ? drafts : null;
  if (!where) bad("That post no longer exists.");
  const raw = (await readText(where, postPath(slug)))!;
  const title = (() => {
    try {
      return parsePostFile(slug, sha, raw).title;
    } catch {
      return slug;
    }
  })();
  const result = await commitChanges(where.store.cfg, where.store.root, `CMS: Delete post “${title}”`, [{ path: postPath(slug), content: null, expectedSha: sha }]);
  return { commitSha: where === site ? result.commitSha : null, slug, sha: null, location: where.store.name };
}

/** An uploaded image's bytes from the site or the drafts store, for previews before (or without) a deploy. */
export async function readUpload(sitePath: string): Promise<{ bytes: Buffer; ext: string } | null> {
  if (!/^\/uploads\/\d{4}\/[a-z0-9-]+\.(jpg|png|webp|gif)$/.test(sitePath)) return null;
  const { site, drafts } = await stores();
  for (const l of [site, drafts]) {
    const e = l.snap.files.get(`public${sitePath}`);
    if (e) return { bytes: await readBlob(l.store.cfg, e.sha), ext: sitePath.split(".").pop()! };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export const SETTINGS_FIELDS: Array<{ key: keyof SiteSettings; label: string; max: number; kind?: "email" | "url" | "path" | "handle" | "multiline" }> = [
  { key: "name", label: "Name", max: 80 },
  { key: "handle", label: "Handle", max: 40, kind: "handle" },
  { key: "jobTitle", label: "Role", max: 120 },
  { key: "tagline", label: "Tagline", max: 160 },
  { key: "description", label: "Site description", max: 400 },
  { key: "email", label: "Email", max: 120, kind: "email" },
  { key: "phone", label: "Phone", max: 40 },
  { key: "locality", label: "City", max: 80 },
  { key: "region", label: "State or region", max: 80 },
  { key: "country", label: "Country code", max: 2 },
  { key: "avatar", label: "Avatar", max: 200, kind: "path" },
  { key: "photo", label: "About photo", max: 200, kind: "path" },
  { key: "xHandle", label: "X handle", max: 40, kind: "handle" },
  { key: "linkedin", label: "LinkedIn id", max: 100, kind: "handle" },
  { key: "instagram", label: "Instagram username", max: 40, kind: "handle" },
  { key: "github", label: "GitHub username", max: 40, kind: "handle" },
  { key: "calUrl", label: "Booking link", max: 300, kind: "url" },
];

export async function getSettings(): Promise<{ settings: SiteSettings; sha: string }> {
  return withRepo(async (cfg, _root, snap) => {
    const entry = snap.files.get(SETTINGS_PATH);
    if (!entry) throw new CmsError(500, "content/site.json is missing from the repository.");
    return { settings: JSON.parse((await readBlob(cfg, entry.sha)).toString("utf8")) as SiteSettings, sha: entry.sha };
  });
}

export function validateSettings(input: Record<string, unknown>, assetOk: (p: string) => boolean): SiteSettings {
  const out: Record<string, string> = {};
  for (const f of SETTINGS_FIELDS) {
    const v = input[f.key];
    let t = f.kind === "url" ? httpsUrl(v, f.label) : text(v, f.label, { max: f.max });
    if (f.kind === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) bad(`${f.label} is not an email address.`);
    if (f.kind === "handle") {
      t = t.replace(/^@/, "");
      if (!/^[A-Za-z0-9._-]+$/.test(t)) bad(`${f.label} can only use letters, numbers, dots, dashes and underscores.`);
    }
    if (f.kind === "path" && !assetOk(t)) bad(`${f.label} ${t} is not an image on the site.`);
    if (f.key === "country" && !/^[A-Z]{2}$/.test(t)) bad("Country code must be two capital letters, like US.");
    out[f.key] = t;
  }
  out.resumePath = "/Vir-Sanghavi-Resume.pdf";
  return out as unknown as SiteSettings;
}

export async function saveSettings(input: Record<string, unknown>, sha: string, uploadsIn?: UploadInput[]): Promise<SaveResult> {
  const uploads = prepareImages(uploadsIn, new Date());
  return withRepo(async (cfg, root, snap) => {
    const next = validateSettings(input, (p) => assetExists(snap, uploads, p));
    // Every prose page must still fill its {{site.x}} tokens with the new values.
    const values = { ...site, ...next, xUrl: `https://x.com/${next.xHandle}` };
    for (const p of PROSE_PAGE_SLUGS) {
      const entry = snap.files.get(pagePath(p));
      if (!entry) continue;
      try {
        parseProsePage(p, (await readBlob(cfg, entry.sha)).toString("utf8"), values);
      } catch (err) {
        bad(`The ${p} page would break: ${err instanceof Error ? err.message : err}`);
      }
    }
    const result = await commitChanges(cfg, root, "CMS: Update site settings", [
      ...uploadChanges(uploads),
      { path: SETTINGS_PATH, content: `${JSON.stringify(next, null, 2)}\n`, expectedSha: sha },
    ]);
    return { commitSha: result.commitSha, slug: "settings", sha: result.files[SETTINGS_PATH] ?? null, location: "site" };
  });
}

// ---------------------------------------------------------------------------
// Prose pages
// ---------------------------------------------------------------------------

export type PageDoc = { slug: ProseSlug; sha: string; title: string; heading: string; description: string; updated: string; body: string };

export async function getPageDoc(slug: string): Promise<PageDoc | null> {
  if (!(PROSE_PAGE_SLUGS as readonly string[]).includes(slug)) return null;
  return withRepo(async (cfg, _root, snap) => {
    const entry = snap.files.get(pagePath(slug));
    if (!entry) return null;
    const { data, content } = matter((await readBlob(cfg, entry.sha)).toString("utf8"));
    return {
      slug: slug as ProseSlug,
      sha: entry.sha,
      title: String(data.title ?? ""),
      heading: String(data.heading ?? ""),
      description: String(data.description ?? ""),
      updated: toIsoDate(data.updated),
      body: content.replace(/^\n+/, "").replace(/\s+$/, ""),
    };
  });
}

export function serializePage(doc: Omit<PageDoc, "slug" | "sha">): string {
  return `---\ntitle: ${q(doc.title)}\nheading: ${q(doc.heading)}\ndescription: ${q(doc.description)}\nupdated: ${doc.updated}\n---\n\n${doc.body.replace(/\s+$/, "")}\n`;
}

export async function savePage(slug: string, input: Record<string, unknown>, sha: string, uploadsIn?: UploadInput[], now = new Date()): Promise<SaveResult> {
  if (!(PROSE_PAGE_SLUGS as readonly string[]).includes(slug)) bad("Unknown page.");
  if (typeof input.body !== "string" || !input.body.trim()) bad("The page is empty.");
  if (input.body.length > 200_000) bad("The page is over 200,000 characters.");
  const doc = {
    title: text(input.title, "Title", { max: 120 }),
    heading: text(input.heading, "Heading", { max: 200 }),
    description: text(input.description, "Description", { max: 400 }),
    updated: now.toISOString().slice(0, 10),
    body: input.body,
  };
  const uploads = prepareImages(uploadsIn, now);
  return withRepo(async (cfg, root, snap) => {
    const raw = serializePage(doc);
    try {
      parseProsePage(slug as ProseSlug, raw);
      renderMarkdown(doc.body);
    } catch (err) {
      bad(err instanceof Error ? err.message : String(err));
    }
    for (const m of doc.body.matchAll(/!\[[^\]]*\]\((\/uploads\/[^)\s]+)\)/g)) {
      if (!assetExists(snap, uploads, m[1])) bad(`The image ${m[1]} is not on the site. Upload it again.`);
    }
    const result = await commitChanges(cfg, root, `CMS: Update the ${slug} page`, [
      ...uploadChanges(uploads),
      { path: pagePath(slug), content: raw, expectedSha: sha },
    ]);
    return { commitSha: result.commitSha, slug, sha: result.files[pagePath(slug)] ?? null, location: "site" };
  });
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

export type FileEntry = { path: string; size: number; sha: string };

/** Every image under public/uploads, newest year first. */
export async function listUploads(): Promise<FileEntry[]> {
  return withRepo(async (_cfg, _root, snap) =>
    [...snap.files.entries()]
      .filter(([p]) => p.startsWith("public/uploads/"))
      .map(([p, e]) => ({ path: p.slice("public".length), size: e.size ?? 0, sha: e.sha }))
      .sort((a, b) => b.path.localeCompare(a.path)),
  );
}

/** Images at the top of public/, usable as the avatar or about photo. */
export async function listSiteImages(): Promise<string[]> {
  return withRepo(async (_cfg, _root, snap) =>
    [...snap.files.keys()]
      .filter((p) => /^public\/(uploads\/\d{4}\/)?[^/]+\.(png|jpe?g|webp|gif)$/i.test(p))
      .map((p) => p.slice("public".length))
      .sort(),
  );
}

export async function uploadImages(uploadsIn: UploadInput[]): Promise<{ commitSha: string; paths: string[] }> {
  const uploads = prepareImages(uploadsIn, new Date());
  if (!uploads.length) bad("Choose at least one image.");
  return withRepo(async (cfg, root, snap) => {
    const fresh = uploads.filter((u) => !snap.files.has(u.path));
    if (!fresh.length) return { commitSha: snap.commitSha, paths: uploads.map((u) => u.publicPath) };
    const result = await commitChanges(cfg, root, `CMS: Upload ${fresh.length === 1 ? "an image" : `${fresh.length} images`}`, uploadChanges(fresh));
    return { commitSha: result.commitSha, paths: uploads.map((u) => u.publicPath) };
  });
}

export async function deleteUpload(sitePath: string, sha: string): Promise<{ commitSha: string }> {
  const path = `public${sitePath}`;
  if (!/^public\/uploads\//.test(path)) bad("Only uploaded images can be deleted here.");
  const { site, drafts } = await stores();
  // Refuse to delete an image anything still uses, drafts included.
  const users: string[] = [];
  for (const l of [site, drafts]) {
    for (const [p, e] of l.snap.files) {
      if (!/^content\/.+\.(md|json)$/.test(p)) continue;
      if ((await readBlob(l.store.cfg, e.sha)).toString("utf8").includes(sitePath)) users.push(l.store.name === "drafts" ? `the draft ${p.replace(/^content\/blog\//, "")}` : p);
    }
  }
  if (users.length) bad(`Still used by ${users.join(", ")}. Remove it there first.`);
  const result = await commitChanges(site.store.cfg, site.store.root, `CMS: Delete ${sitePath}`, [{ path, content: null, expectedSha: sha }]);
  return { commitSha: result.commitSha };
}

export async function getResumeInfo(): Promise<{ sha: string | null; size: number }> {
  return withRepo(async (_cfg, _root, snap) => {
    const e = snap.files.get(RESUME_PATH);
    return { sha: e?.sha ?? null, size: e?.size ?? 0 };
  });
}

export async function uploadResume(dataBase64: string, sha: string | null): Promise<{ commitSha: string; sha: string | null }> {
  const bytes = decode(dataBase64, "The résumé");
  if (!isPdf(bytes)) bad("The résumé must be a PDF.");
  return withRepo(async (cfg, root) => {
    const result = await commitChanges(cfg, root, "CMS: Update résumé", [{ path: RESUME_PATH, content: bytes, expectedSha: sha }]);
    return { commitSha: result.commitSha, sha: result.files[RESUME_PATH] ?? null };
  });
}
