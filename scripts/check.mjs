// Static checks: JavaScript syntax and manifest consistency.
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, extname } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const errors = [];
const fail = message => errors.push(message);

// --- JavaScript syntax --------------------------------------------------------
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", ".github"]);
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if ([".js", ".mjs"].includes(extname(name))) out.push(path);
  }
  return out;
}

// Classic scripts (content scripts) must parse as scripts; the rest are modules.
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const classicScripts = new Set(
  (manifest.content_scripts || []).flatMap(cs => cs.js || []).map(f => join(root, f))
);

for (const file of walk(root)) {
  const asModule = !classicScripts.has(file) && !file.includes("/scripts/") && !file.includes("/tests/");
  const args = asModule ? ["--check", "--input-type=module"] : ["--check", file];
  const result = spawnSync(process.execPath, args, {
    input: asModule ? readFileSync(file) : undefined,
    encoding: "utf8"
  });
  if (result.status !== 0) fail(`Syntax error in ${file.replace(root, "")}:\n${result.stderr.trim()}`);
}

// --- Manifest -----------------------------------------------------------------
const need = (cond, message) => { if (!cond) fail(`manifest.json: ${message}`); };
const fileExists = rel => existsSync(join(root, rel));

need(manifest.manifest_version === 3, "manifest_version must be 3");
need(/^\d+(\.\d+){0,3}$/.test(manifest.version || ""), `invalid version "${manifest.version}"`);
need(manifest.name, "name is required");

const referenced = [
  manifest.background?.service_worker,
  manifest.action?.default_popup,
  manifest.options_page,
  ...Object.values(manifest.icons || {}),
  ...(manifest.content_scripts || []).flatMap(cs => [...(cs.js || []), ...(cs.css || [])])
].filter(Boolean);
for (const rel of referenced) need(fileExists(rel), `references missing file ${rel}`);

// Pages and scripts referenced from code by chrome.runtime.getURL / file lists.
for (const rel of ["offscreen/offscreen.html", "permission/permission.html"]) {
  need(fileExists(rel), `extension page ${rel} is missing`);
}

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
if (pkg.version !== manifest.version) {
  fail(`package.json version ${pkg.version} does not match manifest.json version ${manifest.version}`);
}

if (errors.length) {
  console.error(errors.map(e => `✖ ${e}`).join("\n"));
  process.exit(1);
}
console.log("✔ JavaScript syntax and manifest checks passed");
