import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { site } from "./site";
import { toIsoDate } from "./posts";

/**
 * Prose pages, authored in markdown under `content/pages/` (edited from
 * /admin, or by hand). The HTML page and the `text/markdown` representation
 * both render from the same file, so the two can never drift apart.
 *
 * A page may use `{{site.<field>}}` tokens (e.g. `{{site.email}}`), filled from
 * `lib/site.ts` when the page loads. An unknown token fails the build rather
 * than shipping a literal `{{...}}` to readers.
 */
export type ProsePage = {
  slug: string;
  path: string;
  title: string;
  /** Last content change, `YYYY-MM-DD`. Feeds `lastmod` in the sitemap. */
  updated: string;
  /** `<h1>` shown on the HTML page. */
  heading: string;
  description: string;
  markdown: string;
};

/** The prose pages that have routes, in the order they are listed everywhere. */
export const PROSE_SLUGS = ["about", "contact", "privacy", "agents"] as const;
export type ProseSlug = (typeof PROSE_SLUGS)[number];

const PAGES_DIR = path.join(process.cwd(), "content", "pages");
const TOKEN = /\{\{\s*site\.([A-Za-z]+)\s*\}\}/g;

/** The token names a page may use. */
export const SITE_TOKENS = Object.entries(site)
  .filter(([, v]) => typeof v === "string")
  .map(([k]) => k)
  .sort();

/** Replace `{{site.x}}` tokens; throws on any token that does not name a site field. */
export function fillSiteTokens(markdown: string, values: Record<string, unknown> = site): string {
  return markdown.replace(TOKEN, (whole, key: string) => {
    const v = values[key];
    if (typeof v !== "string") throw new Error(`Unknown token ${whole}. Available: ${SITE_TOKENS.join(", ")}.`);
    return v;
  });
}

/** Parse one prose page file. Exported for the admin, which validates before it saves. */
export function parseProsePage(slug: ProseSlug, raw: string, values: Record<string, unknown> = site): ProsePage {
  const { data, content } = matter(raw);
  const str = (k: string) => {
    const v = data[k];
    if (typeof v !== "string" || !v.trim()) throw new Error(`content/pages/${slug}.md needs a \`${k}\`.`);
    return v.trim();
  };
  return {
    slug,
    path: `/${slug}`,
    title: str("title"),
    heading: str("heading"),
    description: str("description"),
    updated: toIsoDate(data.updated),
    markdown: fillSiteTokens(content.trim(), values),
  };
}

function load(slug: ProseSlug): ProsePage {
  return parseProsePage(slug, fs.readFileSync(path.join(PAGES_DIR, `${slug}.md`), "utf8"));
}

export const prosePages: ProsePage[] = PROSE_SLUGS.map(load);

export function getProsePage(slug: string): ProsePage | undefined {
  return prosePages.find((page) => page.slug === slug);
}

export const aboutPage = getProsePage("about")!;
export const contactPage = getProsePage("contact")!;
export const privacyPage = getProsePage("privacy")!;
export const agentsPage = getProsePage("agents")!;
