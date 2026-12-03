// One-off: rename a project's Bandcamp tasks, subtasks included, from the page title "Album | Artist" (or "Album | Artist | Label") to "Artist - Album". Only the name
// changes, only on tasks with a bandcamp.com URL in the name or description, and no Bandcamp pages are loaded.
// Dry run by default. Usage: node tools/retitle-bandcamp.mjs --project ID [--active] [--apply] [--limit N] [--delay MS]
// --active leaves completed tasks alone. ID is the end of the project's address, quire.io/w/<ID>. Reads the token from tmp/.quire-token.
// Renamed tasks are recorded in tmp/retitled-bandcamp.txt and skipped on later runs, since a new title may still contain " | ".
import fs from "node:fs";

const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback;
const apply = args.includes("--apply");
const activeOnly = args.includes("--active");
const limit = Number(option("limit", Infinity));
const delay = Number(option("delay", 2500));
const projectId = option("project");
if (!projectId || !(limit >= 0) || !(delay >= 0)) {
  throw new Error("Usage: node tools/retitle-bandcamp.mjs --project ID [--active] [--apply] [--limit N] [--delay MS]");
}

const token = fs.readFileSync("tmp/.quire-token", "utf8").trim();
const DONE_FILE = "tmp/retitled-bandcamp.txt";
const renamed = new Set(fs.existsSync(DONE_FILE) ? fs.readFileSync(DONE_FILE, "utf8").split(/\s+/) : []);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const RATE_LIMIT_WAIT_MS = 60 * 1000;
const RATE_LIMIT_TRIES = 70;  // over an hour, in case the hourly limit is the one that was hit

async function quire(method, path, body) {
  for (let attempt = 1; ; attempt++) {
    await sleep(delay);
    const response = await fetch(`https://quire.io/api${path}`, {
      method,
      headers: {Authorization: `Bearer ${token}`, "Content-Type": "application/json"},
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    if (response.ok) {
      return text ? JSON.parse(text) : {};
    }
    if (response.status !== 429 || attempt >= RATE_LIMIT_TRIES) {
      throw new Error(`${method} ${path} -> ${response.status} ${text.slice(0, 200)}`);
    }
    console.warn("Rate limited, waiting a minute");
    await sleep(RATE_LIMIT_WAIT_MS);
  }
}

// All tasks under a project or task
async function listTasks(oid) {
  const tasks = [];
  for (const task of await quire("GET", `/task/list/${oid}`)) {
    tasks.push(task);
    if (task.childCount !== 0) {
      tasks.push(...await listTasks(task.oid));
    }
  }
  return tasks;
}

// Bandcamp page titles are "Album | Artist", or "Album | Artist | Label" on a label's page, where the label is dropped. Null when the name
// isn't such a title; with more parts there's no telling which is which.
function retitle(name) {
  const parts = name.split(" | ").map(part => part.trim());
  if (parts.length < 2 || parts.length > 3 || parts.some(part => !part) || /https?:\/\//.test(name)) {
    return null;
  }
  return `${parts[1]} - ${parts[0]}`;
}

const isBandcamp = task => /https?:\/\/([\w-]+\.)*bandcamp\.com\//i.test(`${task.name} ${task.description ?? ""}`);

const project = await quire("GET", `/project/id/${encodeURIComponent(projectId)}`);
const tasks = await listTasks(project.oid);
const candidates = tasks.filter(task => !renamed.has(task.oid) && (!activeOnly || task.status.value < 100))
    .map(task => ({task, name: retitle(task.name)})).filter(candidate => candidate.name);
const work = candidates.filter(candidate => isBandcamp(candidate.task)).slice(0, limit);
const skipped = candidates.filter(candidate => !isBandcamp(candidate.task));

const ambiguous = tasks.filter(task => isBandcamp(task) && task.name.split(" | ").length > 3);
if (ambiguous.length > 0) {
  console.log(`Left alone, too many " | " parts:\n  ${ambiguous.map(task => task.name).join("\n  ")}\n`);
}
console.log(`${apply ? "APPLY" : "DRY RUN"}: ${work.length} of ${tasks.length} tasks in ${project.name} to rename`);
if (skipped.length > 0) {
  console.log(`\nLeft alone, no bandcamp.com URL (custom domains end up here):\n  ${skipped.map(({task}) => task.name).join("\n  ")}\n`);
}
let done = 0;
for (const {task, name} of work) {
  console.log(`${task.name}  ->  ${name}`);
  if (apply) {
    try {
      await quire("PUT", `/task/${task.oid}`, {name});
      fs.appendFileSync(DONE_FILE, `${task.oid}\n`);
      done++;
    } catch (e) {
      console.error(`  FAILED: ${e.message}`);
      process.exitCode = 1;
    }
  }
}
if (apply) {
  console.log(`\nRenamed ${done} of ${work.length}`);
}
