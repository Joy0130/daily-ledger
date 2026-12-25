---
name: verify
description: How to run and drive the daily-ledger web app in a real browser to verify a change.
---

Static page, no build step.

1. Copy only `index.html app.js styles.css` to a temp dir (never serve the repo root: it holds `.env`).
2. In a separate temp dir: `npm init -y && npm i playwright@1.57.0` (matches the cached `chromium-1200`).
3. Serve the copy on `127.0.0.1` with a random port, or open it via `file://`. A fresh browser context gives an empty ledger.
4. Block or mock `https://api.github.com/**` so no real Gist is touched.

Seed data through the form, or set localStorage key `daily-ledger-v1` to `{transactions, categories}`.

Flows worth driving: add / edit / delete + undo, search and filters, category manage mode,
dashboard clicks (category row, trend month), JSON import (uses `confirm()`), 375px wide view with large amounts.

Gotcha: toasts disappear after 2.8 s (5 s with undo), so read them right away.
