import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TITLES = {
  success: (slot) => `✅ Staging \`${slot}\` にデプロイしました`,
  failure: (slot) => `❌ Staging \`${slot}\` へのデプロイに失敗しました`,
  cancelled: (slot) => `⚪ Staging \`${slot}\` へのデプロイは取り消されました`,
};

export function parseHosts(text) {
  return (text ?? "")
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter(([app, url]) => app && url?.startsWith("https://"))
    .map(([app, url]) => ({ app, url }));
}

export function deployComment({ slot, result, sha, repo, server, runId, hosts }) {
  const title = (TITLES[result] ?? TITLES.failure)(slot);
  const run = `${server}/${repo}/actions/runs/${runId}`;
  const accounts = hosts.find(({ app }) => app === "accounts");
  const rows = [
    ["スロット", `\`${slot}\``],
    ["コミット", `[\`${sha.slice(0, 7)}\`](${server}/${repo}/commit/${sha})`],
    ...(accounts ? [["accounts", accounts.url]] : []),
    ["ログ", `[GitHub Actions](${run})`],
  ];
  const lines = [
    `### ${title}`,
    "",
    "| | |",
    "| --- | --- |",
    ...rows.map(([key, value]) => `| ${key} | ${value} |`),
  ];
  if (result !== "success")
    lines.push("", "Playwright のレポートは、ログのページの Artifacts からダウンロードできます。");
  const apps = hosts.filter(({ app }) => app !== "accounts");
  if (apps.length)
    lines.push(
      "",
      `<details><summary>アプリの URL（${apps.length} 件）</summary>`,
      "",
      "| アプリ | URL |",
      "| --- | --- |",
      ...apps.map(({ app, url }) => `| ${app} | ${url} |`),
      "",
      "</details>",
    );
  return `${lines.join("\n")}\n`;
}

export function forkComment({ slot, headRepo, repo }) {
  return `${[
    `### ⚠️ Staging \`${slot}\` にデプロイしませんでした`,
    "",
    `この PR のブランチは fork（\`${headRepo}\`）にあります。Staging のデプロイは Cloudflare のシークレットを使うため、\`${repo}\` にあるブランチだけをデプロイします。`,
    "",
    `デプロイするには、コードを確認したうえで、このコミットを \`${repo}\` のブランチに push し、その PR にラベルを付けてください。`,
  ].join("\n")}\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [kind] = process.argv.slice(2);
  const env = process.env;
  if (kind === "deploy") {
    let input = "";
    for await (const chunk of process.stdin) input += chunk;
    process.stdout.write(
      deployComment({
        slot: env.SLOT,
        result: env.RESULT,
        sha: env.REF,
        repo: env.GITHUB_REPOSITORY,
        server: env.GITHUB_SERVER_URL,
        runId: env.GITHUB_RUN_ID,
        hosts: parseHosts(input),
      }),
    );
  } else if (kind === "fork") {
    process.stdout.write(
      forkComment({ slot: env.SLOT, headRepo: env.HEAD_REPO, repo: env.GITHUB_REPOSITORY }),
    );
  } else {
    console.error("Usage: node scripts/staging/comment.mjs <deploy|fork>");
    process.exitCode = 1;
  }
}
