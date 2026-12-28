import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const wranglerPkgPath = require.resolve("wrangler/package.json");
const wranglerPkg = require(wranglerPkgPath) as { bin: string | { wrangler: string } };
const wranglerBin =
  typeof wranglerPkg.bin === "string" ? wranglerPkg.bin : wranglerPkg.bin.wrangler;
const wranglerEntrypoint = resolve(dirname(wranglerPkgPath), wranglerBin);
const meetDirectory = fileURLToPath(new URL("../..", import.meta.url));

function execute(cwd: string, database: string, persistArgs: string[], sql: string) {
  execFileSync(
    process.execPath,
    [wranglerEntrypoint, "d1", "execute", database, "--local", ...persistArgs, "--command", sql],
    { cwd, stdio: "pipe" },
  );
}

export function runLocalD1(sql: string) {
  const persistTo = process.env.WIKI_E2E_PERSIST_TO;
  execute(meetDirectory, "gdgjp-meet-db", persistTo ? ["--persist-to", persistTo] : [], sql);
}

export function runAccountsD1(sql: string) {
  execute(
    resolve(meetDirectory, "../accounts"),
    "gdgjp-accounts-db",
    ["--persist-to", ".wrangler/state"],
    sql,
  );
}
