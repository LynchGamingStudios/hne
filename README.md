# High Noon Express — public site

Static site for High Noon Express by LynchGaming. No build step: `index.html` reads `data/roadmap.json` and `data/devlog.json` at load time.

```
index.html            page (TR + EN, language toggle)
data/roadmap.json     public roadmap items: status = done | now | next | later
data/devlog.json      devlog entries, newest first (auto-drafted, see below)
data/devlog-skipped.json  releases the devlog bot skipped (no player notes)
scripts/devlog.mjs    release notes -> marketing devlog entries
media/                screenshots and concept art
.github/workflows/    GitHub Pages deploy + devlog drafts
```

Preview locally with any static server (opening the file directly blocks `fetch`):

```
python3 -m http.server 8000
```

## Hosting

| | A. GitHub Pages | B. Cloudflare Pages / Netlify |
|---|---|---|
| Where the site repo lives | New public repo next to HNE-Developer and HNE-Playtest | Stays on GitHub; the host pulls it |
| Fed from HNE-Developer | Same platform: a workflow pushes JSON with a token | Same as A |
| Custom domain + HTTPS | Yes, free | Yes, free |
| Extra accounts | None | Cloudflare or Netlify account |
| Recommendation | Default choice | If we later want previews per branch or edge features |

## Feeding the site from the game repo (step 2)

Step 1 is editing `data/*.json` here by hand. Step 2 makes HNE-Developer the single source:

1. Add `docs/roadmap.yml` to HNE-Developer. Each item has `id`, `status`, `milestone`, `public: true|false`, and public `tr` / `en` title + one-line description. Internal-only fields (owner, risks, prices) never leave the private repo.
2. A workflow in HNE-Developer runs on push to `main` when `docs/roadmap.yml` changes, keeps only `public: true` items, writes `data/roadmap.json`, and pushes it to this repo with a fine-grained token scoped to this repo only.
## Devlog automation (already included)

`.github/workflows/devlog.yml` runs every 6 hours, on demand, or when HNE-Playtest sends a `playtest-released` dispatch.
**The rules for what an entry may say live in `docs/devlog-rules.md` of the game repo**; the prompt in
`scripts/devlog.mjs` follows them.

1. `scripts/devlog.mjs` reads the HNE-Playtest releases not yet in `data/devlog.json` or `data/devlog-skipped.json`.
2. It groups them by day (Istanbul time): **at most one entry per day**, releases of the same day merged into it. The
   input is each release's "What's new" list (the PRs' `Player note:` lines). A day with no note at all is skipped, and
   every skipped release goes into `data/devlog-skipped.json`.
3. The entry: TR + EN title and 2–4 sentences, marketing tone; never PR numbers, debug features, balance numbers,
   network figures, tool or AI names, know-how, prices or ownership (checked again in code: no digits, no such names).
   A release asset `devlog.png`/`devlog.jpg` becomes the entry's picture (`media/devlog/`); with
   `<!-- devlog-concept -->` in the notes it carries the "concept" label.
4. It opens a PR on `devlog/auto`. **Nothing is published until someone merges it**, so every entry gets a human read.
5. To keep a release out of the devlog entirely, put `<!-- no-devlog -->` in its release notes.
6. `DEVLOG_DRY=1` plans the run without the API and writes nothing (a local check).

Setup: repo variable `PLAYTEST_REPO` = `owner/HNE-Playtest`, secret `ANTHROPIC_API_KEY`. Optional variable `DEVLOG_MODEL`. In repo settings, allow GitHub Actions to create pull requests.

## Rules for what goes public

- No security details (host trust, anti-cheat gaps, debug builds), prices, revenue or ownership.
- AI-assisted images and footage carry the "concept" label.
- No dates on the roadmap until the Steam page exists.
