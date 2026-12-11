// Builds dist/meet-recorder-<version>.zip, ready for "Load unpacked" or the
// Chrome Web Store. Set OAUTH_CLIENT_ID to inject the Google Drive client ID.
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const INCLUDE = [
  "manifest.json", "background.js",
  "content", "dashboard", "icons", "lib", "offscreen", "permission", "popup"
];

const dist = join(root, "dist");
const stage = join(dist, "meet-recorder");
rmSync(dist, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

for (const entry of INCLUDE) {
  if (!existsSync(join(root, entry))) throw new Error(`Missing ${entry}`);
  cpSync(join(root, entry), join(stage, entry), { recursive: true });
}

if (process.env.OAUTH_CLIENT_ID) {
  const staged = JSON.parse(readFileSync(join(stage, "manifest.json"), "utf8"));
  staged.oauth2.client_id = process.env.OAUTH_CLIENT_ID;
  writeFileSync(join(stage, "manifest.json"), JSON.stringify(staged, null, 2) + "\n");
  console.log("Injected OAuth client ID into the packaged manifest.");
}

const zipName = `meet-recorder-${manifest.version}.zip`;
const result = spawnSync("zip", ["-r", "-q", "-X", join("..", zipName), ".", "-x", "*.DS_Store"], {
  cwd: stage,
  stdio: "inherit"
});
if (result.status !== 0) throw new Error("zip failed");
console.log(`✔ Built dist/${zipName}`);
