---
title: "Privacy"
heading: "Privacy"
description: "What this site collects: anonymous page counts with no cookies and no IP addresses, kept in a spreadsheet I run. A plain description of every third party involved."
updated: 2026-11-17
---

_Last updated: 17 November 2026._

This is a personal website. It has no accounts, no sign-up form, no newsletter, no shopping cart, and no advertising. The short version: I count page views without identifying anyone, and that is all.

## What I collect

Each time a page is shown, your browser sends my own server one small message: the page's path, the site that linked you here (just its domain), how long the page stayed open, and a random id for the tab that resets when you close it. The server adds the country from the request, a coarse device type (phone, tablet or desktop), and the browser and operating system family. It does **not** store your IP address or your user agent string.

To tell visitors apart within a day, the server hashes the day, the IP address and the user agent together with a secret. The result cannot be turned back into an address, and tomorrow the same person counts as someone new. Nothing is stored about you across days.

These rows go into a spreadsheet in my Google Drive that only I can read. There is no analytics vendor, no tracking pixel, no tag manager, and no A/B testing tool.

If your browser sends a Do Not Track or Global Privacy Control signal, the beacon never runs and nothing is counted.

## Cookies

This site sets no cookies for visitors.

Three small values live in your browser's own storage, which never leaves your device:

- `theme` and `themeSetTimestamp` — remembers whether you chose light or dark mode, and expires itself after 24 hours so the site can fall back to your system preference.
- `game_high_score` — your best score in the ASCII game behind the "Play" button.
- `vs_s` — the per-tab id described above, in session storage, gone when the tab closes.

You can clear them at any time from your browser's site-data settings, and the site will work exactly the same afterwards.

## Third parties that see your request

Serving a web page necessarily involves a few other companies. Here is the complete list:

- **Vercel** hosts this site. Like any web host, its servers process the IP address and user agent of each request in order to deliver a response, and it keeps operational logs. See [Vercel's privacy policy](https://vercel.com/legal/privacy-policy).
- **Google Fonts** serves the Atkinson Hyperlegible typeface. Your browser requests the font files from `fonts.googleapis.com` and `fonts.gstatic.com`, which means Google receives your IP address. See [Google's privacy policy](https://policies.google.com/privacy).
- **Google Sheets** stores the anonymous page counts described above. Your browser never talks to Google for this; my server writes the rows. See [Google's privacy policy](https://policies.google.com/privacy).
- **Tilt** (`data.tilt.vote`) provides the reaction widget at the bottom of blog posts. It loads on post pages only. If you do not interact with it, it still sees the request that loads its script.
- **GitHub contribution data** on the About page is fetched by this site's own server, not by your browser, so no third party sees your request for it.

Nothing else is loaded from another origin. There are no embedded videos, no comment platform, and no social widgets.

## Email and phone

If you email or call me, I obviously have whatever you sent. I keep correspondence in my mailbox, I do not add anyone to a mailing list, and I do not sell or share contact details with anyone.

## AI agents and crawlers

Automated clients are welcome here. `/robots.txt` allows every major AI crawler, `/llms.txt` describes the site, and every content page also serves a plain markdown representation over `Accept: text/markdown`. [/agents](/agents) documents all of it. Known crawlers and automated clients are not counted in the page statistics.

## Your rights

The page counts hold nothing that identifies you, so there is nothing to look up, correct, or delete. If you have emailed me and want that correspondence deleted, ask and I will delete it.

## Changes

If any of the above stops being true, I will update this page and change the date at the top.

## Questions

Email [{{site.email}}](mailto:{{site.email}}).
