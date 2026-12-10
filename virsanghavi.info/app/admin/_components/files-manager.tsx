"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "./api";
import { adminSrc, prepareImageFile, tooLarge, uploadsPayload, type PendingImage } from "./images";
import { PublishStatus } from "./publish-status";

type Entry = { path: string; size: number; sha: string };

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Every uploaded image: upload more, copy one into a post, delete what nothing uses. */
export function FilesManager({ initial }: { initial: Entry[] }) {
  const router = useRouter();
  const [entries, setEntries] = useState(initial);
  const [fresh, setFresh] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [commit, setCommit] = useState<{ sha: string; what: string } | null>(null);
  const [over, setOver] = useState(false);

  async function upload(files: File[]) {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length) return;
    setError(null);
    setBusy(true);
    const ready: PendingImage[] = [];
    try {
      for (const f of images) ready.push(await prepareImageFile(f));
    } catch (err) {
      setBusy(false);
      return setError(err instanceof Error ? err.message : String(err));
    }
    if (tooLarge(ready)) {
      setBusy(false);
      return setError("That is too much for one upload. Add fewer images at a time.");
    }
    const r = await api<{ commitSha: string; paths: string[] }>("POST", "/api/admin/files", { uploads: uploadsPayload(ready) });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setFresh((m) => new Map([...m, ...ready.map((i) => [i.path, i.objectUrl] as const)]));
    setEntries((e) => [...ready.filter((i) => !e.some((x) => x.path === i.path)).map((i) => ({ path: i.path, size: i.bytes, sha: "" })), ...e]);
    setCommit({ sha: r.data.commitSha, what: ready.length === 1 ? "Image uploaded" : `${ready.length} images uploaded` });
  }

  async function remove(e: Entry) {
    if (!e.sha) return setError("Reload the page before deleting an image uploaded just now.");
    if (!window.confirm(`Delete ${e.path}? Anything that still shows it would break, so the site refuses if a post or page uses it.`)) return;
    setError(null);
    setBusy(true);
    const r = await api<{ commitSha: string }>("DELETE", "/api/admin/files", { path: e.path, sha: e.sha });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setEntries((list) => list.filter((x) => x.path !== e.path));
    setCommit({ sha: r.data.commitSha, what: "Image deleted" });
    router.refresh();
  }

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800);
    } catch {
      window.prompt("Copy this", text);
    }
  }

  return (
    <div className="cms-form">
      <h1>Images</h1>
      <label
        className={`cms-drop${over ? " is-over" : ""}`}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void upload([...e.dataTransfer.files]);
        }}
      >
        <input type="file" accept="image/*" multiple hidden onChange={(e) => (void upload([...(e.target.files ?? [])]), (e.target.value = ""))} disabled={busy} />
        <span className="cms-button-secondary">{busy ? "Uploading…" : "Upload images"}</span>
        <span className="cms-help">or drop them here. Photos are resized to 1600px before upload.</span>
      </label>

      {error ? (
        <p className="admin-error-box" role="alert">
          {error}
        </p>
      ) : null}
      {commit ? <PublishStatus key={commit.sha} commitSha={commit.sha} what={commit.what} /> : null}

      {entries.length === 0 ? (
        <p className="admin-empty">No uploaded images yet. Images pasted into posts show up here too.</p>
      ) : (
        <ul className="cms-files">
          {entries.map((e) => (
            <li key={e.path}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={fresh.get(e.path) ?? adminSrc(e.path)}
                alt=""
                loading="lazy"
                onError={(ev) => {
                  (ev.currentTarget as HTMLImageElement).style.visibility = "hidden";
                }}
              />
              <p className="cms-file-name" title={e.path}>
                {e.path.split("/").pop()}
              </p>
              <p className="cms-help">{kb(e.size)}</p>
              <p className="cms-file-actions">
                <button type="button" className="admin-link-btn" onClick={() => void copy(`![](${e.path})`, `${e.path}:md`)}>
                  {copied === `${e.path}:md` ? "Copied" : "Copy markdown"}
                </button>
                <button type="button" className="admin-link-btn" onClick={() => void copy(e.path, `${e.path}:url`)}>
                  {copied === `${e.path}:url` ? "Copied" : "Copy link"}
                </button>
                <button type="button" className="admin-link-btn cms-danger" disabled={busy} onClick={() => void remove(e)}>
                  Delete
                </button>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
