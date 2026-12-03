// One-off: rename a project's Bandcamp tasks, subtasks included, from the page title "Album | Artist" to "Artist - Album". Only the name
// changes, only on tasks with a bandcamp.com URL in the name or description, and no Bandcamp pages are loaded.
// Dry run by default. Usage: node tools/retitle-bandcamp.mjs --project ID [--active] [--apply] [--limit N] [--delay MS]
// --active leaves completed tasks alone. ID is the end of the project's address, quire.io/w/<ID>. Reads the token from tmp/.quire-token.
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

// The last " | " splits, so an album name may contain one. Null when the name isn't a page title.
function retitle(name) {
  const match = name.match(/^(.+) \| (.+)$/);
  return match && !/https?:\/\//.test(name) ? `${match[2].trim()} - ${match[1].trim()}` : null;
}

const isBandcamp = task => /https?:\/\/([\w-]+\.)*bandcamp\.com\//i.test(`${task.name} ${task.description ?? ""}`);

const project = await quire("GET", `/project/id/${encodeURIComponent(projectId)}`);
const tasks = await listTasks(project.oid);
const candidates = tasks.filter(task => !activeOnly || task.status.value < 100)
    .map(task => ({task, name: retitle(task.name)})).filter(candidate => candidate.name);
const work = candidates.filter(candidate => isBandcamp(candidate.task)).slice(0, limit);
const skipped = candidates.filter(candidate => !isBandcamp(candidate.task));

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
      done++;
    } catch (e) {
      console.error(`  FAILED: ${e.message}`);
    }
  }
}
if (apply) {
  console.log(`\nRenamed ${done} of ${work.length}`);
}
