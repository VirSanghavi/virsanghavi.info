import { createHash } from "node:crypto";

/**
 * An in-memory GitHub that implements the Git Data API endpoints the CMS uses,
 * with real fast-forward semantics on ref updates. Lets the CMS be tested end
 * to end (commit, conflict, a branch that moves mid-save) without the network.
 */
type Commit = { tree: Map<string, string>; parent: string | null; message: string };

export class FakeGitHub {
  blobs = new Map<string, Buffer>();
  commits = new Map<string, Commit>();
  head: string;
  statuses = new Map<string, Array<{ context: string; state: string; target_url: string | null; description: string | null }>>();
  /** Called right before a ref update is applied, to simulate a concurrent push. */
  beforeRefUpdate: (() => void) | null = null;
  calls: string[] = [];

  constructor(files: Record<string, string | Buffer>) {
    const tree = new Map<string, string>();
    for (const [p, c] of Object.entries(files)) tree.set(p, this.putBlob(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    this.head = this.putCommit({ tree, parent: null, message: "seed" });
  }

  putBlob(buf: Buffer): string {
    const sha = createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");
    this.blobs.set(sha, buf);
    return sha;
  }

  putCommit(c: Commit): string {
    const sha = createHash("sha1").update(`${c.message}${c.parent}${[...c.tree].join()}${Math.random()}`).digest("hex");
    this.commits.set(sha, c);
    return sha;
  }

  /** Push a commit directly, as if from another machine. */
  push(path: string, content: string | null, message = "external") {
    const tree = new Map(this.commits.get(this.head)!.tree);
    if (content === null) tree.delete(path);
    else tree.set(path, this.putBlob(Buffer.from(content)));
    this.head = this.putCommit({ tree, parent: this.head, message });
  }

  file(path: string): string | null {
    const sha = this.commits.get(this.head)!.tree.get(path);
    return sha ? this.blobs.get(sha)!.toString("utf8") : null;
  }

  fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const path = url.pathname.replace(/^\/repos\/[^/]+\/[^/]+/, "");
    this.calls.push(`${method} ${path}`);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
    let m: RegExpMatchArray | null;

    if (method === "GET" && /^\/git\/ref\/heads\/main$/.test(path)) return json({ object: { sha: this.head } });
    if (method === "GET" && (m = path.match(/^\/git\/commits\/(\w+)$/))) {
      if (!this.commits.has(m[1])) return json({ message: "Not Found" }, 404);
      return json({ sha: m[1], tree: { sha: `tree-${m[1]}` } });
    }
    if (method === "GET" && (m = path.match(/^\/git\/trees\/tree-(\w+)$/))) {
      const c = this.commits.get(m[1]);
      if (!c) return json({ message: "Not Found" }, 404);
      return json({ truncated: false, tree: [...c.tree].map(([p, sha]) => ({ path: p, sha, type: "blob", size: this.blobs.get(sha)!.length })) });
    }
    if (method === "GET" && (m = path.match(/^\/git\/blobs\/(\w+)$/))) {
      const b = this.blobs.get(m[1]);
      if (!b) return json({ message: "Not Found" }, 404);
      return json({ content: b.toString("base64"), encoding: "base64" });
    }
    if (method === "POST" && path === "/git/blobs") return json({ sha: this.putBlob(Buffer.from(body.content, "base64")) }, 201);
    if (method === "POST" && path === "/git/trees") {
      const base = this.commits.get(String(body.base_tree).replace(/^tree-/, ""))!;
      const tree = new Map(base.tree);
      for (const e of body.tree as Array<{ path: string; sha: string | null }>) {
        if (e.sha === null) tree.delete(e.path);
        else tree.set(e.path, e.sha);
      }
      const sha = `pending-${Math.random().toString(16).slice(2)}`;
      (this as unknown as { pendingTrees: Map<string, Map<string, string>> }).pendingTrees ??= new Map();
      (this as unknown as { pendingTrees: Map<string, Map<string, string>> }).pendingTrees.set(sha, tree);
      return json({ sha }, 201);
    }
    if (method === "POST" && path === "/git/commits") {
      const tree = (this as unknown as { pendingTrees: Map<string, Map<string, string>> }).pendingTrees.get(body.tree)!;
      return json({ sha: this.putCommit({ tree, parent: body.parents[0], message: body.message }) }, 201);
    }
    if (method === "PATCH" && /^\/git\/refs\/heads\/main$/.test(path)) {
      if (this.beforeRefUpdate) {
        const f = this.beforeRefUpdate;
        this.beforeRefUpdate = null;
        f();
      }
      const c = this.commits.get(body.sha)!;
      if (c.parent !== this.head) return json({ message: "Update is not a fast forward" }, 422);
      this.head = body.sha;
      return json({ object: { sha: body.sha } });
    }
    if (method === "GET" && (m = path.match(/^\/commits\/(\w+)\/status$/))) return json({ statuses: this.statuses.get(m[1]) ?? [] });
    return json({ message: `fake: no route ${method} ${path}` }, 501);
  };
}

/** One fetch for several fake repositories, routed by the owner/name in the URL. */
export function fakeHub(repos: Record<string, FakeGitHub>) {
  return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const m = new URL(String(input)).pathname.match(/^\/repos\/([^/]+\/[^/]+)\//);
    const repo = m ? repos[m[1]] : undefined;
    if (!repo) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    return repo.fetch(input, init);
  };
}
