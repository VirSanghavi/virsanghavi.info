"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { slugify } from "@/lib/cms/paths";
import type { PostStatus } from "@/lib/posts";
import { api } from "./api";
import { adminSrc, prepareImageFile, referenced, tooLarge, uploadsPayload, type PendingImage } from "./images";
import { MarkdownEditor } from "./markdown-editor";
import { PublishStatus } from "./publish-status";

export type EditablePost = {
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
};

type Fields = Omit<EditablePost, "sha">;

const STATUS_HELP: Record<PostStatus, string> = {
  published: "On the home page, the posts list, search, feeds and the sitemap.",
  draft: "Private. Kept off the site, and out of the public code repository, until you publish.",
  archived: "Hidden from every list, but its URL still works so old links do not break.",
};

const estimate = (md: string) => Math.max(1, Math.round(md.replace(/```[\s\S]*?```/g, " ").split(/\s+/).filter(Boolean).length / 230));

export function PostEditor({ initial, takenSlugs, today }: { initial: EditablePost | null; takenSlugs: string[]; today: string }) {
  const router = useRouter();
  const start: Fields = initial ?? { slug: "", title: "", date: today, description: "", readingTime: 1, status: "draft", image: "", imageAlt: "", tiltDebateId: "", body: "" };
  const [f, setF] = useState<Fields>(start);
  const [saved, setSaved] = useState<Fields>(start);
  const [original, setOriginal] = useState<{ slug: string | null; sha: string | null; status: PostStatus | null }>({
    slug: initial?.slug ?? null,
    sha: initial?.sha ?? null,
    status: initial?.status ?? null,
  });
  const backupKey = `cms:post:${original.slug ?? "new"}`;
  const [slugTouched, setSlugTouched] = useState(Boolean(initial));
  const [autoReading, setAutoReading] = useState(!initial || initial.readingTime === estimate(initial.body));
  const [pending, setPending] = useState<Map<string, PendingImage>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [commit, setCommit] = useState<{ sha: string; what: string; view: string | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [backup, setBackup] = useState<{ fields: Fields; at: number } | null>(null);
  const heroInput = useRef<HTMLInputElement>(null);

  const dirty = useMemo(() => JSON.stringify(f) !== JSON.stringify(saved), [f, saved]);
  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setF((prev) => ({ ...prev, [k]: v }));

  // Offer to restore text left unsaved in this browser (a crash, a conflict, a closed tab).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(backupKey);
      if (!raw) return;
      const b = JSON.parse(raw) as { fields: Fields; at: number };
      if (JSON.stringify(b.fields) !== JSON.stringify(start)) setBackup(b);
      else localStorage.removeItem(backupKey);
    } catch {
      // storage unavailable: nothing to restore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(backupKey, JSON.stringify({ fields: f, at: Date.now() }));
      } catch {
        // full or blocked: the warning on leave still protects the text
      }
    }, 600);
    return () => clearTimeout(t);
  }, [f, dirty, backupKey]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    if (autoReading) setF((prev) => (prev.readingTime === estimate(prev.body) ? prev : { ...prev, readingTime: estimate(prev.body) }));
  }, [f.body, autoReading]);

  const slugError = useMemo(() => {
    if (!f.slug) return "Required.";
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(f.slug)) return "Lowercase letters, numbers and single dashes only.";
    if (f.slug !== original.slug && takenSlugs.includes(f.slug)) return "Another post already uses this URL.";
    return null;
  }, [f.slug, original.slug, takenSlugs]);

  const addImages = useCallback((imgs: PendingImage[]) => {
    setPending((prev) => {
      const next = new Map(prev);
      for (const i of imgs) next.set(i.path, i);
      return next;
    });
  }, []);

  async function chooseHero(file: File | undefined) {
    if (!file) return;
    try {
      const img = await prepareImageFile(file);
      addImages([img]);
      setF((prev) => ({ ...prev, image: img.path, imageAlt: prev.imageAlt }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const save = useCallback(async () => {
    if (saving) return;
    setError(null);
    if (!f.title.trim()) return setError("Give the post a title.");
    if (slugError) return setError(`URL: ${slugError}`);
    if (!f.description.trim()) return setError("Write a one-sentence description. It shows on the home page and in link previews.");
    if (f.image && !f.imageAlt.trim()) return setError("Describe the hero image for people who cannot see it.");
    const uploads = referenced(pending, f.body, f.image);
    if (tooLarge(uploads)) return setError("Too many new images for one save. Remove a few, save, then add them back.");
    setSaving(true);
    setNotice(null);
    setCommit(null);
    const r = await api<{ commitSha: string | null; slug: string; sha: string | null; warning?: string }>("POST", "/api/admin/posts", {
      originalSlug: original.slug,
      sha: original.sha,
      ...f,
      readingTime: Number(f.readingTime),
      uploads: uploadsPayload(uploads),
    });
    setSaving(false);
    if (!r.ok) {
      if (r.status === 409) setConflict(true);
      return setError(r.error);
    }
    try {
      localStorage.removeItem(backupKey);
    } catch {
      // ignore
    }
    setSaved(f);
    setSlugTouched(true); // a saved post never renames itself from its title again
    setOriginal({ slug: r.data.slug, sha: r.data.sha, status: f.status });
    setPending((prev) => new Map([...prev].filter(([p]) => !uploads.some((u) => u.path === p))));
    const wasPublic = original.status === "published" || original.status === "archived";
    const what =
      f.status === "draft"
        ? wasPublic
          ? "Unpublished and kept as a private draft"
          : "Draft saved"
        : f.status === "archived"
          ? "Saved as archived"
          : original.status === "published"
            ? "Updated"
            : "Published";
    if (r.data.commitSha) setCommit({ sha: r.data.commitSha, what, view: f.status === "draft" ? null : `/posts/${r.data.slug}` });
    else setNotice(`${what}. Drafts are private, so nothing on the site changed.`);
    if (r.data.warning) setError(r.data.warning);
    if (initial?.slug !== r.data.slug) window.history.replaceState(null, "", `/admin/posts/${r.data.slug}`);
  }, [saving, f, slugError, pending, original, backupKey, initial?.slug]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  async function remove() {
    if (!original.slug || !original.sha) return;
    const warn = original.status === "published" || original.status === "archived" ? " Its URL will stop working; archiving keeps the URL alive instead." : "";
    if (!window.confirm(`Delete “${saved.title}” for good?${warn}`)) return;
    setSaving(true);
    const r = await api<{ commitSha: string | null }>("DELETE", `/api/admin/posts/${original.slug}`, { sha: original.sha });
    setSaving(false);
    if (!r.ok) return setError(r.error);
    try {
      localStorage.removeItem(backupKey);
    } catch {
      // ignore
    }
    router.push(r.data.commitSha ? `/admin/posts?saved=${r.data.commitSha}&what=Deleted` : `/admin/posts?notice=deleted-draft`);
  }

  const saveLabel = saving
    ? "Saving…"
    : f.status === "draft"
      ? "Save draft"
      : f.status === "archived"
        ? "Save"
        : original.status === "published"
          ? "Update"
          : "Publish";
  const renamed = original.slug !== null && f.slug !== original.slug && original.status !== "draft";

  return (
    <form
      className="cms-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <p className="admin-back">
        <Link href="/admin/posts">All posts</Link>
      </p>
      <h1>{initial ? "Edit post" : "New post"}</h1>

      {backup ? (
        <p className="admin-notice-box" role="status">
          This browser has unsaved changes from {new Date(backup.at).toLocaleString()}.{" "}
          <button type="button" className="admin-link-btn" onClick={() => (setF(backup.fields), setBackup(null))}>
            Restore them
          </button>{" "}
          <button
            type="button"
            className="admin-link-btn"
            onClick={() => {
              try {
                localStorage.removeItem(backupKey);
              } catch {
                // ignore
              }
              setBackup(null);
            }}
          >
            Discard
          </button>
        </p>
      ) : null}

      <div className="cms-field">
        <label htmlFor="post-title">Title</label>
        <input
          id="post-title"
          className="cms-title-input"
          value={f.title}
          maxLength={200}
          onChange={(e) => {
            const title = e.target.value;
            setF((prev) => ({ ...prev, title, slug: slugTouched ? prev.slug : slugify(title) }));
          }}
          placeholder="What is this post called?"
          autoFocus={!initial}
        />
      </div>

      <div className="cms-field">
        <label htmlFor="post-slug">URL</label>
        <div className="cms-prefixed">
          <span aria-hidden="true">/posts/</span>
          <input
            id="post-slug"
            value={f.slug}
            maxLength={80}
            onChange={(e) => {
              setSlugTouched(true);
              set("slug", e.target.value.toLowerCase().replace(/\s+/g, "-"));
            }}
            aria-invalid={slugError && f.slug ? true : undefined}
            aria-describedby="post-slug-help"
          />
        </div>
        <p id="post-slug-help" className={`cms-help${slugError && f.slug ? " is-error" : ""}`}>
          {slugError && f.slug ? slugError : renamed ? `The old URL /posts/${original.slug} will redirect here.` : "Lowercase words joined by dashes."}
        </p>
      </div>

      <div className="cms-field">
        <label htmlFor="post-description">Description</label>
        <textarea id="post-description" rows={3} value={f.description} maxLength={400} onChange={(e) => set("description", e.target.value.replace(/\n/g, " "))} aria-describedby="post-description-help" />
        <p id="post-description-help" className={`cms-help${f.description.length > 160 ? " is-warn" : ""}`}>
          One or two sentences for the home page, search results and link previews. {f.description.length}/160
        </p>
      </div>

      <div className="cms-row">
        <div className="cms-field">
          <label htmlFor="post-date">Date</label>
          <input id="post-date" type="date" value={f.date} onChange={(e) => set("date", e.target.value)} />
        </div>
        <div className="cms-field">
          <label htmlFor="post-reading">Reading time</label>
          <div className="cms-prefixed cms-suffixed">
            <input
              id="post-reading"
              type="number"
              min={1}
              max={240}
              value={f.readingTime}
              onChange={(e) => {
                setAutoReading(false);
                set("readingTime", Math.max(1, Number(e.target.value) || 1));
              }}
            />
            <span aria-hidden="true">min</span>
          </div>
          <p className="cms-help">
            {autoReading ? (
              "Counted from the text."
            ) : (
              <button type="button" className="admin-link-btn" onClick={() => setAutoReading(true)}>
                Count from the text ({estimate(f.body)} min)
              </button>
            )}
          </p>
        </div>
      </div>

      <fieldset className="cms-field cms-status">
        <legend>Status</legend>
        {(["draft", "published", "archived"] as const).map((s) => (
          <label key={s} className="cms-radio">
            <input type="radio" name="status" value={s} checked={f.status === s} onChange={() => set("status", s)} />
            <span>
              <strong>{s === "draft" ? "Draft" : s === "published" ? "Published" : "Archived"}</strong> {STATUS_HELP[s]}
            </span>
          </label>
        ))}
      </fieldset>

      <div className="cms-field">
        <span className="cms-label">Hero image</span>
        {f.image ? (
          <div className="cms-hero">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={adminSrc(f.image, pending)} alt="" />
            <div className="cms-field">
              <label htmlFor="post-image-alt">Describe the image</label>
              <input id="post-image-alt" value={f.imageAlt} maxLength={300} onChange={(e) => set("imageAlt", e.target.value)} placeholder="What is in the picture?" />
            </div>
            <p className="cms-help">
              <button type="button" className="admin-link-btn" onClick={() => heroInput.current?.click()}>
                Replace
              </button>{" "}
              <button type="button" className="admin-link-btn" onClick={() => setF((p) => ({ ...p, image: "", imageAlt: "" }))}>
                Remove
              </button>
            </p>
          </div>
        ) : (
          <p className="cms-help">
            <button type="button" className="cms-button-secondary" onClick={() => heroInput.current?.click()}>
              Add a hero image
            </button>{" "}
            Shown above the post and on its share cards.
          </p>
        )}
        <input
          ref={heroInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void chooseHero(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>

      <MarkdownEditor label="Post" value={f.body} onChange={(v) => set("body", v)} pending={pending} onImages={addImages} onError={setError} />

      <details className="cms-advanced">
        <summary>Tilt debate</summary>
        <div className="cms-field">
          <label htmlFor="post-tilt">Debate id</label>
          <input id="post-tilt" value={f.tiltDebateId} onChange={(e) => set("tiltDebateId", e.target.value.trim())} placeholder="Leave empty to let Tilt write one from the post" />
          <p className="cms-help">The UUID of a Tilt debate to pin under the post.</p>
        </div>
      </details>

      {error ? (
        <p className="admin-error-box" role="alert">
          {error}{" "}
          {conflict ? (
            <button type="button" className="admin-link-btn" onClick={() => window.location.reload()}>
              Load the latest version (your text is kept and offered back)
            </button>
          ) : null}
        </p>
      ) : null}
      {commit ? <PublishStatus key={commit.sha} commitSha={commit.sha} what={commit.what} viewHref={commit.view} /> : null}
      {notice ? (
        <p className="admin-status is-done" role="status">
          {notice}
        </p>
      ) : null}

      <div className="cms-actions">
        <button type="submit" className="cms-button" disabled={saving}>
          {saveLabel}
        </button>
        <span className="cms-actions-meta">{dirty ? "Unsaved changes" : original.slug ? "All changes saved" : ""}</span>
        {original.slug && original.status !== "draft" ? (
          <a href={`/posts/${original.slug}`} target="_blank" rel="noopener noreferrer" className="admin-link-btn">
            View on site
          </a>
        ) : null}
        {original.slug ? (
          <button type="button" className="admin-link-btn cms-danger" onClick={() => void remove()} disabled={saving}>
            Delete
          </button>
        ) : null}
      </div>
    </form>
  );
}
