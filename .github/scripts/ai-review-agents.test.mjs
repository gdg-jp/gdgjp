import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { parse } from "yaml";
import {
  AntigravityRunner,
  ClaudeRunner,
  antigravityArgs,
  antigravitySettings,
  claudeArgs,
  claudeSettings,
  parseAntigravityOutput,
  parseClaudeOutput,
  resolveModel,
} from "./ai-review-agents.mjs";

const SCHEMA = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] };
const MCP = { name: "browser", command: "docker", args: ["run", "-i"], disabledTools: ["upload"] };

test("an unset model and effort review with Fable 5.2 at medium on Claude Code", () => {
  assert.deepEqual(resolveModel({}), {
    provider: "claude",
    model: "claude-fable-5-2",
    effort: "medium",
    label: "claude-fable-5-2 (medium)",
  });
  assert.equal(resolveModel({ model: " ", effort: "" }).model, "claude-fable-5-2");
});

test("the model name picks the CLI, and a prefix overrides it", () => {
  assert.equal(resolveModel({ model: "gpt-6.2-astra" }).provider, "codex");
  assert.equal(resolveModel({ model: "claude-opus-5-5" }).provider, "claude");
  assert.equal(resolveModel({ model: "gemini-4-neon-high" }).provider, "antigravity");
  assert.deepEqual(resolveModel({ model: "antigravity:claude-opus-5-5", effort: "HIGH" }), {
    provider: "antigravity",
    model: "claude-opus-5-5",
    effort: "high",
    label: "claude-opus-5-5 (high)",
  });
  assert.equal(resolveModel({ model: "agy:gemini-4-neon" }).provider, "antigravity");
  assert.equal(resolveModel({ model: "codex:some-new-model" }).provider, "codex");
});

test("names that could break the CLI arguments are refused", () => {
  assert.throws(() => resolveModel({ model: "llama-9" }), /prefix it with codex:/);
  assert.throws(() => resolveModel({ model: 'gpt-6"; rm -rf /' }), /is not a model name/);
  assert.throws(() => resolveModel({ model: "gpt-6", effort: 'high"x' }), /not an effort level/);
});

test("Claude Code runs read-only in a sandbox without network and loads no user settings", () => {
  const args = claudeArgs({
    model: "claude-fable-5-2",
    effort: "medium",
    schema: SCHEMA,
    settingsPath: "/s.json",
    mcpPath: "/m.json",
    mcp: MCP,
  });
  const value = (flag) => args[args.indexOf(flag) + 1];
  assert.equal(value("--model"), "claude-fable-5-2");
  assert.equal(value("--effort"), "medium");
  assert.deepEqual(JSON.parse(value("--json-schema")), SCHEMA);
  assert.equal(value("--setting-sources"), "");
  assert.equal(value("--mcp-config"), "/m.json");
  assert.ok(args.includes("--strict-mcp-config"));
  assert.ok(args.includes("--no-session-persistence"));
  assert.ok(!args.includes("--dangerously-skip-permissions"));
  const denied = args.slice(args.indexOf("--disallowedTools") + 1);
  for (const tool of ["Edit", "Write", "WebFetch", "mcp__browser__upload"]) {
    assert.ok(denied.includes(tool), tool);
  }
  const settings = claudeSettings();
  assert.equal(settings.sandbox.enabled, true);
  assert.equal(settings.sandbox.allowUnsandboxedCommands, false);
  assert.deepEqual(settings.sandbox.network.allowedDomains, []);
});

test("Claude Code gets only its token, scrubbed from subprocesses, and its answer is parsed", async () => {
  const calls = [];
  const runner = new ClaudeRunner({
    model: "claude-fable-5-2",
    effort: "medium",
    token: "sk-ant-oat-secret-token-value",
    secrets: ["sk-ant-oat-secret-token-value"],
    run: async (command, args, options) => {
      calls.push({ command, args, options });
      return {
        stdout: JSON.stringify({ is_error: false, structured_output: { ok: true } }),
        stderr: "",
      };
    },
  });
  assert.deepEqual(await runner.exec({ cwd: "/w", prompt: "review", schema: SCHEMA }), {
    ok: true,
  });
  const [call] = calls;
  assert.equal(call.command, "claude");
  assert.equal(call.options.input, "review");
  assert.equal(call.options.env.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB, "1");
  assert.equal(call.options.env.CLAUDE_CODE_OAUTH_TOKEN, "sk-ant-oat-secret-token-value");
  assert.equal(call.options.env.GITHUB_TOKEN, undefined);
  assert.notEqual(call.options.env.HOME, process.env.HOME);
  assert.equal(runner.sessions, null);
});

test("a Claude Code answer without structured output falls back to its text, and errors throw", () => {
  assert.deepEqual(parseClaudeOutput(JSON.stringify({ result: '{"ok":false}' })), { ok: false });
  assert.throws(
    () => parseClaudeOutput(JSON.stringify({ is_error: true, result: "quota" })),
    /quota/,
  );
});

test("Antigravity runs sandboxed with the stored login and cannot write files", () => {
  const args = antigravityArgs({
    model: "gemini-4-neon",
    effort: "high",
    schemaPath: "/s.json",
    settingsPath: "/t.json",
  });
  const value = (flag) => args[args.indexOf(flag) + 1];
  assert.equal(value("--model"), "gemini-4-neon");
  assert.equal(value("--effort"), "high");
  assert.equal(value("--input-format"), "stream-json");
  assert.ok(args.includes("--sandbox"));
  assert.ok(!args.includes("--dangerously-skip-permissions"));
  const settings = antigravitySettings(MCP);
  assert.equal(settings.modelProvider, undefined);
  assert.ok(settings.permissions.deny.includes("write_file"));
  assert.ok(settings.permissions.deny.includes("mcp(browser/upload)"));
  assert.deepEqual(settings.permissions.allow, ["mcp(browser/*)"]);
  assert.deepEqual(antigravitySettings(null).permissions.allow, []);
});

test("Antigravity receives the prompt on stdin, registers the browser, and returns the result", async () => {
  const calls = [];
  const runner = new AntigravityRunner({
    model: "gemini-4-neon-high",
    effort: "high",
    home: "/agy-home",
    secrets: [],
    run: async (command, args, options) => {
      calls.push({ command, args, options });
      if (args[0] === "mcp") return { stdout: "", stderr: "" };
      return {
        stdout: [
          JSON.stringify({ event: "init", init: {} }),
          JSON.stringify({
            event: "result",
            result: { status: "SUCCESS", structured_output: { ok: true } },
          }),
        ].join("\n"),
        stderr: "",
      };
    },
  });
  const result = await runner.exec({ cwd: "/w", prompt: "review", schema: SCHEMA, mcp: MCP });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(calls[0].args, ["mcp", "remove", "browser"]);
  assert.deepEqual(calls[1].args, ["mcp", "add", "browser", "--", "docker", "run", "-i"]);
  const message = JSON.parse(calls[2].options.input);
  assert.equal(message.event, "user");
  assert.equal(message.message.content[0].text, "review");
  for (const call of calls) {
    assert.equal(call.options.env.HOME, "/agy-home");
    assert.equal(call.options.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "1");
    assert.equal(call.options.env.GEMINI_API_KEY, undefined);
  }
});

test("an Antigravity run that ends without a successful result fails", () => {
  assert.throws(() => parseAntigravityOutput(""), /no result/);
  const denied = JSON.stringify({ event: "result", result: { status: "ERROR", error: "quota" } });
  assert.throws(() => parseAntigravityOutput(denied), /ERROR: quota/);
  const text = JSON.stringify({
    event: "result",
    result: { status: "SUCCESS", response: '{"ok":1}' },
  });
  assert.deepEqual(parseAntigravityOutput(text), { ok: 1 });
});

test("the review workflow reads the model and effort from repository variables", async () => {
  const review = parse(
    await readFile(new URL("../workflows/ai-review.yml", import.meta.url), "utf8"),
  );
  const plan = review.jobs.plan.steps.find((step) => step.id === "plan");
  const agent = review.jobs.agent.steps.find((step) => step.name === "Run the review agent");
  for (const step of [plan, agent]) {
    assert.equal(step.env.CODE_REVIEW_AI_MODEL, "${{ vars.CODE_REVIEW_AI_MODEL }}");
    assert.equal(step.env.CODE_REVIEW_AI_EFFORT, "${{ vars.CODE_REVIEW_AI_EFFORT }}");
  }
  assert.equal(
    review.jobs.agent.steps.some((step) => /CODEX_MODEL/.test(JSON.stringify(step))),
    false,
  );
  assert.match(agent.env.CLAUDE_CODE_OAUTH_TOKEN, /provider == 'claude'/);
  assert.equal(agent.env.GEMINI_API_KEY, undefined);
  const restore = review.jobs.agent.steps.find((step) => step.id === "agy-restore");
  assert.equal(restore.if, "needs.plan.outputs.provider == 'antigravity'");
});
