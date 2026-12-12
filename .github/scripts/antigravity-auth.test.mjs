import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parse } from "yaml";
import { collectState, loginCode, loginUrl, stateSecrets } from "./antigravity-auth.mjs";

test("the sign-in URL is found in the agy login output", () => {
  const output =
    "Open this URL in a browser to sign in with Google:\n\n  https://accounts.google.com/o/oauth2/auth?client_id=x&state=y\n\nPaste the authorization code";
  assert.equal(loginUrl(output), "https://accounts.google.com/o/oauth2/auth?client_id=x&state=y");
  assert.equal(loginUrl("nothing here"), null);
});

test("only an authorization code or a callback URL with a code is accepted", () => {
  assert.equal(loginCode(" 4/0AbCdEfGhIjKlMn "), "4/0AbCdEfGhIjKlMn");
  const callback = "https://antigravity.google/oauth-callback?code=4/0Abc&state=s";
  assert.equal(loginCode(callback), callback);
  assert.equal(loginCode("https://antigravity.google/oauth-callback?state=s"), null);
  assert.equal(loginCode("abc; rm -rf /"), null);
  assert.equal(loginCode(""), null);
});

test("the stored state keeps the login and skips conversations, caches, and logs", async () => {
  const home = await mkdtemp(join(tmpdir(), "agy-state-"));
  try {
    const cli = join(home, ".gemini", "antigravity-cli");
    await mkdir(join(cli, "conversations"), { recursive: true });
    await mkdir(join(cli, "cache"), { recursive: true });
    await writeFile(join(cli, "token.json"), JSON.stringify({ refresh: "r".repeat(40) }));
    await writeFile(join(cli, "settings.json"), "{}");
    await writeFile(join(cli, "cli.log"), "log");
    await writeFile(join(cli, "conversations", "c.pb"), "c");
    await writeFile(join(cli, "cache", "x"), "x");
    const files = await collectState(home);
    assert.deepEqual(Object.keys(files), [
      ".gemini/antigravity-cli/settings.json",
      ".gemini/antigravity-cli/token.json",
    ]);
    assert.deepEqual(stateSecrets(files), ["r".repeat(40)]);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("the login workflow waits for the code in a separate run that is not queued behind it", async () => {
  const login = parse(
    await readFile(new URL("../workflows/ai-login.yml", import.meta.url), "utf8"),
  );
  assert.equal(login.concurrency, undefined);
  assert.equal(login.jobs["antigravity-login"].concurrency.group, "codex-auth");
  assert.equal(login.jobs["antigravity-code"].concurrency, undefined);
  const put = login.jobs["antigravity-code"].steps.find((step) => step.name === "Encrypt the code");
  assert.equal(put.env.LOGIN_CODE, "${{ inputs.code }}");
  assert.doesNotMatch(put.run, /inputs\.code/);
});

test("the Antigravity installer gets only the flags install.sh accepts", async () => {
  for (const name of ["ai-login.yml", "ai-review.yml"]) {
    const text = await readFile(new URL(`../workflows/${name}`, import.meta.url), "utf8");
    const install = /install\.sh \| bash -s -- (.+)$/m.exec(text)?.[1];
    assert.equal(install, '--dir "$HOME/.local/bin"', name);
  }
});
