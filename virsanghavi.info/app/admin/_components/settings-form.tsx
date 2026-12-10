"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { adminSrc, prepareImageFile, uploadsPayload, type PendingImage } from "./images";
import { PublishStatus } from "./publish-status";

type Field = { key: string; label: string; max: number; kind: "email" | "url" | "path" | "handle" | "multiline" | null };

const GROUPS: Array<{ title: string; help: string; keys: string[] }> = [
  { title: "Who you are", help: "Shown in the header, the home page, link previews and the structured data search engines read.", keys: ["name", "handle", "jobTitle", "tagline", "description"] },
  { title: "Contact", help: "Used on the contact page and in the icon row on every page.", keys: ["email", "phone", "calUrl", "locality", "region", "country"] },
  { title: "Profiles", help: "Just the username or id; the full links are built for you.", keys: ["xHandle", "linkedin", "instagram", "github"] },
];

const HINTS: Record<string, string> = {
  handle: "Shown as @handle on the home page.",
  linkedin: "The part after linkedin.com/in/",
  country: "Two letters, like US.",
  calUrl: "Full link, starting with https://",
};

export function SettingsForm({
  initial,
  sha: initialSha,
  fields,
  images,
  resume,
}: {
  initial: Record<string, string>;
  sha: string;
  fields: Field[];
  images: string[];
  resume: { sha: string | null; size: number };
}) {
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [sha, setSha] = useState(initialSha);
  const [pending, setPending] = useState<Map<string, PendingImage>>(new Map());
  const [choices, setChoices] = useState(images);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [commit, setCommit] = useState<{ sha: string; what: string } | null>(null);
  const [resumeSha, setResumeSha] = useState(resume.sha);
  const [resumeSize, setResumeSize] = useState(resume.size);
  const resumeInput = useRef<HTMLInputElement>(null);
  const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
  const dirty = JSON.stringify(v) !== JSON.stringify(saved);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function addImage(key: "avatar" | "photo", file: File | undefined) {
    if (!file) return;
    try {
      const img = await prepareImageFile(file);
      setPending((p) => new Map(p).set(img.path, img));
      setChoices((c) => (c.includes(img.path) ? c : [img.path, ...c]));
      setV((prev) => ({ ...prev, [key]: img.path }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function save() {
    setError(null);
    setSaving(true);
    const uploads = [...pending.values()].filter((p) => p.path === v.avatar || p.path === v.photo);
    const r = await api<{ commitSha: string; sha: string | null }>("PUT", "/api/admin/settings", { settings: v, sha, uploads: uploadsPayload(uploads) });
    setSaving(false);
    if (!r.ok) return setError(r.error);
    setSaved(v);
    if (r.data.sha) setSha(r.data.sha);
    setPending(new Map());
    setCommit({ sha: r.data.commitSha, what: "Settings saved" });
  }

  async function replaceResume(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return setError("The résumé must be a PDF.");
    if (file.size > 3 * 1024 * 1024) return setError("The résumé is over 3 MB. Export a smaller PDF.");
    const buf = new Uint8Array(await file.arrayBuffer());
    let s = "";
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    setSaving(true);
    const r = await api<{ commitSha: string; sha: string | null }>("PUT", "/api/admin/resume", { dataBase64: btoa(s), sha: resumeSha });
    setSaving(false);
    if (!r.ok) return setError(r.error);
    setResumeSha(r.data.sha);
    setResumeSize(buf.length);
    setCommit({ sha: r.data.commitSha, what: "Résumé replaced" });
  }

  const input = (key: string) => {
    const f = byKey[key];
    if (!f) return null;
    const id = `set-${key}`;
    const hint = HINTS[key];
    return (
      <div className="cms-field" key={key}>
        <label htmlFor={id}>{f.label}</label>
        {key === "description" ? (
          <textarea id={id} rows={3} maxLength={f.max} value={v[key] ?? ""} onChange={(e) => setV((p) => ({ ...p, [key]: e.target.value.replace(/\n/g, " ") }))} />
        ) : (
          <input
            id={id}
            type={f.kind === "email" ? "email" : f.kind === "url" ? "url" : key === "phone" ? "tel" : "text"}
            maxLength={f.max}
            value={v[key] ?? ""}
            onChange={(e) => setV((p) => ({ ...p, [key]: e.target.value }))}
            autoComplete="off"
            spellCheck={false}
          />
        )}
        {hint ? <p className="cms-help">{hint}</p> : null}
      </div>
    );
  };

  const picker = (key: "avatar" | "photo", label: string, help: string) => (
    <div className="cms-field">
      <span className="cms-label">{label}</span>
      <div className="cms-picker">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={adminSrc(v[key], pending)} alt="" className={key === "avatar" ? "is-round" : undefined} />
        <div>
          <label htmlFor={`pick-${key}`} className="cms-sr">
            {label} image
          </label>
          <select id={`pick-${key}`} value={v[key]} onChange={(e) => setV((p) => ({ ...p, [key]: e.target.value }))}>
            {choices.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <p className="cms-help">
            {help}{" "}
            <label className="admin-link-btn cms-file-label">
              Upload a new one
              <input type="file" accept="image/*" hidden onChange={(e) => (void addImage(key, e.target.files?.[0]), (e.target.value = ""))} />
            </label>
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <form
      className="cms-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <h1>Settings</h1>
      {GROUPS.map((g) => (
        <fieldset key={g.title} className="cms-group">
          <legend>{g.title}</legend>
          <p className="cms-help">{g.help}</p>
          {g.keys.map(input)}
        </fieldset>
      ))}

      <fieldset className="cms-group">
        <legend>Photos</legend>
        {picker("avatar", "Avatar", "The round photo on the home page and on share cards.")}
        {picker("photo", "About photo", "The photo on the About page.")}
      </fieldset>

      {error ? (
        <p className="admin-error-box" role="alert">
          {error}
        </p>
      ) : null}
      {commit ? <PublishStatus key={commit.sha} commitSha={commit.sha} what={commit.what} viewHref="/" /> : null}

      <div className="cms-actions">
        <button type="submit" className="cms-button" disabled={saving}>
          {saving ? "Saving…" : "Save settings"}
        </button>
        <span className="cms-actions-meta">{dirty ? "Unsaved changes" : "All changes saved"}</span>
      </div>

      <fieldset className="cms-group">
        <legend>Résumé</legend>
        <p className="cms-help">
          <a href="/Vir-Sanghavi-Resume.pdf" target="_blank" rel="noopener noreferrer">
            The current résumé
          </a>{" "}
          ({Math.round(resumeSize / 1024)} KB) is what /resume opens. Replacing it publishes the new PDF on its own, separately from the settings above.
        </p>
        <p className="cms-help">
          <button type="button" className="cms-button-secondary" disabled={saving} onClick={() => resumeInput.current?.click()}>
            Replace résumé (PDF)
          </button>
        </p>
        <input ref={resumeInput} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => (void replaceResume(e.target.files?.[0]), (e.target.value = ""))} />
      </fieldset>
    </form>
  );
}
