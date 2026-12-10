import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const isAdmin = vi.fn(async () => true);
vi.mock("@/lib/admin/auth", () => ({ isAdmin: () => isAdmin() }));

const { adminRoute, sameOrigin } = await import("@/lib/admin/api");
const { CmsError } = await import("@/lib/cms/github");

const req = (method: string, headers: Record<string, string>) => new Request("https://www.virsanghavi.com/api/admin/posts", { method, headers });

describe("admin API guard", () => {
  it("accepts only requests from this site's own pages", () => {
    expect(sameOrigin(req("POST", { host: "www.virsanghavi.com", origin: "https://www.virsanghavi.com", "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(sameOrigin(req("POST", { host: "www.virsanghavi.com", origin: "https://evil.example" }))).toBe(false);
    expect(sameOrigin(req("POST", { host: "www.virsanghavi.com", origin: "https://www.virsanghavi.com", "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(sameOrigin(req("POST", { host: "www.virsanghavi.com" }))).toBe(false);
    expect(sameOrigin(req("POST", { host: "www.virsanghavi.com", origin: "null" }))).toBe(false);
  });

  it("refuses a signed-in write from another site, before the handler runs", async () => {
    const handler = vi.fn(async () => ({ ok: true }));
    const route = adminRoute(handler);
    const res = await route(req("POST", { host: "www.virsanghavi.com", origin: "https://evil.example" }), {});
    expect(res.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it("refuses everything when signed out, reads included", async () => {
    isAdmin.mockResolvedValueOnce(false);
    const handler = vi.fn(async () => ({ ok: true }));
    const res = await adminRoute(handler)(req("GET", { host: "www.virsanghavi.com" }), {});
    expect(res.status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });

  it("turns CMS errors into their status and message, and anything else into a 500 without a stack", async () => {
    const ok = { host: "www.virsanghavi.com", origin: "https://www.virsanghavi.com" };
    const conflict = await adminRoute(async () => {
      throw new CmsError(409, "changed since it was opened");
    })(req("POST", ok), {});
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ error: "changed since it was opened" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const boom = await adminRoute(async () => {
      throw new Error("boom");
    })(req("POST", ok), {});
    expect(boom.status).toBe(500);
    expect(JSON.stringify(await boom.json())).not.toMatch(/at .*\(/);
  });
});
