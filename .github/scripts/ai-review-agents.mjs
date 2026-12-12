import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { redact } from "./codex-auth.mjs";

export const DEFAULT_MODEL = "claude-fable-5-2";
export const DEFAULT_EFFORT = "medium";
export const PROVIDERS = ["codex", "claude", "antigravity"];

const PREFIX = /^(codex|claude|antigravity|agy):(.+)$/;
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._\-[\]]*$/;
const EFFORT = /^[a-z]+$/;

function inferProvider(model) {
  if (/^(claude|fable|opus|sonnet|haiku)(\b|-|$)/i.test(model)) return "claude";
  if (/^gemini/i.test(model)) return "antigravity";
  if (/^(gpt|codex|o\d)/i.test(model)) return "codex";
  return null;
}

export function resolveModel({ model, effort } = {}) {
  const rawModel = (model ?? "").trim() || DEFAULT_MODEL;
  const chosenEffort = (effort ?? "").trim().toLowerCase() || DEFAULT_EFFORT;
  const prefixed = PREFIX.exec(rawModel);
  const name = prefixed ? prefixed[2] : rawModel;
  const provider = prefixed
    ? prefixed[1] === "agy"
      ? "antigravity"
      : prefixed[1]
    : inferProvider(name);
  if (!provider) {
    throw new Error(
      `CODE_REVIEW_AI_MODEL=${rawModel} does not name a known provider; prefix it with codex:, claude:, or antigravity:`,
    );
  }
  if (!MODEL.test(name)) throw new Error(`CODE_REVIEW_AI_MODEL=${rawModel} is not a model name`);
  if (!EFFORT.test(chosenEffort)) {
    throw new Error(`CODE_REVIEW_AI_EFFORT=${chosenEffort} is not an effort level`);
  }
  return { provider, model: name, effort: chosenEffort, label: `${name} (${chosenEffort})` };
}

export const SIGN_IN_HINTS = {
  codex: "Codex is not signed in; run the AI login workflow",
  claude: "Claude is not signed in; set the CLAUDE_CODE_OAUTH_TOKEN secret",
  antigravity: "Antigravity is not signed in; run the AI login workflow with provider antigravity",
};

const READ_ONLY_TOOLS = ["Read", "Grep", "Glob", "Bash", "LS", "TodoWrite"];
const WRITE_TOOLS = ["Edit", "MultiEdit", "Write", "NotebookEdit", "WebFetch", "WebSearch", "Task"];

export function claudeSettings() {
  return {
    sandbox: {
      enabled: true,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      network: { allowedDomains: [], allowLocalBinding: false },
    },
    permissions: { deny: WRITE_TOOLS, defaultMode: "default" },
  };
}

export function claudeArgs({ model, effort, schema, settingsPath, mcpPath, mcp }) {
  const allowed = [...READ_ONLY_TOOLS];
  const denied = [...WRITE_TOOLS];
  if (mcp) {
    allowed.push(`mcp__${mcp.name}`);
    denied.push(...mcp.disabledTools.map((tool) => `mcp__${mcp.name}__${tool}`));
  }
  return [
    "--print",
    "--model",
    model,
    "--effort",
    effort,
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(schema),
    "--no-session-persistence",
    "--setting-sources",
    "",
    "--settings",
    settingsPath,
    "--strict-mcp-config",
    ...(mcpPath ? ["--mcp-config", mcpPath] : []),
    "--permission-mode",
    "default",
    "--allowedTools",
    ...allowed,
    "--disallowedTools",
    ...denied,
  ];
}

export function parseClaudeOutput(stdout) {
  const envelope = JSON.parse(stdout.trim().split("\n").at(-1));
  if (envelope.is_error) throw new Error(`Claude returned an error: ${envelope.result ?? ""}`);
  if (envelope.structured_output && typeof envelope.structured_output === "object") {
    return envelope.structured_output;
  }
  return JSON.parse(envelope.result);
}

export class ClaudeRunner {
  constructor({ model, effort, token, secrets, run, timeoutMs = 40 * 60 * 1000 }) {
    this.model = model;
    this.effort = effort;
    this.token = token;
    this.secrets = secrets;
    this.sessions = null;
    this.run = run;
    this.timeoutMs = timeoutMs;
  }

  async exec({ cwd, prompt, schema, mcp = null }) {
    const scratch = await mkdtemp(join(tmpdir(), "claude-run-"));
    const home = join(scratch, "home");
    await mkdir(home, { recursive: true });
    const settingsPath = join(scratch, "settings.json");
    await writeFile(settingsPath, JSON.stringify(claudeSettings()));
    let mcpPath = null;
    if (mcp) {
      mcpPath = join(scratch, "mcp.json");
      await writeFile(
        mcpPath,
        JSON.stringify({ mcpServers: { [mcp.name]: { command: mcp.command, args: mcp.args } } }),
      );
    }
    const env = {
      PATH: process.env.PATH,
      HOME: home,
      LANG: "C.UTF-8",
      CLAUDE_CODE_OAUTH_TOKEN: this.token,
      CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: "1",
      DISABLE_AUTOUPDATER: "1",
      DISABLE_TELEMETRY: "1",
      MCP_TIMEOUT: "180000",
    };
    try {
      const { stdout, stderr } = await this.run(
        "claude",
        claudeArgs({ ...this, schema, settingsPath, mcpPath, mcp }),
        { cwd, env, input: prompt, timeoutMs: this.timeoutMs },
      );
      console.log(redact(stderr, this.secrets));
      return parseClaudeOutput(stdout);
    } catch (error) {
      console.log(redact(`${error.stderr ?? ""}\n${error.stdout ?? ""}`, this.secrets));
      throw error;
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
}

const BROWSER = "browser";

export function antigravitySettings(mcp) {
  return {
    toolPermission: "proceed-in-sandbox",
    artifactReviewPolicy: "always-proceed",
    allowNonWorkspaceAccess: false,
    disableSlashCommands: true,
    permissions: {
      allow: mcp ? [`mcp(${mcp.name}/*)`] : [],
      deny: [
        "write_file",
        ...(mcp ? mcp.disabledTools.map((tool) => `mcp(${mcp.name}/${tool})`) : []),
      ],
    },
  };
}

export function antigravityArgs({ model, effort, schemaPath, settingsPath }) {
  return [
    "--model",
    model,
    "--effort",
    effort,
    "--sandbox",
    "--settings",
    settingsPath,
    "--json-schema",
    schemaPath,
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
  ];
}

export function parseAntigravityOutput(stdout) {
  const results = stdout
    .split("\n")
    .filter((line) => line.trim().startsWith("{"))
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter((event) => event?.event === "result");
  const result = results.at(-1)?.result;
  if (!result) throw new Error("Antigravity returned no result");
  if (result.status && result.status !== "SUCCESS") {
    throw new Error(`Antigravity ended with ${result.status}: ${result.error ?? ""}`);
  }
  if (result.structured_output && typeof result.structured_output === "object") {
    return result.structured_output;
  }
  return JSON.parse(result.response);
}

export class AntigravityRunner {
  constructor({ model, effort, home, secrets, run, timeoutMs = 40 * 60 * 1000 }) {
    this.model = model;
    this.effort = effort;
    this.home = home;
    this.secrets = secrets;
    this.sessions = null;
    this.run = run;
    this.timeoutMs = timeoutMs;
  }

  async exec({ cwd, prompt, schema, mcp = null }) {
    const scratch = await mkdtemp(join(tmpdir(), "agy-run-"));
    const schemaPath = join(scratch, "schema.json");
    const settingsPath = join(scratch, "settings.json");
    await writeFile(schemaPath, JSON.stringify(schema));
    await writeFile(settingsPath, JSON.stringify(antigravitySettings(mcp)));
    const env = {
      PATH: process.env.PATH,
      HOME: this.home,
      LANG: "C.UTF-8",
      AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1",
      AGY_CLI_DISABLE_AUTO_UPDATE: "1",
      AGY_CLI_NONINTERACTIVE_HEADLESS: "1",
    };
    try {
      await this.run("agy", ["mcp", "remove", BROWSER], { cwd, env }).catch(() => undefined);
      if (mcp) {
        await this.run("agy", ["mcp", "add", mcp.name, "--", mcp.command, ...mcp.args], {
          cwd,
          env,
        });
      }
      const input = `${JSON.stringify({ event: "user", message: { content: [{ type: "text", text: prompt }] } })}\n`;
      const { stdout, stderr } = await this.run(
        "agy",
        antigravityArgs({ ...this, schemaPath, settingsPath }),
        { cwd, env, input, timeoutMs: this.timeoutMs },
      );
      console.log(redact(stderr, this.secrets));
      return parseAntigravityOutput(stdout);
    } catch (error) {
      console.log(redact(`${error.stderr ?? ""}\n${error.stdout ?? ""}`, this.secrets));
      throw error;
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
}
