import { isWritable, repoPath } from "./paths";

/**
 * The CMS's only write path: the GitHub Git Data API. A save becomes one
 * commit on the deploy branch (all its files at once, or none), and Vercel
 * deploys that commit like any other push. Nothing is stored anywhere else.
 *
 * Two stores. The site's own repository is public, so drafts never go there:
 * they live in a private repository and move into the site's repository only
 * when they are published.
 *
 * Configuration (Vercel env):
 *   GITHUB_CMS_TOKEN   a token that can push to both repositories
 *   CMS_REPO           the site, default VirSanghavi/virsanghavi.info
 *   CMS_BRANCH         default main
 *   CMS_ROOT           folder of the app inside the repo, default virsanghavi.info
 *   CMS_DRAFTS_REPO    private drafts, default VirSanghavi/virsanghavi-drafts
 */

export class CmsError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Someone (or another tab) changed a file after it was opened. */
export class ConflictError extends CmsError {
  constructor(readonly path: string) {
    super(409, `${path} changed since it was opened. Reload to get the latest version.`);
  }
}

export type GitHubConfig = { token: string; repo: string; branch: string };

export function githubConfig(env: Record<string, string | undefined> = process.env): GitHubConfig | null {
  const token = env.GITHUB_CMS_TOKEN;
  if (!token) return null;
  return { token, repo: env.CMS_REPO ?? "VirSanghavi/virsanghavi.info", branch: env.CMS_BRANCH ?? "main" };
}

export function requireConfig(): GitHubConfig {
  const cfg = githubConfig();
  if (!cfg) throw new CmsError(503, "Publishing is not connected: GITHUB_CMS_TOKEN is not set on this deployment.");
  return cfg;
}

/** A repository plus the folder inside it that paths are relative to. */
export type Store = { cfg: GitHubConfig; root: string; name: "site" | "drafts" };

export function siteStore(env: Record<string, string | undefined> = process.env): Store {
  return { cfg: requireConfig(), root: (env.CMS_ROOT ?? "virsanghavi.info").replace(/^\/+|\/+$/g, ""), name: "site" };
}

/** The private repository drafts live in. Same token, same app-relative paths, no folder prefix. */
export function draftsStore(env: Record<string, string | undefined> = process.env): Store {
  const cfg = requireConfig();
  return { cfg: { token: cfg.token, repo: env.CMS_DRAFTS_REPO ?? "VirSanghavi/virsanghavi-drafts", branch: env.CMS_DRAFTS_BRANCH ?? "main" }, root: "", name: "drafts" };
}

type Fetch = typeof fetch;

async function gh<T>(cfg: GitHubConfig, path: string, init: RequestInit = {}, f: Fetch = fetch): Promise<T> {
  const res = await f(`https://api.github.com/repos/${cfg.repo}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "virsanghavi-cms",
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new CmsError(res.status === 404 ? 404 : res.status === 409 || res.status === 422 ? res.status : 502, `GitHub ${init.method ?? "GET"} ${path} failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

export type TreeEntry = { path: string; sha: string; type: "blob" | "tree" | "commit"; size?: number };

export type Snapshot = {
  commitSha: string;
  /** App-relative path -> blob sha, for every file under the app folder. */
  files: Map<string, TreeEntry>;
};

/** The branch head and every file under the app folder, in two calls. */
export async function snapshot(cfg: GitHubConfig, root: string, f: Fetch = fetch): Promise<Snapshot> {
  const ref = await gh<{ object: { sha: string } }>(cfg, `/git/ref/heads/${encodeURIComponent(cfg.branch)}`, {}, f);
  const commit = await gh<{ tree: { sha: string } }>(cfg, `/git/commits/${ref.object.sha}`, {}, f);
  const tree = await gh<{ tree: TreeEntry[]; truncated: boolean }>(cfg, `/git/trees/${commit.tree.sha}?recursive=1`, {}, f);
  if (tree.truncated) throw new CmsError(502, "The repository tree is too large to read in one call.");
  const prefix = root ? `${root}/` : "";
  const files = new Map<string, TreeEntry>();
  for (const e of tree.tree) {
    if (e.type !== "blob" || !e.path.startsWith(prefix)) continue;
    files.set(e.path.slice(prefix.length), e);
  }
  return { commitSha: ref.object.sha, files };
}

/** Blobs never change, so their content is cached by sha for the life of the instance. */
const blobCache = new Map<string, Buffer>();

export async function readBlob(cfg: GitHubConfig, sha: string, f: Fetch = fetch): Promise<Buffer> {
  const hit = blobCache.get(sha);
  if (hit) return hit;
  const body = await gh<{ content: string; encoding: string }>(cfg, `/git/blobs/${sha}`, {}, f);
  const buf = Buffer.from(body.content, body.encoding === "base64" ? "base64" : "utf8");
  if (blobCache.size > 500) blobCache.clear();
  blobCache.set(sha, buf);
  return buf;
}

export type Change = {
  /** App-relative path; must pass `isWritable`. */
  path: string;
  /** New content, or null to delete the file. */
  content: Buffer | string | null;
  /**
   * What the file must be right now for this change to apply: its blob sha,
   * null for "must not exist yet", undefined for "do not check".
   */
  expectedSha?: string | null;
};

export type CommitResult = { commitSha: string; files: Record<string, string | null> };

/** A short wait before re-reading the branch; zero under tests (CMS_SETTLE_MS=0). */
function settle(attempt: number): Promise<void> {
  const base = Number(process.env.CMS_SETTLE_MS ?? 1200);
  return base > 0 ? new Promise((r) => setTimeout(r, base * (attempt + 1))) : Promise.resolve();
}

/**
 * Apply every change in one commit on the branch, or none of them.
 * Re-reads the branch and retries if someone else pushed in between,
 * re-checking every expectation against the newer head each time.
 */
export async function commitChanges(
  cfg: GitHubConfig,
  root: string,
  message: string,
  changes: Change[],
  f: Fetch = fetch,
): Promise<CommitResult> {
  if (!changes.length) throw new CmsError(400, "Nothing to save.");
  const seen = new Set<string>();
  for (const c of changes) {
    if (!isWritable(c.path)) throw new CmsError(400, `The admin cannot write ${c.path}.`);
    if (seen.has(c.path)) throw new CmsError(400, `${c.path} appears twice in one save.`);
    seen.add(c.path);
  }

  // Blobs first: they do not depend on the head, so retries reuse them.
  const blobs = new Map<string, string>();
  for (const c of changes) {
    if (c.content === null) continue;
    const buf = typeof c.content === "string" ? Buffer.from(c.content, "utf8") : c.content;
    const blob = await gh<{ sha: string }>(cfg, "/git/blobs", { method: "POST", body: JSON.stringify({ content: buf.toString("base64"), encoding: "base64" }) }, f);
    blobs.set(c.path, blob.sha);
  }

  let staleRetries = 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    const head = await snapshot(cfg, root, f);
    const mismatch = changes.find((c) => c.expectedSha !== undefined && (head.files.get(c.path)?.sha ?? null) !== c.expectedSha);
    if (mismatch) {
      // GitHub's branch reads can trail a push by a moment. Look again before calling it a conflict.
      if (staleRetries++ < 2) {
        await settle(attempt);
        continue;
      }
      throw new ConflictError(mismatch.path);
    }
    const tree: Array<{ path: string; mode: string; type: string; sha: string | null }> = [];
    for (const c of changes) {
      if (c.content === null && !head.files.has(c.path)) continue; // already gone
      tree.push({ path: repoPath(c.path, root), mode: "100644", type: "blob", sha: c.content === null ? null : blobs.get(c.path)! });
    }
    if (!tree.length) return { commitSha: head.commitSha, files: Object.fromEntries(changes.map((c) => [c.path, null])) };
    const baseCommit = await gh<{ tree: { sha: string } }>(cfg, `/git/commits/${head.commitSha}`, {}, f);
    const newTree = await gh<{ sha: string }>(cfg, "/git/trees", { method: "POST", body: JSON.stringify({ base_tree: baseCommit.tree.sha, tree }) }, f);
    const commit = await gh<{ sha: string }>(cfg, "/git/commits", {
      method: "POST",
      body: JSON.stringify({ message, tree: newTree.sha, parents: [head.commitSha] }),
    }, f);
    try {
      await gh(cfg, `/git/refs/heads/${encodeURIComponent(cfg.branch)}`, { method: "PATCH", body: JSON.stringify({ sha: commit.sha, force: false }) }, f);
    } catch (err) {
      // 422: the branch moved (not a fast-forward). Rebuild on the new head.
      if (err instanceof CmsError && err.status === 422 && attempt < 5) {
        await settle(attempt);
        continue;
      }
      throw err;
    }
    return {
      commitSha: commit.sha,
      files: Object.fromEntries(changes.map((c) => [c.path, c.content === null ? null : blobs.get(c.path)!])),
    };
  }
  throw new CmsError(409, "The site kept changing while saving. Try again.");
}

export type DeployState = { state: "pending" | "building" | "ready" | "failed" | "unknown"; url: string | null; description: string | null };

/**
 * What Vercel reported for a commit. Vercel posts a commit status to GitHub
 * for every deployment, so this needs no Vercel token.
 */
export async function deployState(cfg: GitHubConfig, sha: string, f: Fetch = fetch): Promise<DeployState> {
  const body = await gh<{ statuses: Array<{ context: string; state: string; target_url: string | null; description: string | null }> }>(
    cfg,
    `/commits/${sha}/status`,
    {},
    f,
  );
  const vercel = body.statuses.find((s) => /vercel/i.test(s.context));
  if (!vercel) return { state: "pending", url: null, description: null };
  const state = vercel.state === "success" ? "ready" : vercel.state === "failure" || vercel.state === "error" ? "failed" : "building";
  return { state, url: vercel.target_url, description: vercel.description };
}
