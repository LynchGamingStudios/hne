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
const skipped = log.skipped || []; // releases already judged as nothing for players
const known = new Set([...log.entries.map(e => e.tag), ...skipped]);
const fresh = releases.filter(r => !known.has(r.tag_name)).reverse();
if (!fresh.length) { console.log("No new releases."); process.exit(0); }

const RULES = `You write devlog entries for the public website of High Noon Express, a multiplayer western train extraction shooter.
Audience: players and potential buyers. Voice: short, punchy, confident, a little outlaw swagger. Marketing, not engineering.
Write about what a player can now DO or FEEL. Never mention: code, netcode, servers, lag, PR or issue numbers, file or class names,
debug tools, tests, bug lists, performance numbers, prices, internal decisions, team members. If the release is only fixes or internal work,
write one line about the game feeling smoother and set "skip": false only if there is something a player would care about; otherwise "skip": true.
Return ONLY JSON: {"skip": boolean, "tr": {"t": "max 5 words", "d": "max 22 words"}, "en": {"t": "max 5 words", "d": "max 22 words"}}.
Turkish must be natural Turkish, not a translation of the English.`;

const LINE = { type: "object", properties: { t: { type: "string" }, d: { type: "string" } }, required: ["t", "d"], additionalProperties: false };
const SCHEMA = { type: "object", properties: { skip: { type: "boolean" }, tr: LINE, en: LINE }, required: ["skip", "tr", "en"], additionalProperties: false };

let added = 0;
for (const r of fresh) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      // Thinking is on by default and counts against max_tokens: leave room (400 cut a reply off mid-JSON).
      model, max_tokens: 4000, system: RULES,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: `Release: ${r.name || r.tag_name}\nNotes:\n${(r.body || "").slice(0, 6000)}` }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${await res.text()}`);
  const msg = await res.json();
  // A cut-off or declined reply is not written; the release is asked again on the next run.
  if (msg.stop_reason !== "end_turn") { console.log(`No answer for ${r.tag_name} (stop_reason ${msg.stop_reason}); next run tries again.`); continue; }
  const out = JSON.parse(msg.content.filter(c => c.type === "text").map(c => c.text).join(""));
  if (out.skip) { skipped.push(r.tag_name); console.log(`Skipped ${r.tag_name}`); continue; }
  added++;
  log.entries.unshift({ date: (r.published_at || r.created_at).slice(0, 10), tag: r.tag_name, tr: out.tr, en: out.en });
  console.log(`Added ${r.tag_name}: ${out.en.t}`);
}

// The file is written only when an entry was added (the workflow then opens a PR); skips found on the way are kept
// in the same PR. With nothing added nothing is written and no PR opens; a skipped release is asked again next run.
if (!added) { console.log("No new entries."); process.exit(0); }
log.entries = log.entries.slice(0, 12);
log.skipped = skipped.slice(-50);
// One entry per line, like the hand-written file, so the PR diff shows only the new lines.
const body = log.entries.map(e => "    " + JSON.stringify(e)).join(",\n");
await writeFile(file, `{\n  "entries": [\n${body}\n  ],\n  "skipped": ${JSON.stringify(log.skipped)}\n}\n`);
