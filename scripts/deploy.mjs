// Publishes the sites to your own Vercel account, then checks the live addresses.
//
//   npm run deploy
//   npm run deploy -- --with-key          also asks for an Otari key, for the AI chat
//   npm run deploy -- --with-cloudflare   the same, for a free Cloudflare account
//
// It signs in with Vercel's own tool, shows which account it is, and waits for your yes. It
// creates four projects the first time and updates them after that. It uses no paid service.
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";

import { buildSites } from "./build-sites.mjs";
import { checkLive } from "./check-live.mjs";

const PROJECTS = { buyer: "countersign-floor", supplier: "harbour-wholesale-demo", second: "oakmere-foods-demo", third: "slippery-sams-demo" };
/** One exact version: a looser one runs whatever is already on the machine, and options differ. */
const CLI = "vercel@69.7.0";
/** What each option asks for, and what makes the site able to pay for its AI chat. */
const KEYS = { "--with-key": ["OTARI_API_KEY"], "--with-cloudflare": ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"] };
const PAYING = ["OTARI_API_KEY", "CLOUDFLARE_API_TOKEN", "AI_GATEWAY_API_KEY"];
const wanted = Object.entries(KEYS).filter(([option]) => process.argv.includes(option)).flatMap(([, names]) => names);

/** Run Vercel's tool. Arguments are fixed words, ids and paths, and paths are quoted for the shell. */
function vercel(args, { show = false, cwd, allowFailure = false } = {}) {
  const quoted = args.map((arg) => (/^[\w@./:=-]+$/.test(arg) ? arg : `"${arg}"`)).join(" ");
  const { status, stdout, stderr } = spawnSync(`npx --yes ${CLI} ${quoted}`, { shell: true, cwd, encoding: "utf8", stdio: show ? "inherit" : ["inherit", "pipe", "pipe"] });
  if (status !== 0 && !allowFailure) throw new Error(`vercel ${args[0]} failed.\n${stderr ?? ""}`);
  return { ok: status === 0, text: (stdout ?? "").trim() };
}
const line = (text) => text.split(/\r?\n/).filter(Boolean).at(-1) ?? "";

/** Ask one question, then let go of the keyboard, so Vercel's own questions get every key. */
async function question(text) {
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  try { return await ask.question(text); } finally {
    ask.close();
    await new Promise((done) => setImmediate(done));
  }
}
const out = await mkdtemp(path.join(tmpdir(), "countersign-deploy-"));
try {
  console.log("Checking your Vercel sign-in. The first time, this downloads Vercel's tool.");
  let who = vercel(["whoami"], { allowFailure: true });
  if (!who.ok) { vercel(["login"], { show: true }); who = vercel(["whoami"]); }
  const answer = await question(`\nSigned in to Vercel as: ${line(who.text)}\nPublish the four sites there? Type yes to go on. Anything else stops: `);
  if (answer.trim().toLowerCase() !== "yes") throw new Error("Stopped. Nothing was published. To change account, run: npx vercel logout");

  const origins = {};
  for (const [site, project] of Object.entries(PROJECTS)) {
    // It fails harmlessly when the project is already there.
    vercel(["project", "create", project], { allowFailure: true });
    const { domains } = JSON.parse(vercel(["api", `/v9/projects/${project}/domains`, "--raw"]).text);
    const own = domains.map(({ name }) => name).sort((a, b) => Number(a.endsWith(".vercel.app")) - Number(b.endsWith(".vercel.app")) || a.length - b.length)[0];
    if (!own) throw new Error(`${project} has no address yet. Open it on vercel.com, add a domain, and run this again.`);
    origins[site] = `https://${own}`;
  }
  console.log(`\nCountersign:       ${origins.buyer}\nHarbour Wholesale: ${origins.supplier}\nOakmere Foods:     ${origins.second}\nSlippery Sam's:    ${origins.third}\n`);
  // Promise a chat that the site pays for only when there is a key to pay with.
  // If Vercel will not say, assume there is none: the chat then asks for the visitor's own account.
  const listed = vercel(["api", `/v9/projects/${PROJECTS.buyer}/env`, "--raw"], { allowFailure: true });
  const { envs = [] } = listed.ok ? JSON.parse(listed.text || "{}") : {};
  const funded = [...wanted, ...envs.map(({ key }) => key)].some((key) => PAYING.includes(key));
  console.log(funded ? "AI chat: paid for by this site.\n" : "AI chat: visitors can connect their own AI account. Everything else needs no AI. To pay for it yourself, add --with-key.\n");
  await buildSites({ out, origins, funded });

  for (const [site, project] of Object.entries(PROJECTS)) {
    const folder = path.join(out, site);
    vercel(["link", "--yes", "--project", project, "--cwd", folder]);
    for (const name of site === "buyer" ? wanted : []) {
      console.log(`\nVercel now asks for the value of ${name}. It goes to your own project, and is never saved in this folder.`);
      vercel(["env", "add", name, "--environment", "production", "--sensitive", "--force", "--cwd", folder], { show: true });
    }
    console.log(`Publishing ${project}...`);
    vercel(["deploy", "--prod", "--yes", "--cwd", folder], { show: true });
  }
  console.log("\nChecking the live sites...");
  process.exitCode = (await checkLive(origins)) ? 0 : 1;
} catch (error) {
  console.error(`\n${error.message}`);
  process.exitCode = 1;
} finally {
  await rm(out, { recursive: true, force: true }).catch(() => {});
}
