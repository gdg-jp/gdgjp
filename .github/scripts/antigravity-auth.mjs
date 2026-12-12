import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { GitHubClient, authSecrets, decrypt, encrypt } from "./codex-auth.mjs";

export const AUTH_ARTIFACT = "antigravity-auth";
export const CODE_ARTIFACT = "antigravity-login-code";
export const AUTH_FILE = "antigravity-auth.enc";
export const CODE_FILE = "antigravity-login-code.enc";
const KEPT_ARTIFACTS = 3;
const MAX_STATE_BYTES = 8 * 1024 * 1024;
const CODE_WAIT_MS = 15 * 60 * 1000;
const SKIPPED = new Set([
  "bin",
  "brain",
  "browser_recordings",
  "cache",
  "conversations",
  "crashes",
  "daemon",
  "html_artifacts",
  "implicit",
  "knowledge",
  "log",
  "logs",
  "persistent_terminals",
  "playground",
  "scratch",
  "updater",
]);

export const AGY_ENV = {
  AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1",
  AGY_CLI_DISABLE_AUTO_UPDATE: "1",
};

export function loginUrl(output) {
  return /https:\/\/accounts\.google\.com\/o\/oauth2\/[^\s]+/.exec(output)?.[0] ?? null;
}

export function loginCode(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (text.startsWith("http")) {
    try {
      return new URL(text).searchParams.get("code") ? text : null;
    } catch {
      return null;
    }
  }
  return /^[\w./~-]{10,2048}$/.test(text) ? text : null;
}

export async function collectState(home) {
  const root = join(home, ".gemini");
  const files = {};
  let total = 0;
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const path = join(dir, entry.name);
      const rel = relative(home, path).split("\\").join("/");
      if (entry.isDirectory()) {
        if (!SKIPPED.has(entry.name)) await walk(path);
      } else if (entry.isFile() && !entry.name.endsWith(".log") && !entry.name.endsWith(".lock")) {
        const size = (await stat(path)).size;
        total += size;
        if (total > MAX_STATE_BYTES) throw new Error("The Antigravity login state is too large");
        files[rel] = (await readFile(path)).toString("base64");
      }
    }
  };
  await walk(root);
  if (Object.keys(files).length === 0) throw new Error(`No Antigravity state under ${root}`);
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
}

export function stateSecrets(files) {
  const values = [];
  for (const content of Object.values(files)) {
    const text = Buffer.from(content, "base64").toString("utf8");
    try {
      values.push(...authSecrets(JSON.parse(text)));
    } catch {}
  }
  return values;
}

export async function readStateSecrets(home) {
  return stateSecrets(await collectState(home).catch(() => ({})));
}

function digest(text) {
  return createHash("sha256").update(text).digest("hex");
}

async function setOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

async function summary(text) {
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, text);
}

async function unpack(github, artifact, file, secret) {
  const scratch = await mkdtemp(join(tmpdir(), "agy-auth-"));
  try {
    const zip = join(scratch, "artifact.zip");
    await writeFile(zip, await github.download(artifact));
    const { stdout } = await promisify(execFile)("unzip", ["-p", zip, file], {
      maxBuffer: 32 * 1024 * 1024,
    });
    return decrypt(stdout, secret);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function restore({ github, home, secret }) {
  const artifact = await github.latestArtifact(AUTH_ARTIFACT);
  if (!artifact) {
    throw new Error("No trusted Antigravity login is stored. Run the AI login workflow first.");
  }
  const text = await unpack(github, artifact, AUTH_FILE, secret);
  const { files } = JSON.parse(text);
  for (const value of stateSecrets(files)) console.log(`::add-mask::${value}`);
  for (const [rel, content] of Object.entries(files)) {
    if (rel.split("/").includes("..") || !rel.startsWith(".gemini/")) {
      throw new Error(`Refusing to restore ${rel}`);
    }
    const target = join(home, rel);
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    await writeFile(target, Buffer.from(content, "base64"), { mode: 0o600 });
  }
  await writeFile(join(home, ".restored-digest"), digest(JSON.stringify(files)));
  console.log(`Restored the Antigravity login saved at ${artifact.created_at}.`);
}

async function save({ home, outDir, secret }) {
  const files = await collectState(home);
  const previous = await readFile(join(home, ".restored-digest"), "utf8").catch(() => "");
  if (previous === digest(JSON.stringify(files))) {
    console.log("The Antigravity login did not change.");
    await setOutput("changed", "false");
    return;
  }
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, AUTH_FILE), encrypt(JSON.stringify({ v: 1, files }), secret));
  console.log(`The Antigravity login changed and will be stored: ${Object.keys(files).join(", ")}`);
  await setOutput("changed", "true");
}

async function putCode({ outDir, secret }) {
  const code = loginCode(process.env.LOGIN_CODE);
  if (!code) throw new Error("The code input is not an authorization code or callback URL");
  console.log(`::add-mask::${code}`);
  await mkdir(outDir, { recursive: true });
  await writeFile(
    join(outDir, CODE_FILE),
    encrypt(JSON.stringify({ code, at: new Date().toISOString() }), secret),
  );
  console.log("The code will be handed to the waiting Antigravity login run.");
}

async function waitForCode({ github, secret, since, wait = CODE_WAIT_MS }) {
  const deadline = Date.now() + wait;
  while (Date.now() < deadline) {
    const fresh = (await github.artifacts(CODE_ARTIFACT)).filter(
      (artifact) => Date.parse(artifact.created_at) > since,
    );
    if (fresh[0]) {
      const { code } = JSON.parse(await unpack(github, fresh[0], CODE_FILE, secret));
      const repository = process.env.GITHUB_REPOSITORY;
      for (const artifact of fresh) {
        await github
          .request(`/repos/${repository}/actions/artifacts/${artifact.id}`, { method: "DELETE" })
          .catch(() => undefined);
      }
      return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
  throw new Error("No code arrived within 15 minutes");
}

async function login({ github, home, secret }) {
  const since = Date.now();
  await mkdir(home, { recursive: true, mode: 0o700 });
  const env = { PATH: process.env.PATH, HOME: home, LANG: "C.UTF-8", ...AGY_ENV };
  const child = spawn("agy", ["login", "--no-browser"], { env, stdio: ["pipe", "pipe", "pipe"] });
  let output = "";
  let announced = false;
  const exited = new Promise((resolve) => child.on("close", (code) => resolve(code)));
  const onData = async (chunk) => {
    output += chunk;
    const url = loginUrl(output);
    if (url && !announced) {
      announced = true;
      const workflow = `gh workflow run ai-login.yml -R ${process.env.GITHUB_REPOSITORY} --ref main -f provider=antigravity -f code='<code>'`;
      console.log(
        `::notice title=Antigravity login::Open the URL below, sign in, then run: ${workflow}`,
      );
      console.log(url);
      await summary(
        `## Antigravity login\n\n1. Open <${url}> and sign in with Google.\n2. Copy the authorization code (or the whole callback URL).\n3. Run the AI login workflow again with \`provider\` = \`antigravity\` and the code in \`code\`:\n\n\`\`\`sh\n${workflow}\n\`\`\`\n\nThis run waits 15 minutes for the code.\n`,
      );
    }
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  try {
    const code = await waitForCode({ github, secret, since });
    console.log(`::add-mask::${code}`);
    child.stdin.end(`${code}\n`);
  } catch (error) {
    child.kill("SIGTERM");
    throw error;
  }
  const status = await exited;
  if (status !== 0) throw new Error(`agy login exited with ${status}`);
  await promisify(execFile)("agy", ["login", "--status"], { env });
  console.log("Antigravity login completed.");
}

async function prune({ github }) {
  const repository = process.env.GITHUB_REPOSITORY;
  for (const artifact of (await github.artifacts(AUTH_ARTIFACT)).slice(KEPT_ARTIFACTS)) {
    await github.request(`/repos/${repository}/actions/artifacts/${artifact.id}`, {
      method: "DELETE",
    });
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const github = new GitHubClient({ token: process.env.GITHUB_TOKEN });
  const secret = process.env.CODEX_AUTH_KEY;
  if (command === "restore") return restore({ github, home: args[0], secret });
  if (command === "save") return save({ home: args[0], outDir: args[1], secret });
  if (command === "login") return login({ github, home: args[0], secret });
  if (command === "put-code") return putCode({ outDir: args[0], secret });
  if (command === "prune") return prune({ github });
  throw new Error(
    "Usage: node .github/scripts/antigravity-auth.mjs restore HOME | save HOME OUT | login HOME | put-code OUT | prune",
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
