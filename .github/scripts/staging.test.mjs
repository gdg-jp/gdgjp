import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { applicationBody } from "../../scripts/staging/access.mjs";
import { deployComment, forkComment, parseHosts } from "../../scripts/staging/comment.mjs";
import {
  classifySchema,
  composeImport,
  dependencyOrder,
  firstPartyClientInsert,
  firstPartyClientRows,
  issuerColumns,
  issuerRewriteSql,
  migrationDrift,
  oauthRedirectRewriteSql,
  orderInserts,
  orderSelfReferences,
  parseInsert,
  planInsertOrder,
  requiredResources,
  rewriteUrls,
  rewriteWorkerConfig,
  routeHosts,
  slotFromLabel,
  splitStatements,
  sqlLiteral,
  stagingHost,
  stagingName,
  withoutWorkerTargets,
  workerTargets,
} from "../../scripts/staging/lib.mjs";
import { forkRejection, selectTargets } from "../../scripts/staging/select.mjs";
import {
  RELYING_PARTY_APPS,
  declaredSecretNames,
  deployTargets,
  e2eEnvironment,
  parseJsonc,
  readManifest,
  stagingApps,
  writeManifest,
} from "../../scripts/staging/staging.mjs";

test("labels select exactly the three staging slots", () => {
  assert.equal(slotFromLabel("E-deploy-stg1"), "stg-1");
  assert.equal(slotFromLabel("E-deploy-stg3"), "stg-3");
  assert.equal(slotFromLabel("E-deploy-stg4"), null);
  assert.equal(slotFromLabel("E-deploy-stg1-extra"), null);
  assert.equal(slotFromLabel("deploy-stg-1"), null);
  assert.equal(slotFromLabel(undefined), null);
});

test("staging hosts nest under the slot inside the gdgs.jp zone", () => {
  assert.equal(stagingHost("accounts.gdgs.jp", "stg-2"), "accounts.stg2.gdgs.jp");
  assert.equal(stagingHost("gdgs.jp", "stg-1"), "stg1.gdgs.jp");
  assert.equal(stagingHost("api.webmcp.gdgs.jp", "stg-1"), "api.webmcp.stg1.gdgs.jp");
  assert.equal(stagingHost("example.com", "stg-1"), "example.com");
  assert.throws(() => stagingHost("accounts.gdgs.jp", "prod"), /Unknown staging slot/);
});

test("URL rewriting keeps protocol identifiers and other domains", () => {
  assert.equal(
    rewriteUrls(
      "https://url.gdgs.jp/api/auth/callback/gdgjp,https://go.gdgs.jp/x https://gdgs.jp",
      "stg-1",
    ),
    "https://url.stg1.gdgs.jp/api/auth/callback/gdgjp,https://go.stg1.gdgs.jp/x https://stg1.gdgs.jp",
  );
  assert.equal(
    rewriteUrls("https://gdgs.jp/scopes/chapters", "stg-1"),
    "https://gdgs.jp/scopes/chapters",
  );
  assert.equal(
    rewriteUrls("https://gdgs.jp/claims/is_admin", "stg-1"),
    "https://gdgs.jp/claims/is_admin",
  );
  assert.equal(
    rewriteUrls("https://api.x.com/2/oauth2/token", "stg-1"),
    "https://api.x.com/2/oauth2/token",
  );
  assert.equal(
    rewriteUrls("https://gdgs.jp.evil.example", "stg-1"),
    "https://gdgs.jp.evil.example",
  );
  assert.equal(rewriteUrls("https://notgdgs.jp", "stg-1"), "https://notgdgs.jp");
});

test("staging names refuse to double-suffix a staging resource", () => {
  assert.equal(stagingName("gdgjp-wiki-db", "stg-1"), "gdgjp-wiki-db-stg-1");
  assert.throws(() => stagingName("gdgjp-wiki-db-stg-1", "stg-1"), /already/);
});

const resources = {
  d1: { "gdgjp-wiki-db-stg-1": "staging-d1" },
  kv: { "gdgjp-mcp-oauth-stg-1": "staging-kv" },
  kvTitles: { "prod-kv": "gdgjp-mcp-oauth" },
};

test("worker configs point every stateful binding at slot resources", () => {
  const output = rewriteWorkerConfig(
    {
      name: "gdgjp-wiki",
      main: "index.js",
      keep_vars: true,
      vars: { APP_URL: "https://wiki.gdgs.jp", SCOPE: "https://gdgs.jp/scopes/chapters" },
      routes: [{ pattern: "wiki.gdgs.jp/*", zone_name: "gdgs.jp" }],
      triggers: { crons: ["0 * * * *"] },
      d1_databases: [
        {
          binding: "DB",
          database_name: "gdgjp-wiki-db",
          database_id: "prod-d1",
          migrations_dir: "../../migrations",
        },
      ],
      kv_namespaces: [{ binding: "KV", id: "prod-kv" }],
      r2_buckets: [{ binding: "BUCKET", bucket_name: "gdgjp-wiki-storage" }],
      queues: {
        producers: [{ binding: "Q", queue: "gdgjp-wiki-source-fetch" }],
        consumers: [{ queue: "gdgjp-wiki-source-fetch", max_batch_size: 1 }],
      },
      services: [{ binding: "ACCOUNTS", service: "gdgjp-accounts", remote: true }],
      durable_objects: { bindings: [{ name: "COLLAB_DO", class_name: "CollabDurableObject" }] },
      workflows: [{ name: "gdgjp-wiki-generation", binding: "W", class_name: "Phase" }],
      ai_search_namespaces: [{ binding: "KNOWLEDGE", namespace: "gdgjp-knowledge" }],
      analytics_engine_datasets: [{ binding: "CLICKS_AE" }],
      vectorize: [],
      cloudchamber: {},
    },
    {
      slot: "stg-1",
      hosts: ["wiki.gdgs.jp"],
      resources,
      workerNames: new Set(["gdgjp-wiki", "gdgjp-accounts"]),
      extraVars: { AI_GATEWAY_BASE_URL: "https://gateway.example", APP_URL: "ignored" },
      varOverrides: { GOOGLE_CLIENT_ID: "staging-client" },
    },
  );
  assert.equal(output.name, "gdgjp-wiki-stg-1");
  assert.deepEqual(output.vars, {
    AI_GATEWAY_BASE_URL: "https://gateway.example",
    APP_URL: "https://wiki.stg1.gdgs.jp",
    SCOPE: "https://gdgs.jp/scopes/chapters",
    GOOGLE_CLIENT_ID: "staging-client",
    STAGING_SLOT: "stg-1",
  });
  assert.deepEqual(output.routes, [{ pattern: "wiki.stg1.gdgs.jp", custom_domain: true }]);
  assert.deepEqual(output.triggers, { crons: ["0 * * * *"] });
  assert.equal(output.workers_dev, false);
  assert.deepEqual(output.d1_databases, [
    {
      binding: "DB",
      database_name: "gdgjp-wiki-db-stg-1",
      database_id: "staging-d1",
      migrations_dir: "../../migrations",
    },
  ]);
  assert.deepEqual(output.kv_namespaces, [{ binding: "KV", id: "staging-kv" }]);
  assert.equal(output.r2_buckets[0].bucket_name, "gdgjp-wiki-storage-stg-1");
  assert.equal(output.queues.producers[0].queue, "gdgjp-wiki-source-fetch-stg-1");
  assert.equal(output.queues.consumers[0].queue, "gdgjp-wiki-source-fetch-stg-1");
  assert.deepEqual(output.services, [{ binding: "ACCOUNTS", service: "gdgjp-accounts-stg-1" }]);
  assert.equal(output.workflows[0].name, "gdgjp-wiki-generation-stg-1");
  assert.equal(output.ai_search_namespaces[0].namespace, "gdgjp-knowledge-stg-1");
  assert.equal(output.analytics_engine_datasets[0].dataset, "CLICKS_AE-stg-1");
  assert.equal(output.keep_vars, true);
  assert.equal(JSON.stringify(output).includes("prod-"), false);
});

test("unknown non-empty bindings stop the deploy instead of sharing production state", () => {
  assert.throws(
    () =>
      rewriteWorkerConfig(
        { name: "gdgjp-x", services: [{ binding: "R", service: "gdgjp-discord-relay" }] },
        { slot: "stg-1", hosts: ["x.gdgs.jp"], resources, workerNames: new Set(["gdgjp-x"]) },
      ),
    /gdgjp-discord-relay, which has no staging copy, would reach production/,
  );
  assert.throws(
    () =>
      rewriteWorkerConfig(
        { name: "gdgjp-x", hyperdrive: [{ binding: "H", id: "prod" }] },
        { slot: "stg-1", hosts: ["x.gdgs.jp"], resources, workerNames: new Set() },
      ),
    /does not know how to isolate "hyperdrive"/,
  );
  assert.throws(
    () =>
      rewriteWorkerConfig(
        { name: "gdgjp-x", d1_databases: [{ database_name: "missing", database_id: "p" }] },
        { slot: "stg-1", hosts: ["x.gdgs.jp"], resources, workerNames: new Set() },
      ),
    /missing-stg-1 does not exist/,
  );
});

test("required resources list every slot-owned name a config needs", () => {
  assert.deepEqual(
    requiredResources(
      {
        name: "gdgjp-a",
        d1_databases: [{ database_name: "a-db" }],
        kv_namespaces: [
          { binding: "CACHE", id: "kv1" },
          { binding: "NEW_STORE", id: "00000000000000000000000000000000" },
        ],
        r2_buckets: [{ bucket_name: "b" }],
        queues: {
          producers: [{ queue: "q" }],
          consumers: [{ queue: "q", dead_letter_queue: "dlq" }],
        },
        ai_search_namespaces: [{ namespace: "n" }],
      },
      "stg-2",
      { kv1: "a-cache" },
    ),
    {
      d1: ["a-db-stg-2"],
      kv: ["a-cache-stg-2", "gdgjp-a-new-store-stg-2"],
      r2: ["b-stg-2"],
      queues: ["q-stg-2", "dlq-stg-2"],
      aiSearchNamespaces: ["n-stg-2"],
    },
  );
});

test("imports recreate tables before data and virtual tables, triggers last", () => {
  const schema = classifySchema([
    { type: "table", name: "pages", sql: "CREATE TABLE pages (id TEXT)" },
    { type: "table", name: "d1_migrations", sql: "CREATE TABLE d1_migrations (id INTEGER)" },
    { type: "table", name: "sqlite_sequence", sql: "CREATE TABLE sqlite_sequence(name,seq)" },
    { type: "table", name: "_cf_KV", sql: "CREATE TABLE _cf_KV (key TEXT)" },
    {
      type: "table",
      name: "pages_fts",
      sql: "CREATE VIRTUAL TABLE pages_fts USING fts5(page_id UNINDEXED, title)",
    },
    { type: "table", name: "pages_fts_data", sql: "CREATE TABLE 'pages_fts_data'(id)" },
    { type: "table", name: "pages_fts_config", sql: "CREATE TABLE 'pages_fts_config'(k)" },
    { type: "index", name: "sqlite_autoindex_pages_1", sql: null },
    { type: "index", name: "pages_id", sql: "CREATE INDEX pages_id ON pages(id)" },
    {
      type: "trigger",
      name: "pages_fts_insert",
      sql: "CREATE TRIGGER pages_fts_insert AFTER INSERT ON pages BEGIN SELECT 1; END",
    },
  ]);
  assert.deepEqual(
    schema.tables.map(({ name }) => name),
    ["pages", "d1_migrations"],
  );
  assert.deepEqual(
    schema.virtualTables.map(({ name }) => name),
    ["pages_fts"],
  );
  const sql = composeImport({
    schema,
    data: "PRAGMA defer_foreign_keys=TRUE;\nINSERT INTO \"pages\" VALUES('p1');",
    virtualRows: { pages_fts: [{ rowid: 7, page_id: "p1", title: "It's" }] },
  });
  const order = [
    "PRAGMA defer_foreign_keys=TRUE;",
    "CREATE TABLE pages",
    "CREATE TABLE d1_migrations",
    "CREATE INDEX pages_id",
    'INSERT INTO "pages"',
    "CREATE VIRTUAL TABLE pages_fts",
    `INSERT INTO "pages_fts" ("rowid", "page_id", "title") VALUES (7, 'p1', 'It''s');`,
    "CREATE TRIGGER pages_fts_insert",
  ].map((fragment) => sql.indexOf(fragment));
  assert.ok(
    order.every((index) => index >= 0),
    sql,
  );
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
  );
  assert.equal(sql.match(/PRAGMA defer_foreign_keys/g).length, 1);
});

test("SQL literals encode text, numbers, null and blobs", () => {
  assert.equal(sqlLiteral(null), "NULL");
  assert.equal(sqlLiteral(3), "3");
  assert.equal(sqlLiteral("a'b"), "'a''b'");
  assert.equal(sqlLiteral([0, 255]), "X'00ff'");
  assert.throws(() => sqlLiteral(Number.NaN));
});

test("copied OAuth clients redirect to the slot's relying parties", () => {
  const sql = oauthRedirectRewriteSql("stg-3");
  assert.match(sql, /replace\(replace\("redirectUris", '\.gdgs\.jp', '\.stg3\.gdgs\.jp'\)/);
  assert.match(sql, /'\/\/gdgs\.jp', '\/\/stg3\.gdgs\.jp'/);
  assert.match(sql, /^UPDATE "oauthClient"/);
});

test("staging covers every Cloudflare deploy target, including live-checkin", () => {
  const apps = stagingApps();
  const names = apps.map(({ app }) => app);
  assert.ok(names.includes("accounts"));
  assert.ok(names.includes("live-checkin"));
  assert.equal(apps.find(({ app }) => app === "live-checkin").worker, "gdgjp-live-checkin");
  assert.ok(!names.includes("tinyurl-gateway"));
  for (const app of RELYING_PARTY_APPS) assert.ok(names.includes(app), app);
  const environment = e2eEnvironment("stg-2");
  assert.equal(environment.E2E_ACCOUNTS_URL, "https://accounts.stg2.gdgs.jp");
  assert.equal(environment.E2E_ACCOUNTS_D1, "remote:gdgjp-accounts-db-stg-2");
  const relyingParties = environment.E2E_RP_URLS.split(",").map((url) => new URL(url));
  assert.ok(relyingParties.some((url) => url.origin === "https://url.stg2.gdgs.jp"));
  assert.ok(relyingParties.every((url) => url.hostname.endsWith(".stg2.gdgs.jp")));
});

test("JSONC configs keep URLs inside strings while dropping comments", () => {
  assert.deepEqual(
    parseJsonc('{\n  // note\n  "a": "https://x.example/y", /* c */ "b": [1, 2,],\n}'),
    { a: "https://x.example/y", b: [1, 2] },
  );
});

const repo = "gdg-jp/gdgjp";
const base = { repo, mainSha: "main-sha" };

test("a deploy label claims its slot for the PR head", () => {
  assert.deepEqual(
    selectTargets({
      ...base,
      event: "pull_request",
      action: "labeled",
      label: "E-deploy-stg2",
      pr: 12,
      headSha: "head",
      headRepo: repo,
    }),
    [{ slot: "stg-2", ref: "head", pr: "12" }],
  );
  for (const label of ["bug", "E-deploy-stg9"])
    assert.deepEqual(
      selectTargets({
        ...base,
        event: "pull_request",
        action: "labeled",
        label,
        pr: 1,
        headSha: "h",
        headRepo: repo,
      }),
      [],
    );
  assert.deepEqual(
    selectTargets({
      ...base,
      event: "pull_request",
      action: "labeled",
      label: "E-deploy-stg1",
      pr: 3,
      headSha: "h",
      headRepo: "someone/fork",
    }),
    [],
  );
});

test("a deploy label on a fork PR is reported instead of deployed", () => {
  const labeled = { event: "pull_request", action: "labeled", label: "E-deploy-stg2", repo };
  assert.equal(forkRejection({ ...labeled, headRepo: "someone/fork" }), "stg-2");
  assert.equal(forkRejection({ ...labeled, headRepo: repo }), "");
  assert.equal(forkRejection({ ...labeled, label: "bug", headRepo: "someone/fork" }), "");
  assert.equal(forkRejection({ ...labeled, action: "closed", headRepo: "someone/fork" }), "");
  const body = forkComment({ slot: "stg-2", headRepo: "someone/fork", repo });
  assert.match(body, /`stg-2` にデプロイしませんでした/);
  assert.match(body, /someone\/fork/);
});

test("deploy comments lead with the result and fold the app URLs", () => {
  const hosts = parseHosts(
    "noise\naccounts https://accounts.stg2.gdgs.jp\nqr https://qr.stg2.gdgs.jp\n",
  );
  assert.deepEqual(hosts, [
    { app: "accounts", url: "https://accounts.stg2.gdgs.jp" },
    { app: "qr", url: "https://qr.stg2.gdgs.jp" },
  ]);
  const input = {
    slot: "stg-2",
    sha: "f1ecee7b826930a94a83e30603848e7768d482fe",
    repo,
    server: "https://github.com",
    runId: "42",
    hosts,
  };
  const ok = deployComment({ ...input, result: "success" });
  assert.match(ok, /^### ✅ Staging `stg-2` にデプロイしました\n/);
  assert.match(ok, /\[`f1ecee7`\]\(https:\/\/github.com\/gdg-jp\/gdgjp\/commit\/f1ecee7b/);
  assert.match(ok, /\| accounts \| https:\/\/accounts.stg2.gdgs.jp \|/);
  assert.match(
    ok,
    /<summary>アプリの URL（1 件）<\/summary>[\s\S]*\| qr \| https:\/\/qr.stg2.gdgs.jp \|/,
  );
  assert.doesNotMatch(ok, /Playwright/);
  const failed = deployComment({ ...input, result: "failure", hosts: [] });
  assert.match(failed, /^### ❌ Staging `stg-2` へのデプロイに失敗しました/);
  assert.match(failed, /Playwright/);
  assert.doesNotMatch(failed, /<details>/);
});

test("slots return to main when their PR closes and follow main while idle", () => {
  const current = { "stg-1": { sha: "a", pr: "7" }, "stg-2": { sha: "b", pr: "" } };
  assert.deepEqual(
    selectTargets({ ...base, event: "pull_request", action: "closed", pr: 7, current }),
    [{ slot: "stg-1", ref: "main-sha", pr: "" }],
  );
  assert.deepEqual(
    selectTargets({ ...base, event: "push", current }).map(({ slot }) => slot),
    ["stg-2", "stg-3"],
  );
  assert.deepEqual(selectTargets({ ...base, event: "schedule", current }), [
    { slot: "stg-1", ref: "a", pr: "7" },
    { slot: "stg-2", ref: "main-sha", pr: "" },
    { slot: "stg-3", ref: "main-sha", pr: "" },
  ]);
});

test("first deploys drop bindings to Workers that do not exist yet", () => {
  const config = {
    name: "gdgjp-wiki-stg-1",
    services: [
      { binding: "ACCOUNTS", service: "gdgjp-accounts-stg-1" },
      { binding: "AGENT", service: "gdgjp-agent-stg-1" },
    ],
    durable_objects: {
      bindings: [
        { name: "COLLAB_DO", class_name: "Collab" },
        { name: "REMOTE", class_name: "R", script_name: "gdgjp-agent-stg-1" },
      ],
    },
    workflows: [{ name: "w", binding: "W", class_name: "C" }],
  };
  assert.deepEqual(workerTargets(config), ["gdgjp-accounts-stg-1", "gdgjp-agent-stg-1"]);
  const bootstrap = withoutWorkerTargets(config, ["gdgjp-agent-stg-1"]);
  assert.deepEqual(
    bootstrap.services.map(({ service }) => service),
    ["gdgjp-accounts-stg-1"],
  );
  assert.deepEqual(
    bootstrap.durable_objects.bindings.map(({ name }) => name),
    ["COLLAB_DO"],
  );
  assert.equal(bootstrap.workflows.length, 1);
});

test("staging turns off notifications that would reach people in copied data", () => {
  const meet = rewriteWorkerConfig(
    { name: "gdgjp-meet", vars: { CALENDAR_SEND_UPDATES: "all" } },
    { slot: "stg-1", hosts: ["meet.gdgs.jp"], resources, workerNames: new Set() },
  );
  assert.equal(meet.vars.CALENDAR_SEND_UPDATES, "none");
  const accounts = rewriteWorkerConfig(
    { name: "gdgjp-accounts", vars: { EMAIL_FROM: "GDG Japan <noreply@gdgs.jp>" } },
    { slot: "stg-1", hosts: ["accounts.gdgs.jp"], resources, workerNames: new Set() },
  );
  assert.match(accounts.vars.EMAIL_FROM, /onboarding@resend\.dev/);
});

test("imports insert parent rows before the rows that reference them", () => {
  assert.deepEqual(
    dependencyOrder(["link_tags", "tags", "links", "folders"], {
      link_tags: ["tags", "links"],
      links: ["folders"],
      folders: ["folders"],
    }),
    ["tags", "folders", "links", "link_tags"],
  );
  const data = [
    "PRAGMA defer_foreign_keys=TRUE;",
    `INSERT INTO "link_tags" VALUES('l1','t1');`,
    `INSERT INTO "links" VALUES('l1','line one;`,
    `line two ''quoted''');`,
    `INSERT INTO "tags" VALUES('t1');`,
    `INSERT INTO "sqlite_sequence" VALUES('links',3);`,
  ].join("\n");
  const ordered = splitStatements(orderInserts(data, ["tags", "links", "link_tags"]));
  assert.deepEqual(
    ordered.map((statement) => /INTO "([^"]+)"/.exec(statement)[1]),
    ["tags", "links", "link_tags", "sqlite_sequence"],
  );
  assert.match(ordered[1], /line one;\nline two ''quoted''/);
});

test("self-referencing rows are inserted parent first", () => {
  const rows = [
    `INSERT INTO "items" ("id","parent_id","note") VALUES(3,2,'c, (x)');`,
    `INSERT INTO "items" ("id","parent_id","note") VALUES(2,1,'it''s');`,
    `INSERT INTO "items" ("id","parent_id","note") VALUES(1,NULL,'root');`,
    `INSERT INTO "items" ("id","parent_id","note") VALUES(4,NULL,'other');`,
  ];
  assert.deepEqual(
    orderSelfReferences(rows, [{ from: "parent_id", to: "id" }]).map(
      (statement) => parseInsert(statement).row.id,
    ),
    ["1", "2", "3", "4"],
  );
  assert.deepEqual(parseInsert(rows[0]).row, { id: "3", parent_id: "2", note: "c, (x)" });
});

test("cycles through nullable references insert NULL first and restore it afterwards", () => {
  const info = {
    campaigns: {
      keys: [{ table: "assets", from: "cover_asset_id", to: "id" }],
      columns: [
        { name: "id", notnull: 0, pk: 1 },
        { name: "cover_asset_id", notnull: 0, pk: 0 },
      ],
    },
    assets: {
      keys: [{ table: "campaigns", from: "campaign_id", to: "id" }],
      columns: [
        { name: "id", notnull: 0, pk: 1 },
        { name: "campaign_id", notnull: 1, pk: 0 },
      ],
    },
  };
  const plan = planInsertOrder(["assets", "campaigns"], info);
  assert.deepEqual(plan.order, ["campaigns", "assets"]);
  assert.deepEqual(plan.deferred, { campaigns: ["cover_asset_id"] });
  const sql = orderInserts(
    [
      `INSERT INTO "assets" ("id","campaign_id") VALUES(9,1);`,
      `INSERT INTO "campaigns" ("id","cover_asset_id") VALUES(1,9);`,
    ].join("\n"),
    plan,
  );
  assert.deepEqual(splitStatements(sql), [
    `INSERT INTO "campaigns" ("id","cover_asset_id") VALUES(1,NULL);`,
    `INSERT INTO "assets" ("id","campaign_id") VALUES(9,1);`,
    `UPDATE "campaigns" SET "cover_asset_id" = 9 WHERE "id" = 1;`,
  ]);
  info.campaigns.columns[1].notnull = 1;
  assert.throws(() => planInsertOrder(["assets", "campaigns"], info), /cycle through NOT NULL/);
});

test("trigger bodies stay one statement", () => {
  assert.deepEqual(
    splitStatements(
      "CREATE TRIGGER t AFTER DELETE ON a BEGIN DELETE FROM b; UPDATE c SET x = 'END;'; END;\nSELECT 1;",
    ),
    [
      "CREATE TRIGGER t AFTER DELETE ON a BEGIN DELETE FROM b; UPDATE c SET x = 'END;'; END;",
      "SELECT 1;",
    ],
  );
});

test("comments in schema SQL do not open strings or end statements", () => {
  assert.deepEqual(
    splitStatements(
      'CREATE TABLE t (\n  -- JSON [{ "s": 1 }]; note\n  a TEXT /* it\'s; */\n);\nSELECT 1;',
    ),
    ['CREATE TABLE t (\n  -- JSON [{ "s": 1 }]; note\n  a TEXT /* it\'s; */\n);', "SELECT 1;"],
  );
});

test("copied relying-party identities follow the slot's issuer", () => {
  const columns = issuerColumns({
    user: ["id", "email", "oidc_issuer", "oidc_subject"],
    oidc_session: ["id", "issuer"],
    links: ["id"],
  });
  assert.deepEqual(columns, [
    { table: "user", column: "oidc_issuer" },
    { table: "oidc_session", column: "issuer" },
  ]);
  assert.deepEqual(issuerRewriteSql(columns.slice(0, 1), "stg-2"), [
    `UPDATE "user" SET "oidc_issuer" = 'https://accounts.stg2.gdgs.jp' WHERE "oidc_issuer" = 'https://accounts.gdgs.jp';`,
  ]);
});

test("each slot sits behind one Access application for gdg-jp members and CI", () => {
  const body = applicationBody({ slot: "stg-2", identityProviderId: "idp", serviceTokenId: "tok" });
  assert.equal(body.name, "GDG staging stg2");
  assert.deepEqual(
    body.destinations.map(({ uri }) => uri),
    ["*.stg2.gdgs.jp", "stg2.gdgs.jp"],
  );
  assert.deepEqual(body.allowed_idps, ["idp"]);
  assert.deepEqual(
    body.policies.map(({ decision, include }) => [decision, Object.keys(include[0])[0]]),
    [
      ["non_identity", "service_token"],
      ["allow", "github-organization"],
    ],
  );
  assert.equal(body.policies[1].include[0]["github-organization"].name, "gdg-jp");
});

test("trigger bodies with CASE expressions stay one statement", () => {
  const sql = `CREATE TRIGGER t AFTER UPDATE ON c WHEN NEW.x = 1 BEGIN
  DELETE FROM v WHERE CASE WHEN json_valid(value) THEN 1 ELSE 0 END;
  DELETE FROM w WHERE "end" = 'CASE';
END;
SELECT 1;`;
  assert.deepEqual(splitStatements(sql), [sql.slice(0, sql.indexOf("\nSELECT")), "SELECT 1;"]);
});

test("every Accounts migration replays statement by statement", () => {
  const directory = "apps/accounts/migrations";
  const database = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSorted(directory))
      for (const statement of splitStatements(readFileSync(join(directory, file), "utf8")))
        database.exec(statement);
    const triggers = database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'developer_client%'",
      )
      .all()
      .map(({ name }) => name);
    assert.ok(triggers.includes("developer_client_revocation_purges_grants"));
  } finally {
    database.close();
  }
});

function readdirSorted(directory) {
  return readdirSync(directory)
    .filter((file) => file.endsWith(".sql"))
    .sort();
}

test("Workers new to production take their hosts from their own routes", () => {
  assert.deepEqual(
    routeHosts({
      name: "gdgjp-x",
      routes: [{ pattern: "translate.gdgs.jp", custom_domain: true }, "x.gdgs.jp/*"],
    }),
    ["translate.gdgs.jp", "x.gdgs.jp"],
  );
  assert.throws(
    () => routeHosts({ name: "gdgjp-x", routes: ["x.gdgs.jp/api/*"] }),
    /staging maps hosts only/,
  );
  assert.deepEqual(routeHosts({ name: "gdgjp-x" }), []);
});

test("a migration changed or dropped after it was applied is drift", () => {
  const files = { "0001_a.sql": "h1", "0002_b.sql": "h2" };
  assert.deepEqual(
    migrationDrift({ applied: ["0001_a.sql"], ledger: { "0001_a.sql": "h1" }, files }),
    [],
  );
  assert.deepEqual(migrationDrift({ applied: ["0001_a.sql"], ledger: {}, files }), []);
  assert.deepEqual(
    migrationDrift({
      applied: ["0001_a.sql", "0002_b.sql", "0003_pr_only.sql"],
      ledger: { "0002_b.sql": "draft" },
      files,
    }),
    ["0002_b.sql changed after it was applied", "0003_pr_only.sql is applied but not in this ref"],
  );
});

test("first-party clients new in a PR get a slot row with slot redirects", () => {
  const rows = firstPartyClientRows(
    {
      LIVE_TRANSLATE_CLIENT_ID: "live-translate",
      LIVE_TRANSLATE_REDIRECT_URLS: "https://translate.stg1.gdgs.jp/api/auth/callback/gdgjp",
      WIKI_CLIENT_ID: "wiki",
    },
    [
      "LIVE_TRANSLATE_CLIENT_SECRET",
      "WIKI_CLIENT_SECRET",
      "GOOGLE_CLIENT_SECRET",
      "BETTER_AUTH_SECRET",
    ],
    (name) =>
      name === "GOOGLE_CLIENT_SECRET"
        ? null
        : name
            .replace(/_CLIENT_SECRET$/, "")
            .toLowerCase()
            .replaceAll("_", "-"),
  );
  assert.deepEqual(rows, [
    {
      clientId: "live-translate",
      secretName: "LIVE_TRANSLATE_CLIENT_SECRET",
      redirectUris: ["https://translate.stg1.gdgs.jp/api/auth/callback/gdgjp"],
    },
  ]);
  const { sql, params } = firstPartyClientInsert({
    id: "id-1",
    clientId: "live-translate",
    secretHash: "hash",
    redirectUris: rows[0].redirectUris,
    now: "2026-12-12T00:00:00.000Z",
  });
  assert.match(sql, /ON CONFLICT\("clientId"\) DO NOTHING/);
  assert.equal(params[1], "live-translate");
  assert.deepEqual(JSON.parse(params[8]), ["https://translate.stg1.gdgs.jp/signin"]);
  assert.equal(sql.split("?").length - 1, params.length);
});

test("apps a PR adds reach staging through the build manifest, validated", () => {
  const source = mkdtempSync(join(tmpdir(), "gdgjp-staging-manifest-"));
  try {
    const app = join(source, "apps", "newapp");
    mkdirSync(app, { recursive: true });
    writeFileSync(join(app, "package.json"), JSON.stringify({ name: "@gdgjp/newapp" }));
    writeFileSync(
      join(app, "wrangler.toml"),
      'name = "gdgjp-newapp"\n[vars]\nAPP_URL = "https://new.gdgs.jp"\nIDP_CLIENT_ID = "newapp"\n',
    );
    writeFileSync(
      join(app, ".dev.vars.example"),
      '# Secrets\nRP_SESSION_SECRET=""\nIDP_CLIENT_SECRET=""\nAPP_URL=http://localhost\n  IDP_CLIENT_ID=newapp\n',
    );
    assert.deepEqual(declaredSecretNames(app, { APP_URL: "x", IDP_CLIENT_ID: "newapp" }), [
      "IDP_CLIENT_SECRET",
      "RP_SESSION_SECRET",
    ]);
    writeManifest(
      [
        {
          app: "newapp",
          workspace: "@gdgjp/newapp",
          directory: app,
          base: { vars: { APP_URL: "x", IDP_CLIENT_ID: "newapp" } },
        },
      ],
      source,
    );
    const path = join(source, ".staging-manifest.json");
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    manifest.apps.push(
      { app: "../escape", workspace: "@gdgjp/escape" },
      { app: "missing", workspace: "@gdgjp/missing" },
      { app: "accounts", workspace: "@gdgjp/accounts" },
    );
    manifest.declaredSecrets.newapp.push("bad name");
    writeFileSync(path, JSON.stringify(manifest));
    assert.deepEqual(readManifest(source).declaredSecrets, {
      newapp: ["IDP_CLIENT_SECRET", "RP_SESSION_SECRET"],
    });
    const targets = deployTargets(source).map(({ app }) => app);
    assert.equal(targets.at(-1), "newapp");
    assert.equal(targets.filter((name) => name === "accounts").length, 1);
    assert.ok(!targets.includes("../escape") && !targets.includes("missing"));
  } finally {
    rmSync(source, { recursive: true, force: true });
  }
});
