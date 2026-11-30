// Turns new HNE-Playtest releases into player-facing devlog entries (TR + EN): at most one entry per day.
// Rules: docs/devlog-rules.md in the game repo. Runs in GitHub Actions; the workflow then opens a PR, so a person
// approves every entry before it is published.
// Needs PLAYTEST_REPO (owner/name) and ANTHROPIC_API_KEY. DEVLOG_DRY=1 plans without the API and writes nothing.
import { readFile, writeFile, mkdir } from "node:fs/promises";

const repo = process.env.PLAYTEST_REPO;
const apiKey = process.env.ANTHROPIC_API_KEY;
const model = process.env.DEVLOG_MODEL || "claude-sonnet-5-5";
const dry = process.env.DEVLOG_DRY === "1";
const LOG = "data/devlog.json";
const SKIP = "data/devlog-skipped.json";
const KEEP = 12;            // entries kept on the page
const ZONE = "Europe/Istanbul";

if (!repo) throw new Error("PLAYTEST_REPO is not set");
if (!apiKey && !dry) { console.log("ANTHROPIC_API_KEY is not set; skipping."); process.exit(0); }

const headers = { Accept: "application/vnd.github+json", ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) };
const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=30`, { headers });
if (!res.ok) throw new Error(`GitHub API ${res.status}`);
const releases = (await res.json()).filter(r => !r.draft && !(r.body || "").includes("<!-- no-devlog -->"));

const log = JSON.parse(await readFile(LOG, "utf8"));
let skipFile = { skipped: [] };
try { skipFile = JSON.parse(await readFile(SKIP, "utf8")); } catch { /* first run: no skip file yet */ }
// the skip list moved out of devlog.json into its own file (30 Nov 2026)
const skipped = new Set([...(skipFile.skipped || []), ...(log.skipped || [])]);
const done = new Set(log.entries.flatMap(e => e.tags || [e.tag]));

const day = r => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" })
  .format(new Date(r.published_at || r.created_at));

// the bullet lines under "## What's new" (package.ps1 writes them from the PRs' Player notes); the list ends at the
// first blank line after it, so the commit / size / SHA bullets below are never read as notes
function whatsNew(body) {
  const out = [];
  let inside = false, started = false;
  for (const raw of (body || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (/^#{1,6}\s/.test(line)) { inside = /^#{1,6}\s*what'?s new\b/i.test(line); started = false; continue; }
    if (!inside) continue;
    if (line.startsWith("- ")) { out.push(line.slice(2).trim()); started = true; }
    else if (!line && started) inside = false;
    else if (line && !line.startsWith("<!--")) inside = false;
  }
  return out.filter(Boolean);
}

const fresh = releases.filter(r => !done.has(r.tag_name) && !skipped.has(r.tag_name));
if (!fresh.length) { console.log("No new releases."); process.exit(0); }

const RULES = `You write devlog entries for the public website of High Noon Express, a multiplayer western train extraction shooter.
Audience: players and potential buyers. Voice: short, punchy, confident, a little outlaw swagger. Marketing, not engineering.
You get the player notes of one day's playtest builds. Write ONE entry about that day.
Include: new content, new mechanics, improvements players can feel. Merge the notes into one story; leave out what a player would not care about.
Never mention: PR or issue numbers, debug features or tools, balance numbers (damage, prices, timers, counts; write no digits at all),
network or byte figures, names of tools, engines, services or AI, how anything is built, prices, ownership or the team.
Each language: a title of at most 5 words and 2 to 4 short sentences. Turkish must be natural Turkish, not a translation of the English.
Return ONLY JSON: {"tr": {"t": "...", "d": "..."}, "en": {"t": "...", "d": "..."}}.`;

const LINE = { type: "object", properties: { t: { type: "string" }, d: { type: "string" } }, required: ["t", "d"], additionalProperties: false };
const SCHEMA = { type: "object", properties: { tr: LINE, en: LINE }, required: ["tr", "en"], additionalProperties: false };

// a deterministic net under the prompt: digits, # numbers and names that must not reach the page
const FORBIDDEN = /#\d|\d|\$|₺|\b(PR|TL|debug|server|sunucu|netcode|lag|byte|bytes|kb|mb|unity|fish-?net|steam|steamworks|claude|anthropic|openai|gpt|tripo|grok|suno|veo|blender|ai|yapay zeka)\b/i;
const bad = out => [out.tr.t, out.tr.d, out.en.t, out.en.d].some(s => FORBIDDEN.test(s || ""));

async function write(notes, hint) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      // Thinking is on by default and counts against max_tokens: leave room (400 cut a reply off mid-JSON).
      model, max_tokens: 4000, system: RULES,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: `Player notes of the day:\n${notes.map(n => "- " + n).join("\n")}${hint ? "\n\n" + hint : ""}` }],
    }),
  });
  if (!r.ok) throw new Error(`Anthropic API ${r.status}: ${await r.text()}`);
  const msg = await r.json();
  if (msg.stop_reason !== "end_turn") return null;   // cut off or declined: asked again on the next run
  return JSON.parse(msg.content.filter(c => c.type === "text").map(c => c.text).join(""));
}

async function screenshot(dayReleases, date) {
  for (const r of [...dayReleases].reverse()) {   // the newest release of the day that has one
    const a = (r.assets || []).find(x => /^devlog\.(png|jpe?g)$/i.test(x.name));
    if (!a) continue;
    const ext = a.name.split(".").pop().toLowerCase();
    const path = `media/devlog/${date}.${ext}`;
    if (!dry) {
      const f = await fetch(a.browser_download_url);
      if (!f.ok) { console.log(`Screenshot of ${r.tag_name} not downloaded (${f.status}); entry without it.`); return null; }
      await mkdir("media/devlog", { recursive: true });
      await writeFile(path, Buffer.from(await f.arrayBuffer()));
    }
    return { img: path, concept: (r.body || "").includes("<!-- devlog-concept -->") };
  }
  return null;
}

const newSkips = [];
let changed = false;
const days = [...new Set(fresh.map(day))].sort();
for (const date of days) {
  // every release of that day, the ones already in an entry too: a day's releases make one entry
  const dayReleases = releases.filter(r => day(r) === date && !skipped.has(r.tag_name))
    .sort((a, b) => new Date(a.published_at || a.created_at) - new Date(b.published_at || b.created_at));
  const notes = dayReleases.flatMap(r => whatsNew(r.body));
  const freshOfDay = fresh.filter(r => day(r) === date);
  if (!notes.length) {
    for (const r of freshOfDay) { skipped.add(r.tag_name); newSkips.push(r.tag_name); }
    console.log(`Skipped ${date}: no player notes (${freshOfDay.map(r => r.tag_name).join(", ")})`);
    continue;
  }
  const shot = await screenshot(dayReleases, date);
  if (dry) {
    console.log(`Would write ${date} from ${dayReleases.map(r => r.tag_name).join(", ")}: ${notes.length} note(s)${shot ? `, picture ${shot.img}${shot.concept ? " (concept)" : ""}` : ""}`);
    continue;
  }
  let out = await write(notes);
  if (out && bad(out)) out = await write(notes, "Your last answer had digits or a forbidden name in it. Write it again without any digits and without those names.");
  if (!out || bad(out)) { console.log(`No usable answer for ${date}; the next run tries again.`); continue; }
  const entry = { date, tag: dayReleases[dayReleases.length - 1].tag_name, tags: dayReleases.map(r => r.tag_name), tr: out.tr, en: out.en };
  if (shot) { entry.img = shot.img; if (shot.concept) entry.concept = true; }
  const at = log.entries.findIndex(e => e.date === date && (e.tags || [e.tag]).some(t => entry.tags.includes(t)));
  if (at >= 0) log.entries[at] = entry; else log.entries.push(entry);
  changed = true;
  console.log(`Entry ${date}: ${out.en.t}`);
}

if (dry) process.exit(0);
// the skip file is always written when it gains a release (or still lacks the ones devlog.json used to hold)
const allSkips = [...skipped];
if (newSkips.length || allSkips.length !== (skipFile.skipped || []).length) {
  await writeFile(SKIP, JSON.stringify({ skipped: allSkips.slice(-200) }, null, 2) + "\n");
}
if (!changed) { console.log("No new entries."); process.exit(0); }
log.entries.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
log.entries = log.entries.slice(0, KEEP);
// one entry per line, like the hand-written file, so the PR diff shows only the new lines
const body = log.entries.map(e => "    " + JSON.stringify(e)).join(",\n");
await writeFile(LOG, `{\n  "entries": [\n${body}\n  ]\n}\n`);
