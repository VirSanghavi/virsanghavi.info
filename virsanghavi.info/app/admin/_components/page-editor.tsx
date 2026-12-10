"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { referenced, tooLarge, uploadsPayload, type PendingImage } from "./images";
import { MarkdownEditor } from "./markdown-editor";
import { PublishStatus } from "./publish-status";

type PageFields = { title: string; heading: string; description: string; body: string };
type Initial = PageFields & { slug: string; sha: string; updated: string };

/** The four standing pages. `{{site.x}}` tokens stay as tokens in the file and fill from Settings. */
export function PageEditor({ initial, tokens }: { initial: Initial; tokens: Record<string, string> }) {
  const start: PageFields = { title: initial.title, heading: initial.heading, description: initial.description, body: initial.body };
  const [f, setF] = useState(start);
  const [saved, setSaved] = useState(start);
  const [sha, setSha] = useState(initial.sha);
  const [pending, setPending] = useState<Map<string, PendingImage>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [commit, setCommit] = useState<string | null>(null);
  const dirty = JSON.stringify(f) !== JSON.stringify(saved);
  const set = <K extends keyof PageFields>(k: K, v: PageFields[K]) => setF((p) => ({ ...p, [k]: v }));

  const fill = useCallback(
    (md: string) =>
      md.replace(/\{\{\s*site\.([A-Za-z]+)\s*\}\}/g, (whole, k: string) => {
        if (!(k in tokens)) throw new Error(`Unknown token ${whole}. Use one of the site values listed below the editor.`);
        return tokens[k];
      }),
    [tokens],
  );

  const unknownToken = useMemo(() => {
    for (const m of f.body.matchAll(/\{\{\s*site\.([A-Za-z]+)\s*\}\}/g)) if (!(m[1] in tokens)) return m[0];
    return null;
  }, [f.body, tokens]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const save = useCallback(async () => {
    if (saving) return;
    setError(null);
    if (unknownToken) return setError(`${unknownToken} is not a site value.`);
    const uploads = referenced(pending, f.body);
    if (tooLarge(uploads)) return setError("Too many new images for one save. Remove a few, save, then add them back.");
    setSaving(true);
    const r = await api<{ commitSha: string; sha: string | null }>("PUT", `/api/admin/pages/${initial.slug}`, { ...f, sha, uploads: uploadsPayload(uploads) });
    setSaving(false);
    if (!r.ok) return setError(r.status === 409 ? `${r.error} Copy your text first; reloading replaces it.` : r.error);
    setSaved(f);
    if (r.data.sha) setSha(r.data.sha);
    setCommit(r.data.commitSha);
  }, [saving, unknownToken, pending, f, sha, initial.slug]);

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

  return (
    <form
      className="cms-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <p className="admin-back">
        <Link href="/admin/pages">All pages</Link>
      </p>
      <h1>{initial.title}</h1>

      <div className="cms-row">
        <div className="cms-field">
          <label htmlFor="page-title">Title</label>
          <input id="page-title" value={f.title} maxLength={120} onChange={(e) => set("title", e.target.value)} />
          <p className="cms-help">In the browser tab and search results.</p>
        </div>
        <div className="cms-field">
          <label htmlFor="page-heading">Heading</label>
          <input id="page-heading" value={f.heading} maxLength={200} onChange={(e) => set("heading", e.target.value)} />
          <p className="cms-help">The big line at the top of the page.</p>
        </div>
      </div>
      <div className="cms-field">
        <label htmlFor="page-description">Description</label>
        <textarea id="page-description" rows={3} value={f.description} maxLength={400} onChange={(e) => set("description", e.target.value.replace(/\n/g, " "))} />
        <p className={`cms-help${f.description.length > 160 ? " is-warn" : ""}`}>For search results and link previews. {f.description.length}/160</p>
      </div>

      <MarkdownEditor
        label="Page"
        value={f.body}
        onChange={(v) => set("body", v)}
        pending={pending}
        onImages={(imgs) => setPending((p) => new Map([...p, ...imgs.map((i) => [i.path, i] as const)]))}
        onError={setError}
        transformPreview={fill}
        minRows={22}
      />

      <details className="cms-advanced">
        <summary>Site values you can use</summary>
        <p className="cms-help">
          Write <code>{"{{site.email}}"}</code> and the page shows your current email, so changing it in Settings updates every page. Click one to copy it.
        </p>
        <ul className="cms-tokens">
          {Object.entries(tokens).map(([k, v]) => (
            <li key={k}>
              <button type="button" className="admin-link-btn" onClick={() => void navigator.clipboard?.writeText(`{{site.${k}}}`)}>
                <code>{`{{site.${k}}}`}</code>
              </button>{" "}
              <span className="cms-help">{v.length > 60 ? `${v.slice(0, 60)}…` : v}</span>
            </li>
          ))}
        </ul>
      </details>

      {error ? (
        <p className="admin-error-box" role="alert">
          {error}
        </p>
      ) : null}
      {commit ? <PublishStatus key={commit} commitSha={commit} what="Saved" viewHref={`/${initial.slug}`} /> : null}

      <div className="cms-actions">
        <button type="submit" className="cms-button" disabled={saving}>
          {saving ? "Saving…" : "Save page"}
        </button>
        <span className="cms-actions-meta">{dirty ? "Unsaved changes" : "All changes saved"}</span>
        <a href={`/${initial.slug}`} target="_blank" rel="noopener noreferrer" className="admin-link-btn">
          View on site
        </a>
      </div>
    </form>
  );
}
