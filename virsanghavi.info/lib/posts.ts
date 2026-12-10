import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { renderMarkdown } from "./markdown";

const BLOG_DIR = path.join(process.cwd(), "content", "blog");

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/**
 * Where a post shows up.
 *
 * - `published`: everywhere (home, /posts, search, feeds, sitemap, llms.txt).
 * - `draft`: nowhere; its URL is a 404. Only the admin sees it.
 * - `archived`: listed nowhere and not indexed, but its URL keeps working
 *   (with a note saying it is archived) so links people shared do not break.
 */
export const POST_STATUSES = ["published", "draft", "archived"] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

export function toPostStatus(data: Record<string, unknown>): PostStatus {
  if (data.status === undefined || data.status === null || data.status === "") return "published";
  const v = String(data.status).trim().toLowerCase();
  if (!(POST_STATUSES as readonly string[]).includes(v)) {
    throw new Error(`\`status\` must be one of ${POST_STATUSES.join(", ")}, got ${JSON.stringify(data.status)}.`);
  }
  return v as PostStatus;
}

export type Post = {
  slug: string;
  status: PostStatus;
  title: string;
  description: string;
  /** ISO `YYYY-MM-DD`, exactly as authored in frontmatter. */
  date: string;
  /** `DD Mon, YYYY` for display. */
  displayDate: string;
  /** `DD Mon` for the year-grouped archive. */
  shortDate: string;
  readingTime: number;
  /** Raw markdown body with frontmatter removed. */
  markdown: string;
  html: string;
  url: string;
  /** Optional film shown above the body, from `video` and `poster` frontmatter. */
  video?: PostVideo;
  /** Optional hero image shown above the body, from `image` and `imageAlt` frontmatter. */
  image?: PostImage;
  /**
   * Optional Tilt debate to pin under the post, from `tiltDebateId` frontmatter.
   * Without it the embed auto-generates a proposition from the page on first
   * view and keeps whatever it produced; when generation fails it keeps the
   * page title, which is not a claim anyone can agree or disagree with.
   */
  tiltDebateId?: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function toTiltDebateId(data: Record<string, unknown>): string | undefined {
  if (data.tiltDebateId === undefined || data.tiltDebateId === null) return undefined;
  const id = String(data.tiltDebateId).trim();
  if (!UUID.test(id)) {
    throw new Error(`\`tiltDebateId\` must be the debate's UUID, got ${JSON.stringify(id)}.`);
  }
  return id;
}

export type PostVideo = {
  /** Site-relative path to an MP4 under `public/`. */
  src: string;
  /** Site-relative path to the poster frame under `public/`. */
  poster: string;
};

/**
 * A post may open with a video. Both fields are required together: a poster
 * is what keeps the player from painting a black box before metadata loads,
 * and it is also what link previews and the BlogPosting node show.
 */
export function toPostVideo(data: Record<string, unknown>): PostVideo | undefined {
  const src = typeof data.video === "string" ? data.video.trim() : "";
  const poster = typeof data.poster === "string" ? data.poster.trim() : "";
  if (!src && !poster) return undefined;
  if (!src || !poster) {
    throw new Error("A post with a video needs both `video` and `poster` in its frontmatter.");
  }
  return { src, poster };
}

export type PostImage = {
  /** Site-relative path to the image under `public/`. */
  src: string;
  /** What the image shows, for screen readers and link previews. */
  alt: string;
};

/**
 * A post may open with a hero image. `imageAlt` is required with it: the hero
 * is also the link-preview image, and an unlabeled image is a hole for anyone
 * reading with a screen reader.
 */
export function toPostImage(data: Record<string, unknown>): PostImage | undefined {
  const src = typeof data.image === "string" ? data.image.trim() : "";
  const alt = typeof data.imageAlt === "string" ? data.imageAlt.trim() : "";
  if (!src && !alt) return undefined;
  if (!src || !alt) {
    throw new Error("A post with an image needs both `image` and `imageAlt` in its frontmatter.");
  }
  if (!src.startsWith("/")) {
    throw new Error(`\`image\` must be a site-relative path under public/, got ${JSON.stringify(src)}.`);
  }
  return { src, alt };
}

/** The picture that represents a post anywhere one picture is needed. */
export function postPreviewImage(post: Pick<Post, "image" | "video">): string | undefined {
  return post.image?.src ?? post.video?.poster;
}

/**
 * Normalise a frontmatter date to `YYYY-MM-DD`.
 *
 * YAML parses an unquoted `2026-05-31` into a `Date` at UTC midnight. Reading
 * it back with local getters shifts it a day west of UTC, which is why the
 * previous static build (run on a US-Central machine) rendered every post one
 * day earlier than authored. Everything here stays in UTC so the displayed
 * date always equals the authored date, on any machine.
 */
export function toIsoDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const raw = String(value ?? "").trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return new Date(0).toISOString().slice(0, 10);
}

export function formatDate(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `${day} ${MONTHS[Number(month) - 1]}, ${year}`;
}

export function formatShortDate(iso: string): string {
  const [, month, day] = iso.split("-");
  return `${day} ${MONTHS[Number(month) - 1]}`;
}

let cache: Post[] | null = null;

/** Every post file, whatever its status, newest first. */
export function getEveryPost(): Post[] {
  if (cache) return cache;

  const files = fs.existsSync(BLOG_DIR)
    ? fs.readdirSync(BLOG_DIR).filter((f) => f.endsWith(".md") && f !== "boilerplate.md")
    : [];

  const posts = files.map((file) => {
    const raw = fs.readFileSync(path.join(BLOG_DIR, file), "utf8");
    const { data, content } = matter(raw);
    const slug = file.replace(/\.md$/, "");
    const date = toIsoDate(data.pubDatetime);
    const markdown = content.trim();
    const video = toPostVideo(data);
    const image = toPostImage(data);
    const tiltDebateId = toTiltDebateId(data);

    return {
      slug,
      status: toPostStatus(data),
      title: String(data.title ?? "Untitled Post"),
      description: String(data.description ?? ""),
      date,
      displayDate: formatDate(date),
      shortDate: formatShortDate(date),
      readingTime: Number(data.readingTime ?? 5),
      markdown,
      html: renderMarkdown(markdown),
      url: `/posts/${slug}`,
      ...(video ? { video } : {}),
      ...(image ? { image } : {}),
      ...(tiltDebateId ? { tiltDebateId } : {}),
    } satisfies Post;
  });

  posts.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.slug.localeCompare(b.slug)));
  cache = posts;
  return posts;
}

/** Published posts only: what every listing, feed and index shows. */
export function getAllPosts(): Post[] {
  return getEveryPost().filter((post) => post.status === "published");
}

/** Posts whose URL resolves: published and archived. Drafts are 404s. */
export function getRoutablePosts(): Post[] {
  return getEveryPost().filter((post) => post.status !== "draft");
}

/** A post whose URL resolves (published or archived); undefined for drafts and unknown slugs. */
export function getPost(slug: string): Post | undefined {
  return getRoutablePosts().find((post) => post.slug === slug);
}

export function getPostsByYear(): Array<{ year: string; posts: Post[] }> {
  const groups = new Map<string, Post[]>();
  for (const post of getAllPosts()) {
    const year = post.date.slice(0, 4);
    const bucket = groups.get(year);
    if (bucket) bucket.push(post);
    else groups.set(year, [post]);
  }
  return [...groups.entries()]
    .sort((a, b) => Number(b[0]) - Number(a[0]))
    .map(([year, posts]) => ({ year, posts }));
}

/** The markdown representation served for `Accept: text/markdown` and `/posts/<slug>.md`. */
export function postToMarkdown(post: Post): string {
  return [
    `# ${post.title}`,
    "",
    `*${post.displayDate} · ${post.readingTime} min read*`,
    "",
    post.description,
    "",
    ...(post.image ? [`![${post.image.alt}](${post.image.src})`, ""] : []),
    ...(post.video ? [`[Watch the video](${post.video.src})`, ""] : []),
    "---",
    "",
    post.markdown,
    "",
  ].join("\n");
}
