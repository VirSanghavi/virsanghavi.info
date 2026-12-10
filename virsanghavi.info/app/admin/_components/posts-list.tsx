"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { PostSummary } from "@/lib/cms/content";
import type { PostStatus } from "@/lib/posts";
import { api } from "./api";
import { PublishStatus } from "./publish-status";

const FILTERS: Array<{ key: "all" | PostStatus; label: string }> = [
  { key: "all", label: "All" },
  { key: "published", label: "Published" },
  { key: "draft", label: "Drafts" },
  { key: "archived", label: "Archived" },
];

const STATUS_LABEL: Record<PostStatus, string> = { published: "Published", draft: "Draft", archived: "Archived" };

const dateFmt = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function PostsList({ posts, saved, initialNotice }: { posts: PostSummary[]; saved: { sha: string; what: string } | null; initialNotice: string | null }) {
  const router = useRouter();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [commit, setCommit] = useState(saved);
  const [notice, setNotice] = useState(initialNotice);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: posts.length, published: 0, draft: 0, archived: 0 };
    for (const p of posts) c[p.status]++;
    return c;
  }, [posts]);
  const shown = filter === "all" ? posts : posts.filter((p) => p.status === filter);

  async function change(p: PostSummary, status: PostStatus) {
    setError(null);
    setBusy(p.slug);
    setNotice(null);
    const r = await api<{ commitSha: string | null; warning?: string }>("PATCH", `/api/admin/posts/${p.slug}`, { sha: p.sha, status });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    const what = status === "draft" ? `“${p.title}” is unpublished and kept as a private draft` : `“${p.title}” is now ${STATUS_LABEL[status].toLowerCase()}`;
    if (r.data.commitSha) setCommit({ sha: r.data.commitSha, what });
    else setNotice(`${what}.`);
    if (r.data.warning) setError(r.data.warning);
    router.refresh();
  }

  return (
    <div className="cms-list">
      <nav className="admin-ranges" aria-label="Filter posts">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" className={filter === f.key ? "active" : undefined} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
            {f.label} <span className="cms-count">{counts[f.key]}</span>
          </button>
        ))}
      </nav>

      {error ? (
        <p className="admin-error-box" role="alert">
          {error}
        </p>
      ) : null}
      {commit ? <PublishStatus key={commit.sha} commitSha={commit.sha} what={commit.what} /> : null}
      {notice ? (
        <p className="admin-status is-done" role="status">
          {notice}
        </p>
      ) : null}

      {shown.length === 0 ? (
        <p className="admin-empty">
          {filter === "all" ? (
            <>
              No posts yet. <Link href="/admin/posts/new">Write the first one</Link>.
            </>
          ) : (
            `No ${FILTERS.find((f) => f.key === filter)!.label.toLowerCase()} posts.`
          )}
        </p>
      ) : (
        <ul className="cms-posts">
          {shown.map((p) => (
            <li key={p.slug} className={`cms-post is-${p.status}`}>
              <div className="cms-post-main">
                <Link href={`/admin/posts/${p.slug}`} className="cms-post-title">
                  {p.title}
                </Link>
                <p className="cms-post-meta">
                  <span className={`cms-status-text is-${p.status}`}>{STATUS_LABEL[p.status]}</span>
                  <span aria-hidden="true"> · </span>
                  <time dateTime={p.date}>{dateFmt.format(new Date(`${p.date}T00:00:00Z`))}</time>
                  <span aria-hidden="true"> · </span>
                  <span>/posts/{p.slug}</span>
                </p>
                {p.error ? <p className="cms-help is-error">This file could not be read: {p.error}</p> : null}
              </div>
              <div className="cms-post-actions">
                <Link href={`/admin/posts/${p.slug}`} className="admin-link-btn">
                  Edit
                </Link>
                {p.status !== "draft" ? (
                  <a href={`/posts/${p.slug}`} target="_blank" rel="noopener noreferrer" className="admin-link-btn">
                    View
                  </a>
                ) : null}
                {p.status !== "published" ? (
                  <button type="button" className="admin-link-btn" disabled={busy !== null} onClick={() => void change(p, "published")}>
                    Publish
                  </button>
                ) : null}
                {p.status === "published" ? (
                  <button type="button" className="admin-link-btn" disabled={busy !== null} onClick={() => void change(p, "draft")}>
                    Unpublish
                  </button>
                ) : null}
                {p.status !== "archived" ? (
                  <button type="button" className="admin-link-btn" disabled={busy !== null} onClick={() => void change(p, "archived")}>
                    Archive
                  </button>
                ) : null}
                {busy === p.slug ? <span className="cms-help">Saving…</span> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
