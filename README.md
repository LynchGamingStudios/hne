# High Noon Express — public site

Static site for High Noon Express by LynchGaming. No build step: `index.html` reads `data/roadmap.json` and `data/devlog.json` at load time.

```
index.html            page (TR + EN, language toggle)
data/roadmap.json     public roadmap items: status = done | now | next | later
data/devlog.json      devlog entries, newest first (auto-drafted, see below)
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

1. `scripts/devlog.mjs` reads the latest HNE-Playtest releases and skips any already in `data/devlog.json`.
2. For each new release it asks Claude to write a short TR + EN entry in a player-facing marketing voice. Technical details (netcode, PR numbers, debug, bugs, prices, team) are forbidden by the prompt; fix-only releases are skipped.
3. It opens a PR on `devlog/auto`. **Nothing is published until someone merges it**, so every entry gets a human read.
4. To keep a release out of the devlog entirely, put `<!-- no-devlog -->` in its release notes.

Setup: repo variable `PLAYTEST_REPO` = `owner/HNE-Playtest`, secret `ANTHROPIC_API_KEY`. Optional variable `DEVLOG_MODEL`. In repo settings, allow GitHub Actions to create pull requests.

## Rules for what goes public

- No security details (host trust, anti-cheat gaps, debug builds), prices, revenue or ownership.
- AI-assisted images and footage carry the "concept" label.
- No dates on the roadmap until the Steam page exists.
