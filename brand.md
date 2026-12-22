# SetScape for Hevy: brand identity

Set up 17 Dec 2026. The look is Google's Material Design 3 with SetScape's own colour scheme, mark and voice. The Tableau app keeps its original look; this applies only to `product/public/`.

## Idea

**"The landscape of your sets."** Each set is a small rise in the ground, and over months your training draws a ridgeline. The brand is that one image, used plainly.

## Mark

One end of a barbell seen side-on, on a rounded teal tile: four plates rise left to right like a bar chart, the tallest in peach (the PR colour), then the collar. It reads as a bar chart and as a loaded bar, and holds up at favicon size. (20 Dec 2026: replaced the ridge-and-sun mark, whose sun read as a stray circle.)

- File: `public/brand/mark.svg` (48 × 48 grid, tile radius 13; bar 42 × 3 centred on y 24; plates 5 wide on a 6 grid at x 7–25, heights 10, 18, 26, 34, centred on the bar; collar 3 × 8 at x 31).
- Drawn in code by `brandMark()` in `public/app/app.js` and inline on the sign-in page. Its colours come from `--brand-tile`, `--brand-ridge` and `--brand-plate`, so it follows light and dark.
- Never Hevy's logo, and never put next to it as a pair (terms §11).

## Name and wordmark

- Always **SetScape for Hevy** in the brand bar and on the sign-in page: "SetScape" bold, "for Hevy" regular in the muted colour. "for Hevy" marks it as an independent add-on (terms §11); the line "not made or endorsed by Hevy" stays on every page.
- In running text after the first mention, "SetScape" alone is fine. One word, capital S twice.

## Colour

M3 tonal palettes made with Google's `material-color-utilities` (HCT colour space) from three seeds. The meanings are the ones from the original Training Explorer palette (design.md §3), so the charts keep their rules: colour means something, or it's grey.

| Role | Seed | Light | Dark | Meaning |
|---|---|---|---|---|
| Primary, "Ridge teal" | `#00838A` (hue of the original `#00afb9`) | `#00696F` | `#80D4DA` (UI), `#1DBDC6` (marks) | good, better, PR, selected |
| Tertiary, "Summit peach" | `#F4A261` | `#FFCAA4` (fills) | `#FFB780` | neutral, warm-ups; the top plate in the mark |
| Error, "Coral" | `#F07167` (the original coral) | `#E9685E` marks, `#A73732` text | `#E9685E` marks, `#FFB4AC` text | bad, worse, missed |
| Neutrals | teal at chroma 4–8 | page `#ECEEEE`, cards `#FFFFFF` | page `#101414`, cards `#1D2020` | structure |

Heat ramp (calendar, heatmap): light `#AEDDE0` → `#00A0A9` → `#004F54`; dark `#007A80` → `#00ACB5` → `#4EE0EA` (I-16, 20 Dec: the top step is strong cyan, not near-white, so it reads as "most", not "selected").

Contrast (WCAG, on cards): good text 6.5 light / 9.6 dark; bad text 6.5 / 9.7; muted text 9.4 / 9.6; good marks 6.5 / 7.2; bad marks 3.2 / 5.2. All tokens are in `public/brand.css`.

Teal is deliberately far from Hevy's own blue, so nothing suggests the app is Hevy's.

## Type

The platform's own sans (`system-ui`: Segoe UI Variable on Windows, SF Pro on Apple, Roboto on Android). No web font, because the app loads nothing from other origins. M3 type scale: display 45 on the sign-in hero, headline 36 for the page title, title 22 for chart titles, body 14–16, labels 12–14 at weight 500.

## Components

From the M3 kit: filter chips (date range, focus), a navigation-drawer-style tab row, elevated KPI cards, a tonal takeaway card with an insight icon, segmented buttons and switches, outlined cards on the Overview, a dialog for workout detail and a bottom sheet for tooltips on phones, a filled button for Connect, and the linear progress indicator. State layers: hover 8%, press 12%. Easing: M3 standard `cubic-bezier(0.2, 0, 0, 1)`.

## Voice

Second person and plain: "Your training, week by week", "Am I getting stronger?" (the user's own question). Short sentences, no hype, no fitness clichés. Numbers do the bragging.

## Landing page

The signed-out page (21 Dec 2026, I-132) is where the brand is loudest, still with the same tokens: a 72px headline with "landscape" in a teal-to-peach gradient, soft teal and peach glows, and the brand image drawn literally, a ridgeline of about 120 thin teal bars (one per "set") that grow in on load, the tallest in peach like the mark's top plate. The app itself is the hero picture: the Overview in a tilted browser window with the phone view in front. Screenshots are always of a sample lifter, captioned "Sample data from a fictional lifter", and re-taken with `node scripts/landing-shots.mjs` when the app's look changes (light and dark copies; phone-shaped crops for narrow screens). Voice stays plain: the page describes what you'll see, no hype. Buttons in a pair share one height (48px). Motion respects reduced-motion.

## Files

- `public/brand.css`: colour roles, type, every component override, the loading/error gate and the loading animation (the mark's barbell, its plates rising in turn, 22 Dec). Loaded **last**, after `app/styles.css` and `setscape.css`.
- `public/landing.css` + `public/js/landing.js`: the landing page (`#landing` in `index.html`) and the sample lifters dialog. Loaded after `brand.css`, scoped to `.lp`.
- `public/brand/shots/`: the landing page screenshots (sample data only).
- `public/brand/mark.svg`: the mark, also the favicon and the web-manifest icon.
- `public/brand/manifest.webmanifest`: name, colours and icon, so "Add to Home Screen" gives a proper icon and name.
