# How to Create a New Blog Post

## The easy way: /admin

Sign in at https://www.virsanghavi.com/admin and use **Posts → New post**.
Write in markdown with the formatting bar, paste or drop images straight
into the text (they are resized in the browser), add a hero image, then:

- **Save draft** keeps it private. Drafts live in the private repository
  `VirSanghavi/virsanghavi-drafts`, never in this public one, so nobody can
  read them on GitHub.
- **Publish** moves the post and its images into this repository as one
  commit. Vercel deploys it and the editor says "Live on the site now" when
  it is, or that the build failed and the site still shows the old version.
- **Archive** hides a post from every list, feed and search engine but keeps
  its URL working, so links people shared do not break.
- **Unpublish** moves it back to a private draft. **Delete** removes it.
- Changing a published post's URL adds a permanent redirect from the old one.

The same admin edits the About, Contact, Privacy and Agents pages (Pages),
your name, links, photos and résumé (Settings), and every uploaded image
(Images). Everything it saves is an ordinary commit, so history and undo
are `git log` and `git revert`.

## By hand

Adding a post is one file. No code, no build step to remember.

### Step 1: Write the post
1. Go to `content/blog/`.
2. Create a file named after the URL you want, e.g. `my-new-post.md`.
   The file name becomes the URL: `/posts/my-new-post`.
3. Start the file with the frontmatter block:

```markdown
---
title: "My New Post"
pubDatetime: 2026-09-01
description: "One sentence that shows up on the home page and in search."
readingTime: 4
---

Write the post here in normal Markdown.

## A section heading

- bullets
- **bold**, *italics*, [links](https://example.com), `code`
```

- **title** — shown as the page's H1 and in the browser tab.
- **pubDatetime** — `YYYY-MM-DD`. This exact day is what the site displays.
- **description** — the summary on the home page, in the RSS feed, and in link previews.
- **readingTime** — minutes, a whole number.
- **image** and **imageAlt** (optional, always together) — a hero picture shown
  above the body and used as the top of the post's share cards. `image` is a
  site-relative path under `public/`, e.g. `/the-future-is-ours-to-build.jpg`
  (a JPEG around 1400 wide is plenty for the column); `imageAlt` says what it
  shows. Put the file in `public/` next to the other post assets.
- **video** and **poster** (optional, always together) — site-relative paths
  under `public/`, e.g. `/antifailure-launch.mp4` and
  `/antifailure-launch-poster.jpg`. The video renders above the body with
  controls, no autoplay, and the poster as its first frame; the poster is also
  the link-preview image for that post. Keep the file well under 20 MB (an
  H.264 MP4 at 1600 wide is plenty for the column).
- **status** (optional) — `published` (the default when left out), `draft`
  (a 404 everywhere; prefer the admin, which keeps drafts private), or
  `archived` (URL works, listed nowhere, not indexed).
- **image** and **imageAlt** are described below.
- **tiltDebateId** (optional) — the UUID of a Tilt debate to pin under the
  post. Leave it out and the embed writes its own proposition from the page
  the first time anyone opens it, then keeps it forever; if its generation
  fails it keeps the page title, which nobody can agree or disagree with. To
  choose the statement yourself, create the debate on Tilt first (manual
  mode, with the claim as the title) and put its id here.

Every post gets two share cards generated from its frontmatter, nothing to
make by hand: `/posts/<slug>/og.png` (1200x630, the link preview on X,
LinkedIn, iMessage, Slack, and the Instagram link sticker) and
`/posts/<slug>/story.png` (1080x1920, the Instagram / TikTok story frame the
"Story" button on the post hands to the phone's share sheet). Open both after
`npm run dev` to see what a share of the post will look like.

Do not add a `# Heading` for the title; the title comes from the frontmatter.
Any `#` heading inside the body is rendered as an H2 so the page keeps one H1.

### Step 2: Look at it
```bash
npm run dev
```
Open http://localhost:3000. The post appears on the home page, in `/posts`,
in search, in `/feed.xml`, in `/sitemap.xml`, and in `/llms.txt` automatically —
all of those read from `content/blog/` directly, so nothing needs regenerating.

### Step 3: Publish
```bash
npm test          # unit tests
git add content/blog/my-new-post.md
git commit -m "Add post: my new post"
git push
```

Pushing to `main` deploys to https://www.virsanghavi.com via Vercel.
After the deploy finishes, you can sanity-check the whole site with:

```bash
BASE_URL=https://www.virsanghavi.com node tests/e2e/run.mjs
```

### Removing a post
Delete its `.md` file and push. Nothing else references it.
