import settings from "@/content/site.json";

/**
 * Single source of truth for site-wide identity.
 *
 * The editable values live in `content/site.json` (changed from /admin, or by
 * hand). Everything that needs to name, link to, or describe this site —
 * metadata, JSON-LD, llms.txt, the sitemap, the RSS feed, the social rows —
 * reads from here, so the machine-readable surfaces can never drift.
 */

/** The editable part of the site's identity, exactly as `content/site.json` holds it. */
export type SiteSettings = {
  name: string;
  handle: string;
  jobTitle: string;
  tagline: string;
  description: string;
  email: string;
  phone: string;
  locality: string;
  region: string;
  country: string;
  resumePath: string;
  avatar: string;
  photo: string;
  /** GitHub username. */
  github: string;
  /** X handle, without the `@`. */
  xHandle: string;
  /** LinkedIn profile id, the part after linkedin.com/in/. */
  linkedin: string;
  /** Instagram username. */
  instagram: string;
  /** Booking page. */
  calUrl: string;
};

const s: SiteSettings = settings;

/**
 * Canonical origin. Overridable so preview deployments and tests can point at
 * themselves without hardcoding production.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.virsanghavi.com"
).replace(/\/$/, "");

export const site = {
  url: SITE_URL,
  ...s,
  xUrl: `https://x.com/${s.xHandle}`,
  githubUrl: `https://github.com/${s.github}`,
  linkedinUrl: `https://linkedin.com/in/${s.linkedin}`,
  instagramUrl: `https://instagram.com/${s.instagram}`,
  language: "en",
  /** Profiles used for JSON-LD `sameAs` and the social rows in the UI. */
  sameAs: [
    `https://github.com/${s.github}`,
    `https://linkedin.com/in/${s.linkedin}`,
    `https://x.com/${s.xHandle}`,
    `https://instagram.com/${s.instagram}`,
  ],
} as const;

/** Absolute URL for a site-relative path. */
export function absoluteUrl(path = "/"): string {
  if (/^https?:\/\//.test(path)) return path;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}
