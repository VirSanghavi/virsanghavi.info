import { readFileSync } from "node:fs";
import matter from "gray-matter";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeGitHub, fakeHub } from "./helpers/fake-github";

vi.mock("server-only", () => ({}));

const { isWritable, slugify, fileSlug, sniffImage } = await import("@/lib/cms/paths");
const cms = await import("@/lib/cms/content");
const { ConflictError, CmsError, deployState } = await import("@/lib/cms/github");
const { toIsoDate, toPostImage, toPostStatus, toPostVideo, toTiltDebateId } = await import("@/lib/posts");

const R = "virsanghavi.info/";
const local = (p: string) => readFileSync(p);
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");

function seed() {
  return new FakeGitHub({
    [`${R}content/site.json`]: local("content/site.json"),
    [`${R}content/redirects.json`]: local("content/redirects.json"),
    [`${R}content/pages/about.md`]: local("content/pages/about.md"),
    [`${R}content/pages/contact.md`]: local("content/pages/contact.md"),
    [`${R}content/pages/privacy.md`]: local("content/pages/privacy.md"),
    [`${R}content/pages/agents.md`]: local("content/pages/agents.md"),
    [`${R}content/blog/shipping-fast.md`]: local("content/blog/shipping-fast.md"),
    [`${R}content/blog/the-future-is-ours-to-build.md`]: local("content/blog/the-future-is-ours-to-build.md"),
    [`${R}content/blog/launching-antifailure.md`]: local("content/blog/launching-antifailure.md"),
    [`${R}public/vir3.png`]: PNG,
    [`${R}public/IMG_2235.jpeg`]: PNG,
    [`${R}public/the-future-is-ours-to-build.jpg`]: PNG,
    [`${R}public/antifailure-launch-poster.jpg`]: PNG,
    [`${R}public/Vir-Sanghavi-Resume.pdf`]: Buffer.from("%PDF-1.4 old"),
    [`${R}lib/site.ts`]: "export const site = {};",
    "README.md": "repo root file",
  });
}

let gh: FakeGitHub;
let drafts: FakeGitHub;
/** The post on the public site repo. */
const post = (slug: string) => gh.file(`${R}content/blog/${slug}.md`);
/** The post in the private drafts repo. */
const draft = (slug: string) => drafts.file(`content/blog/${slug}.md`);
const shaOf = (path: string) => gh.commits.get(gh.head)!.tree.get(`${R}${path}`)!;
const draftSha = (path: string) => drafts.commits.get(drafts.head)!.tree.get(path)!;

beforeEach(() => {
  gh = seed();
  drafts = new FakeGitHub({ "README.md": "drafts" });
  vi.stubGlobal("fetch", fakeHub({ "VirSanghavi/virsanghavi.info": gh, "VirSanghavi/virsanghavi-drafts": drafts }));
  vi.stubEnv("GITHUB_CMS_TOKEN", "test-token");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const newPost = (over: Partial<Parameters<typeof cms.savePost>[0]> = {}) => ({
  originalSlug: null,
  sha: null,
  slug: "hello-world",
  title: "Hello, world",
  date: "2026-12-10",
  description: "A first post written in the admin.",
  readingTime: 2,
  status: "draft" as const,
  body: "## Hi\n\nThis is **bold**.",
  ...over,
});

describe("what the CMS may write", () => {
  it("allows content and uploads, never code, config or anything outside the app", () => {
    for (const ok of ["content/blog/a-post.md", "content/pages/about.md", "content/site.json", "content/redirects.json", "public/Vir-Sanghavi-Resume.pdf", "public/uploads/2026/cat-0123abcd.jpg"]) {
      expect(isWritable(ok), ok).toBe(true);
    }
    for (const no of [
      "lib/site.ts",
      "package.json",
      "next.config.ts",
      "content/blog/../lib/x.md",
      "content/blog/Bad_Slug.md",
      "content/pages/home.md",
      "public/uploads/2026/x-0123abcd.svg",
      "public/uploads/2026/x.jpg",
      "public/vir3.png",
      "../README.md",
      ".github/workflows/x.yml",
    ]) {
      expect(isWritable(no), no).toBe(false);
    }
  });

  it("makes safe slugs and recognises images by their bytes, not their names", () => {
    expect(slugify("The Future Is Ours to Build")).toBe("the-future-is-ours-to-build");
    expect(slugify("Don’t Panic: 2026!")).toBe("dont-panic-2026");
    expect(slugify("¿¿")).toBe("untitled");
    expect(fileSlug("My Photo (2).PNG")).toBe("my-photo-2");
    expect(sniffImage(PNG)).toBe("png");
    expect(sniffImage(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
  });
});

describe("posts", () => {
  it("lists every post with its status and where it lives, newest first", async () => {
    await cms.savePost(newPost({ date: "2027-01-01" }));
    const list = await cms.listPosts();
    expect(list.map((p) => [p.slug, p.status, p.location])).toEqual([
      ["hello-world", "draft", "drafts"],
      ["the-future-is-ours-to-build", "published", "site"],
      ["launching-antifailure", "published", "site"],
      ["shipping-fast", "published", "site"],
    ]);
  });

  it("keeps a new draft out of the public repository entirely, as one private commit", async () => {
    const siteHead = gh.head;
    const r = await cms.savePost(newPost());
    expect(gh.head).toBe(siteHead);
    expect(post("hello-world")).toBeNull();
    expect(r).toMatchObject({ commitSha: null, location: "drafts", slug: "hello-world" });
    expect(drafts.commits.get(drafts.head)!.message).toBe("CMS: Draft post “Hello, world”");
    const { data, content } = matter(draft("hello-world")!);
    expect(data).toMatchObject({ title: "Hello, world", description: "A first post written in the admin.", readingTime: 2, status: "draft" });
    expect(toPostStatus(data)).toBe("draft");
    expect(content.trim()).toBe("## Hi\n\nThis is **bold**.");
  });

  it("publishes a draft by moving it, and its images, into the site in one commit, then removing the private copy", async () => {
    const upload = { name: "Rocket.png", dataBase64: PNG.toString("base64") };
    const img = cms.prepareImage(upload, new Date("2026-12-10T00:00:00Z")).publicPath;
    await cms.savePost(newPost({ body: `![A rocket](${img})`, uploads: [upload] }), new Date("2026-12-10T00:00:00Z"));
    expect(drafts.file(`public${img}`)).not.toBeNull();
    expect(gh.file(`${R}public${img}`)).toBeNull();

    const r = await cms.setPostStatus("hello-world", draftSha("content/blog/hello-world.md"), "published");
    expect(r).toMatchObject({ location: "site" });
    expect(r.commitSha).toBe(gh.head);
    expect(gh.commits.get(gh.head)!.message).toBe("CMS: Publish post “Hello, world”");
    expect(post("hello-world")).toContain("Hello, world");
    expect(matter(post("hello-world")!).data).not.toHaveProperty("status");
    expect(gh.file(`${R}public${img}`)).not.toBeNull();
    expect(draft("hello-world")).toBeNull();
  });

  it("unpublishes by moving the post back to the private store; the site commit is the removal", async () => {
    const r = await cms.setPostStatus("shipping-fast", shaOf("content/blog/shipping-fast.md"), "draft");
    expect(post("shipping-fast")).toBeNull();
    expect(draft("shipping-fast")).toContain("Shipping Fast");
    expect(r.commitSha).toBe(gh.head);
    expect(gh.commits.get(gh.head)!.message).toContain("Unpublished");
  });

  it("shows the site copy when a move was interrupted halfway", async () => {
    drafts.push("content/blog/shipping-fast.md", "---\ntitle: stale\npubDatetime: 2020-01-01\ndescription: x\n---\nold");
    const rows = (await cms.listPosts()).filter((p) => p.slug === "shipping-fast");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ location: "site", status: "published" });
  });

  it("refuses to create over an existing post, in either store", async () => {
    await expect(cms.savePost(newPost({ slug: "shipping-fast" }))).rejects.toThrow(/already uses \/posts\/shipping-fast/);
    await cms.savePost(newPost());
    await expect(cms.savePost(newPost({ status: "published" }))).rejects.toThrow(/already uses \/posts\/hello-world/);
  });

  it("refuses an edit made against an old version, and changes nothing", async () => {
    const doc = (await cms.getPostDoc("shipping-fast"))!;
    gh.push(`${R}content/blog/shipping-fast.md`, post("shipping-fast")!.replace("Speed", "Pace"));
    const head = gh.head;
    await expect(cms.savePost({ ...doc, originalSlug: "shipping-fast", sha: doc.sha, title: "Mine" })).rejects.toBeInstanceOf(ConflictError);
    expect(gh.head).toBe(head);
  });

  it("re-reads instead of crying conflict when GitHub serves a stale branch for a moment", async () => {
    const doc = (await cms.getPostDoc("shipping-fast"))!;
    // The next two branch reads return the previous head, as GitHub can right after a push.
    const realHead = gh.head;
    gh.push("README.md", "newer head");
    const newer = gh.head;
    let stale = 2;
    const original = gh.fetch;
    gh.fetch = async (input, init) => {
      if (stale > 0 && /\/git\/ref\/heads\/main$/.test(new URL(String(input)).pathname)) {
        stale--;
        gh.head = realHead;
        const res = await original(input, init);
        gh.head = newer;
        return res;
      }
      return original(input, init);
    };
    vi.stubGlobal("fetch", fakeHub({ "VirSanghavi/virsanghavi.info": gh, "VirSanghavi/virsanghavi-drafts": drafts }));
    // The stale reads still show the right sha for this file, so this is about not failing; now make the file differ.
    await expect(cms.savePost({ ...doc, originalSlug: doc.slug, sha: doc.sha, title: "Fine" })).resolves.toMatchObject({ location: "site" });
    expect(gh.file("README.md")).toBe("newer head");
  });

  it("rebuilds on the new head when the branch moves during the save, keeping both changes", async () => {
    gh.beforeRefUpdate = () => gh.push("README.md", "changed elsewhere");
    await cms.savePost(newPost({ status: "published" }));
    expect(gh.file("README.md")).toBe("changed elsewhere");
    expect(post("hello-world")).toContain("Hello, world");
  });

  it("keeps fields the editor does not manage (video, poster) when editing a hand-written post", async () => {
    const doc = (await cms.getPostDoc("launching-antifailure"))!;
    await cms.savePost({ ...doc, originalSlug: doc.slug, sha: doc.sha, title: "Launching Antifailure!" });
    const { data } = matter(post("launching-antifailure")!);
    expect(data.title).toBe("Launching Antifailure!");
    expect(toPostVideo(data)).toEqual({ src: "/antifailure-launch.mp4", poster: "/antifailure-launch-poster.jpg" });
    expect(toTiltDebateId(data)).toBe("bd8a6b15-db40-44de-ba34-028968b1fa03");
    expect(data).not.toHaveProperty("status");
  });

  it("leaves an untouched hand-written post semantically identical when saved", async () => {
    const before = matter(post("the-future-is-ours-to-build")!);
    const doc = (await cms.getPostDoc("the-future-is-ours-to-build"))!;
    await cms.savePost({ ...doc, originalSlug: doc.slug, sha: doc.sha });
    const after = matter(post("the-future-is-ours-to-build")!);
    expect({ ...after.data, pubDatetime: String(after.data.pubDatetime) }).toEqual({ ...before.data, pubDatetime: String(before.data.pubDatetime) });
    expect(after.content.trim()).toBe(before.content.trim());
  });

  it("renames a published post and redirects the old URL, collapsing earlier redirects", async () => {
    const doc = (await cms.getPostDoc("the-future-is-ours-to-build"))!;
    await cms.savePost({ ...doc, originalSlug: doc.slug, sha: doc.sha, slug: "the-future" });
    expect(post("the-future-is-ours-to-build")).toBeNull();
    expect(post("the-future")).toContain("The Future Is Ours to Build");
    expect(JSON.parse(gh.file(`${R}content/redirects.json`)!)).toEqual([
      { from: "we-were-promised-the-future", to: "the-future" },
      { from: "the-future-is-ours-to-build", to: "the-future" },
    ]);
  });

  it("renames a draft privately, with no redirect and no site commit", async () => {
    await cms.savePost(newPost());
    const doc = (await cms.getPostDoc("hello-world"))!;
    const siteHead = gh.head;
    const r = await cms.savePost({ ...doc, originalSlug: doc.slug, sha: doc.sha, slug: "hello-again" });
    expect(gh.head).toBe(siteHead);
    expect(r.commitSha).toBeNull();
    expect(draft("hello-world")).toBeNull();
    expect(draft("hello-again")).toContain("Hello, world");
  });

  it("archives on the site (the URL keeps working), then deletes in one commit", async () => {
    await cms.setPostStatus("shipping-fast", shaOf("content/blog/shipping-fast.md"), "archived");
    expect(toPostStatus(matter(post("shipping-fast")!).data)).toBe("archived");
    expect(gh.commits.get(gh.head)!.message).toBe("CMS: Archive post “Shipping Fast and Staying Focused”");
    await cms.deletePost("shipping-fast", shaOf("content/blog/shipping-fast.md"));
    expect(post("shipping-fast")).toBeNull();
    expect(gh.commits.get(gh.head)!.message).toBe("CMS: Delete post “Shipping Fast and Staying Focused”");
  });

  it("deletes a draft privately", async () => {
    await cms.savePost(newPost());
    const siteHead = gh.head;
    const r = await cms.deletePost("hello-world", draftSha("content/blog/hello-world.md"));
    expect(r.commitSha).toBeNull();
    expect(draft("hello-world")).toBeNull();
    expect(gh.head).toBe(siteHead);
  });

  it("stores pasted images content-addressed in the same commit, and refuses posts that point at missing images", async () => {
    const upload = { name: "Rocket Launch.png", dataBase64: PNG.toString("base64") };
    const path = cms.prepareImage(upload, new Date("2026-12-10T00:00:00Z")).publicPath;
    expect(path).toMatch(/^\/uploads\/2026\/rocket-launch-[0-9a-f]{8}\.png$/);
    await expect(cms.savePost(newPost({ body: `![A rocket](${path})` }))).rejects.toThrow(/not uploaded/);
    await cms.savePost(newPost({ status: "published", body: `![A rocket](${path})`, image: path, imageAlt: "A rocket", uploads: [upload] }), new Date("2026-12-10T00:00:00Z"));
    expect(gh.file(`${R}public${path}`)).not.toBeNull();
    expect(toPostImage(matter(post("hello-world")!).data)).toEqual({ src: path, alt: "A rocket" });
  });

  it("refuses anything that is not an image, a hero without a description, and bad fields", async () => {
    await expect(cms.savePost(newPost({ uploads: [{ name: "x.png", dataBase64: Buffer.from("<svg/>").toString("base64") }] }))).rejects.toThrow(/not a JPEG, PNG, WebP or GIF/);
    await expect(cms.savePost(newPost({ image: "/vir3.png" }))).rejects.toThrow(/Describe the hero image/);
    await expect(cms.savePost(newPost({ tiltDebateId: "nope\nstatus: published" }))).rejects.toThrow(/single line|UUID/);
    await expect(cms.savePost(newPost({ title: "Two\nlines" }))).rejects.toThrow(/single line/);
    await expect(cms.savePost(newPost({ slug: "Bad Slug" }))).rejects.toThrow(/lowercase/);
    await expect(cms.savePost(newPost({ date: "2026-02-30" }))).rejects.toThrow(/not a real date/);
  });

  it("serves an uploaded image from whichever store has it, and nothing outside uploads", async () => {
    const upload = { name: "a.png", dataBase64: PNG.toString("base64") };
    const p = cms.prepareImage(upload).publicPath;
    await cms.savePost(newPost({ body: `![a](${p})`, uploads: [upload] }));
    expect((await cms.readUpload(p))?.bytes.equals(PNG)).toBe(true);
    expect(await cms.readUpload("/vir3.png")).toBeNull();
    expect(await cms.readUpload("/uploads/2026/../../lib/site.ts")).toBeNull();
  });
});

describe("pages, settings and files", () => {
  it("saves a page with its tokens intact and today's date, and refuses unknown tokens", async () => {
    const doc = (await cms.getPageDoc("contact"))!;
    expect(doc.body).toContain("{{site.email}}");
    await expect(cms.savePage("contact", { ...doc, body: `${doc.body}\n\n{{site.nope}}` }, doc.sha)).rejects.toThrow(/Unknown token \{\{site\.nope\}\}/);
    await cms.savePage("contact", { ...doc, body: doc.body.replace("The fastest way", "The quickest way") }, doc.sha, undefined, new Date("2026-12-10T00:00:00Z"));
    const saved = matter(gh.file(`${R}content/pages/contact.md`)!);
    expect(toIsoDate(saved.data.updated)).toBe("2026-12-10");
    expect(saved.content).toContain("The quickest way");
    expect(saved.content).toContain("[{{site.email}}](mailto:{{site.email}})");
  });

  it("validates settings and only accepts images that exist", async () => {
    const { settings, sha } = await cms.getSettings();
    await expect(cms.saveSettings({ ...settings, email: "not-an-email" }, sha)).rejects.toThrow(/not an email/);
    await expect(cms.saveSettings({ ...settings, calUrl: "http://cal.com/x" }, sha)).rejects.toThrow(/https/);
    await expect(cms.saveSettings({ ...settings, avatar: "/missing.png" }, sha)).rejects.toThrow(/not an image on the site/);
    await cms.saveSettings({ ...settings, tagline: "New tagline", xHandle: "@virsanghavi" }, sha);
    expect(JSON.parse(gh.file(`${R}content/site.json`)!)).toMatchObject({ tagline: "New tagline", xHandle: "virsanghavi", resumePath: "/Vir-Sanghavi-Resume.pdf" });
  });

  it("replaces the résumé only with a real PDF", async () => {
    const { sha } = await cms.getResumeInfo();
    await expect(cms.uploadResume(PNG.toString("base64"), sha)).rejects.toThrow(/must be a PDF/);
    await cms.uploadResume(Buffer.from("%PDF-1.7 new").toString("base64"), sha);
    expect(gh.file(`${R}public/Vir-Sanghavi-Resume.pdf`)).toBe("%PDF-1.7 new");
  });

  it("refuses to delete an image a post still uses", async () => {
    const upload = { name: "a.png", dataBase64: PNG.toString("base64") };
    const { paths } = await cms.uploadImages([upload]);
    await cms.savePost(newPost({ body: `![a](${paths[0]})` }));
    const sha = shaOf(`public${paths[0]}`);
    await expect(cms.deleteUpload(paths[0], sha)).rejects.toThrow(/Still used by the draft hello-world\.md/);
  });

  it("is a clear 503, not a crash, when no token is configured", async () => {
    vi.stubEnv("GITHUB_CMS_TOKEN", "");
    await expect(cms.listPosts()).rejects.toMatchObject({ status: 503 });
    expect(new CmsError(503, "x")).toBeInstanceOf(Error);
  });

  it("reads deploy state from the status Vercel posts to GitHub", async () => {
    const cfg = { token: "t", repo: "VirSanghavi/virsanghavi.info", branch: "main" };
    gh.statuses.set("abc", [{ context: "Vercel", state: "pending", target_url: "https://v", description: "Building" }]);
    expect(await deployState(cfg, "abc")).toEqual({ state: "building", url: "https://v", description: "Building" });
    gh.statuses.set("abc", [{ context: "Vercel", state: "success", target_url: "https://v", description: "Ready" }]);
    expect((await deployState(cfg, "abc")).state).toBe("ready");
    gh.statuses.set("abc", [{ context: "Vercel", state: "failure", target_url: null, description: "Error" }]);
    expect((await deployState(cfg, "abc")).state).toBe("failed");
    expect((await deployState(cfg, "none")).state).toBe("pending");
  });
});
