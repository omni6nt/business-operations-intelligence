// Runs the challenge's own checks on every site, on this computer.
//
//   node scripts/official-check.mjs <folder of a cognizant-ai-labs/agentic-web clone> [--own-key]
//
// It sends no real model request, and it checks local copies, not the deployed sites.
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { buildSites } from "./build-sites.mjs";

const clone = process.argv[2];
if (!clone) {
  console.error("Usage: node scripts/official-check.mjs <agentic-web clone>");
  process.exit(2);
}
const skill = path.join(clone, "skills/agentify-website/scripts");
// Different host names, as the official guide advises for linked local sites.
const origins = { buyer: "http://localhost:8201", supplier: "http://127.0.0.1:8202", second: "http://127.0.0.1:8203", third: "http://127.0.0.1:8204" };
const out = await mkdtemp(path.join(tmpdir(), "business-ops-official-"));
const servers = [];
let failures = 0;

function check(what, args, show) {
  const { status, stdout, stderr } = spawnSync(process.execPath, args, { encoding: "utf8" });
  console.log(`${status === 0 ? "ok    " : "FAILED"} ${what}`);
  const text = stdout + stderr;
  if (status !== 0) failures += 1;
  for (const line of text.split(/\r?\n/)) if (status !== 0 || show.test(line)) console.log(`         ${line}`);
}

try {
  const funded = !process.argv.includes("--own-key");
  console.log(funded ? "With the site paying for AI:" : "With visitors using their own AI account:");
  await buildSites({ out, origins, funded });
  for (const [site, origin] of Object.entries(origins)) {
    const { hostname, port } = new URL(origin);
    servers.push(spawn(process.execPath, [path.join(skill, "serve_site.mjs"), path.join(out, site), "--port", port, "--open-as", hostname], { stdio: "ignore" }));
  }
  await sleep(1500);
  for (const [site, origin] of Object.entries(origins)) {
    check(`check_site.mjs ${site}`, [path.join(clone, "conformance/check_site.mjs"), `${origin}/`, "--local-site", "--scripted-only"], /^(FAIL|REVIEW|WARN|Result)|\b(FAIL|REVIEW|WARN)\b/);
  }
  for (const [site, network] of [["supplier", "harbour_wholesale"], ["second", "oakmere_foods"], ["third", "slippery_sams"]]) {
    check(`check_partner.mjs buyer -> ${site}`, [path.join(skill, "check_partner.mjs"), `${origins[site]}/${network}`, "--origin", origins.buyer], /^(OK|ERROR|WARNING)/);
  }
} finally {
  for (const server of servers) server.kill();
  await rm(out, { recursive: true, force: true });
}
console.log(failures === 0 ? "All official checks passed." : `${failures} official checks failed.`);
process.exitCode = failures === 0 ? 0 : 1;
