# SetScape for Hevy

**See every set you've logged in Hevy as one picture.** SetScape charts your own Hevy workouts so you can answer five questions about your training: am I getting stronger, am I consistent, is my training balanced, how hard am I working, and do I train in a set order?

- **Live:** https://setscape.app
- **Try it without an account:** https://setscape.app/?demo (five fictional lifters, made up in your browser)
- **How each number is worked out:** https://setscape.app/numbers.html
- **Privacy:** https://setscape.app/privacy

SetScape is an independent add-on for Hevy, **not made or endorsed by Hevy**. It's an entry in Hevy Labs.

## How it works

1. You connect with Hevy's OAuth and allow three read-only permissions: workouts, exercises and profile (for your units).
2. A small Cloudflare Worker (`server/`) swaps the sign-in code for tokens and keeps them in an encrypted, HttpOnly cookie. That's all the server does: it stores nothing, and its logs are off.
3. Your browser calls Hevy's API directly with a short-lived token, and every chart is worked out in your browser (`public/js/pipeline.js`, `public/app/app.js`). Your workouts never pass through our server.
4. A copy is cached in your browser so return visits only fetch what changed. Signing out deletes it.

No analytics, trackers, ads or AI services, and nothing loads from other sites. The charts are hand-built SVG with no chart library. [`compliance.md`](compliance.md) checks the app against Hevy's developer terms, rule by rule.

## Layout

- `public/`: the site. `index.html` (landing page and app), `app/` (the charts), `js/` (sign-in, sync, cache, settings, the data pipeline and the demo data), `privacy.html`, `numbers.html`.
- `server/`: the Cloudflare Worker for sign-in.
- `test/`: `npm test` (Node's built-in test runner).
- `brand.md`: the look (Material Design 3 in SetScape's own colours).

## Licence

No licence: the code is published so it can be read and reviewed. All rights reserved. Please ask before reusing it.

This repo is a copy, published from where SetScape is developed, so its history is one commit per publish.
