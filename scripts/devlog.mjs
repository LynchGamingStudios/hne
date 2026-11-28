// Turns new HNE-Playtest releases into player-facing devlog entries (TR + EN).
// Runs in GitHub Actions. Needs: PLAYTEST_REPO (owner/name), ANTHROPIC_API_KEY.
// Writes data/devlog.json; the workflow then opens a PR so a human approves every entry.
import { readFile, writeFile } from "node:fs/promises";

const repo = process.env.PLAYTEST_REPO;
const apiKey = process.env.ANTHROPIC_API_KEY;
const model = process.env.DEVLOG_MODEL || "claude-sonnet-5-5";
const file = "data/devlog.json";

if (!repo) throw new Error("PLAYTEST_REPO is not set");
if (!apiKey) { console.log("ANTHROPIC_API_KEY is not set; skipping."); process.exit(0); }

const gh = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=10`, {
  headers: { Accept: "application/vnd.github+json", ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) },
});
if (!gh.ok) throw new Error(`GitHub API ${gh.status}`);
const releases = (await gh.json()).filter(r => !r.draft && !(r.body || "").includes("<!-- no-devlog -->"));

const log = JSON.parse(await readFile(file, "utf8"));
const known = new Set(log.entries.map(e => e.tag));
const fresh = releases.filter(r => !known.has(r.tag_name)).reverse();
if (!fresh.length) { console.log("No new releases."); process.exit(0); }

const RULES = `You write devlog entries for the public website of High Noon Express, a multiplayer western train extraction shooter.
Audience: players and potential buyers. Voice: short, punchy, confident, a little outlaw swagger. Marketing, not engineering.
Write about what a player can now DO or FEEL. Never mention: code, netcode, servers, lag, PR or issue numbers, file or class names,
debug tools, tests, bug lists, performance numbers, prices, internal decisions, team members. If the release is only fixes or internal work,
write one line about the game feeling smoother and set "skip": false only if there is something a player would care about; otherwise "skip": true.
Return ONLY JSON: {"skip": boolean, "tr": {"t": "max 5 words", "d": "max 22 words"}, "en": {"t": "max 5 words", "d": "max 22 words"}}.
Turkish must be natural Turkish, not a translation of the English.`;

for (const r of fresh) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model, max_tokens: 400, system: RULES,
      messages: [{ role: "user", content: `Release: ${r.name || r.tag_name}\nNotes:\n${(r.body || "").slice(0, 6000)}` }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${await res.text()}`);
  const text = (await res.json()).content.map(c => c.text || "").join("");
  const out = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  if (out.skip) { console.log(`Skipped ${r.tag_name}`); continue; }
  log.entries.unshift({ date: (r.published_at || r.created_at).slice(0, 10), tag: r.tag_name, tr: out.tr, en: out.en });
  console.log(`Added ${r.tag_name}: ${out.en.t}`);
}

log.entries = log.entries.slice(0, 12);
await writeFile(file, JSON.stringify(log, null, 2) + "\n");
