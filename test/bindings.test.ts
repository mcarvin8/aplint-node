import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { lint, lintSource, rules, runCli, version } from "@mcarvin/aplint";
import { expect, test } from "vitest";

const apex = "class Example { void run(){ try { work(); } catch (Exception e) {} } }";
const flow =
  '<?xml version="1.0"?>\n<Flow><label>No description</label><startElementReference>Begin</startElementReference></Flow>';
const cli = (...args: string[]) =>
  spawnSync(process.execPath, ["bin/aplint.cjs", ...args], { encoding: "utf8" });

test("exposes the embedded version and filters rule metadata", () => {
  expect(cli("--version").stdout.trim()).toBe(`aplint ${version()}`);
  expect(rules({ isolated: true })).toHaveLength(171);
  expect(rules({ isolated: true, select: ["graph"] })).toHaveLength(3);
  expect(rules({ isolated: true, select: ["metadata"] })).toHaveLength(10);
  expect(rules({ isolated: true, select: ["aura"] })).toHaveLength(5);
  expect(rules({ isolated: true, select: ["locker"] })).toHaveLength(3);
  expect(rules({ isolated: true, select: ["lwc"] })).toHaveLength(48);
  expect(rules({ isolated: true, select: ["appexchange"] })).toHaveLength(13);
  expect(rules({ select: ["regex"], ignore: ["AL901"], isolated: true })).toHaveLength(5);
  expect(rules({ select: ["AL401"], isolated: true })[0]).toMatchObject({
    code: "AL401",
    name: "EmptyCatchBlock",
    category: "errorprone",
  });
  expect(() => rules({ select: ["NoSuchRule"] })).toThrow(/unknown rule selector/);
});

test("checks metadata references only for types declared complete", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-metadata-"));
  try {
    const config = join(dir, "aplint.toml");
    const src = join(dir, "src");
    mkdirSync(src);
    writeFileSync(join(dir, "sfdx-project.json"), '{"packageDirectories":[{"path":"src"}]}');
    const path = join(src, "Team.permissionset-meta.xml");
    const source =
      "<PermissionSet><classAccesses><apexClass>Service</apexClass></classAccesses></PermissionSet>";
    writeFileSync(path, source);
    const options = { paths: [path], select: ["metadata"] };
    expect((await lint({ ...options, isolated: true })).diagnostics).toEqual([]);
    writeFileSync(config, "[metadata]\ncomplete-apex-classes = true\n");
    expect((await lint({ ...options, config })).diagnostics).toMatchObject([
      { code: "MD001", category: "metadata" },
    ]);
    writeFileSync(join(src, "Service.cls"), "public class Service {}");
    expect((await lint({ ...options, config })).diagnostics).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("follows a typed Apex helper across files only when graph rules are enabled", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-graph-"));
  try {
    writeFileSync(join(dir, "Writer.cls"), "class Writer { void save(Account a){ update a; } }");
    writeFileSync(
      join(dir, "Caller.cls"),
      "class Caller { void run(Writer helper, List<Account> rows){ for(Account row : rows){ helper.save(row); } } }",
    );
    const options = { paths: [dir], isolated: true };
    const defaults = await lint(options);
    expect(defaults.diagnostics.some((hit) => hit.category === "graph")).toBe(false);
    const result = await lint({ ...options, select: ["graph"] });
    expect(result.diagnostics).toMatchObject([
      {
        code: "GE002",
        category: "graph",
        message: expect.stringContaining("writer.save:1 -> DML"),
      },
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("resolves LWC parent fields and package dependencies outside the scan paths", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-relationships-"));
  try {
    const config = join(dir, "aplint.toml");
    writeFileSync(
      config,
      "[metadata]\ncomplete-custom-fields=true\ncheck-package-dependencies=true\n",
    );
    const bundle = join(dir, "ui", "lwc", "panel");
    const fields = join(dir, "core", "objects", "Contact", "fields");
    mkdirSync(bundle, { recursive: true });
    mkdirSync(fields, { recursive: true });
    writeFileSync(
      join(bundle, "panel.js"),
      "import region from '@salesforce/schema/Contact.Parent__r.Region__c';",
    );
    writeFileSync(
      join(fields, "Parent__c.field-meta.xml"),
      "<CustomField><referenceTo>Account</referenceTo></CustomField>",
    );
    const check = async (dependencies: { package: string }[]) => {
      writeFileSync(
        join(dir, "sfdx-project.json"),
        JSON.stringify({
          packageDirectories: [
            { path: "ui", package: "UI", dependencies },
            { path: "core", package: "Core" },
          ],
        }),
      );
      return (await lint({ paths: [bundle], config, select: ["metadata"] })).diagnostics;
    };
    expect(await check([])).toMatchObject([
      { code: "MD010", message: expect.stringContaining("package 'Core'") },
    ]);
    const deps = [{ package: "Core" }];
    expect(await check(deps)).toMatchObject([
      { code: "MD010", message: expect.stringContaining("Account.Region__c") },
    ]);
    const account = join(dir, "core", "objects", "Account", "fields");
    mkdirSync(account, { recursive: true });
    writeFileSync(join(account, "Region__c.field-meta.xml"), "<CustomField/>");
    expect(await check(deps)).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("checks Aura bundles and keeps Locker opt-in", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-aura-"));
  try {
    const bundle = join(dir, "aura", "Card");
    mkdirSync(bundle, { recursive: true });
    const path = join(bundle, "CardController.js");
    const source = "$A.getEvt('c:Ready');\nwindow.top;";
    writeFileSync(path, source);
    expect(await lintSource({ path, source, isolated: true })).toMatchObject([{ code: "AU003" }]);
    const options = { select: ["aura", "locker"], isolated: true };
    const report = await lint({ paths: [dir], ...options });
    expect(report.diagnostics).toMatchObject([
      { code: "AU003", category: "aura", line: 1 },
      { code: "AU008", category: "locker", line: 2 },
    ]);
    expect(await lintSource({ path, source, ...options })).toEqual(report.diagnostics);
    const result = cli("check", dir, "--isolated", "--select", "aura,locker", "--format", "json");
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout)).toEqual(report.diagnostics);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test.each(["js", "ts"])("checks LWC .%s bundles across the CLI and both lint APIs", async (ext) => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-lwc-"));
  try {
    const bundle = join(dir, "lwc", "panel");
    mkdirSync(bundle, { recursive: true });
    const path = join(bundle, `panel.${ext}`);
    const call = ext === "ts" ? "export function run(): void { find('Acme'); }" : "find('Acme');";
    const source = [
      "import find from '@salesforce/apex/Search.find';",
      call,
      "new Event('change');",
    ].join("\n");
    writeFileSync(path, source);
    writeFileSync(join(dir, `outside.${ext}`), source);
    writeFileSync(join(bundle, "types.d.ts"), "import 'wire-service';");
    writeFileSync(join(bundle, "view.tsx"), source);
    const options = { select: ["lwc"], isolated: true };
    const report = await lint({ paths: [dir], ...options });
    expect(report.filesChecked).toBe(1);
    expect(report.diagnostics).toMatchObject([
      { code: "LT004", category: "lwc", line: 2 },
      { code: "LW019", category: "lwc", line: 3 },
    ]);
    expect(await lintSource({ path, source, ...options })).toEqual(report.diagnostics);
    const result = cli("check", dir, "--isolated", "--select", "lwc", "--format", "json");
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout)).toEqual(report.diagnostics);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("checks Apex, Flow and text concurrently", async () => {
  const cases = [
    ["Installer.cls", "global class Installer implements InstallHandler {}", "AL003", 1],
    ["Example.cls", apex, "AL401", 1],
    ["Example.flow-meta.xml", flow, "AL705", 2],
    ["notes.md", "blacklist", "AL903", 1],
  ] as const;
  await Promise.all(
    cases.map(async ([path, source, code, line]) => {
      const findings = await lintSource({ path, source, select: [code], isolated: true });
      expect(findings[0]).toMatchObject({ path, code, line });
    }),
  );
});

test("matches CLI JSON and handles configuration, filtering and manifests", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-node-"));
  try {
    const config = join(dir, "aplint.toml");
    const path = join(dir, "Example.cls");
    const manifest = join(dir, "package.xml");
    writeFileSync(path, apex);
    writeFileSync(config, "select = ['AL401']\n[per-file-ignores]\n'Ignored.cls' = ['AL401']\n");
    writeFileSync(
      manifest,
      "<Package><types><members>Example</members><members>Missing</members><name>ApexClass</name></types></Package>",
    );
    const result = await lint({ paths: [dir], config, manifests: [manifest] });
    expect(result.filesChecked).toBe(1);
    expect(result.warnings[0]).toContain("Missing");
    expect(result.diagnostics).toHaveLength(1);
    expect(await lintSource({ path: join(dir, "Ignored.cls"), source: apex, config })).toEqual([]);
    const args = ["check", dir, "--manifest", manifest, "--config", config, "--format", "json"];
    const child = cli(...args);
    expect(child.status).toBe(1);
    expect(JSON.parse(child.stdout)).toEqual(result.diagnostics);
    expect(child.stderr).toContain("Missing");
    expect(cli(...args, "--exit-zero").status).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reports errors without exiting the host", async () => {
  await expect(lint({ paths: [] })).rejects.toThrow(/paths/);
  await expect(lint({ paths: ["."], isolated: true, config: "unused" })).rejects.toThrow(
    /mutually exclusive/,
  );
  await expect(lintSource({ path: "X.cls", source: "", select: ["BadSelector"] })).rejects.toThrow(
    /unknown rule/,
  );
  expect(cli("--bad-flag").status).toBe(2);
  expect(() => runCli(["rules", "--select", "NoSuchRule"])).toThrow(/unknown rule selector/);
  expect(version()).toBe("0.15.1");
});

test("the CLI reuses cached findings and refreshes edited files", () => {
  const cwd = mkdtempSync(join(tmpdir(), "aplint-cache-"));
  try {
    const check = () =>
      spawnSync(
        process.execPath,
        [
          join(process.cwd(), "bin/aplint.cjs"),
          "check",
          "Example.cls",
          "--isolated",
          "--select",
          "AL401",
          "--cache",
          "--stats",
        ],
        { cwd, encoding: "utf8" },
      );
    const file = join(cwd, "Example.cls");
    writeFileSync(file, apex);
    const cold = check();
    expect(cold.status).toBe(1);
    expect(cold.stdout).toContain("AL401");
    expect(cold.stderr).toContain("misses=1");
    const warm = check();
    expect(warm.status).toBe(1);
    expect(warm.stdout).toBe(cold.stdout);
    expect(warm.stderr).toContain("hits=1");
    writeFileSync(file, "class Example {}");
    const edited = check();
    expect(edited.status).toBe(0);
    expect(edited.stderr).toContain("misses=1");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("lists custom rules and applies severity overrides across both lint APIs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-rules-"));
  try {
    const config = join(dir, "aplint.toml");
    const path = join(dir, "Example.cls");
    const source = `${apex}\n// TODO`;
    writeFileSync(path, source);
    writeFileSync(
      config,
      `select = ["AL401", "NoTodo"]
[rules.AL401]
severity = "info"
[[regex]]
name = "NoTodo"
pattern = "TODO"
files = ["*.cls"]
message = "Resolve this"
severity = "error"
[per-file-ignores]
"Ignored.cls" = ["NoTodo"]
`,
    );
    expect(rules({ config }).map((r) => r.code)).toEqual(["AL401", "NoTodo"]);
    expect(rules({ config, select: ["NoTodo"] })[0]).toMatchObject({
      name: "NoTodo",
      category: "regex",
      helpUrl: expect.stringContaining("#custom-regex-rules"),
      severity: "error",
      description: "Resolve this",
    });
    expect(rules({ config, ignore: ["regex"] })).toHaveLength(1);
    const found = await lintSource({ config, path, source });
    expect(found).toMatchObject([
      { code: "AL401", severity: "info" },
      { code: "NoTodo", severity: "error" },
    ]);
    expect((await lint({ paths: [path], config })).diagnostics).toEqual(found);
    expect(
      await lintSource({ config, path: join(dir, "Ignored.cls"), source, select: ["NoTodo"] }),
    ).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("shares baselines with the CLI and imports a PMD ruleset", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-baseline-"));
  try {
    const config = join(dir, "aplint.toml");
    const input = join(dir, "ruleset.xml");
    const path = join(dir, "Example.cls");
    const baseline = join(dir, "known.json");
    writeFileSync(
      input,
      '<ruleset><rule ref="category/apex/errorprone.xml/EmptyCatchBlock"/></ruleset>',
    );
    expect(cli("migrate", input, "--output", config).status).toBe(0);
    writeFileSync(path, apex);
    const opts = { paths: [path], config };
    expect((await lint({ ...opts, generateBaseline: baseline })).diagnostics).toHaveLength(1);
    const args = ["check", path, "--config", config];
    expect(cli(...args, "--baseline", baseline).status).toBe(0);
    writeFileSync(path, apex.replace("Exception e", "Exception other"));
    expect((await lint({ ...opts, baseline })).diagnostics).toHaveLength(1);
    expect(cli(...args, "--generate-baseline", baseline).status).toBe(0);
    expect((await lint({ ...opts, baseline })).diagnostics).toEqual([]);
    await expect(lint({ ...opts, baseline, generateBaseline: baseline })).rejects.toThrow(
      /mutually exclusive/,
    );
    await expect(lint({ ...opts, baseline: join(dir, "missing.json") })).rejects.toThrow(
      /cannot load baseline/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("previews safe edits without writing and applies them through runCli", () => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-fix-"));
  try {
    const path = join(dir, "Example.cls");
    const source = "@istest class Example {}  \n";
    writeFileSync(path, source);
    const list = cli("rules", "--isolated", "--fixable", "--format", "json");
    expect(JSON.parse(list.stdout).map((r: { code: string }) => r.code)).toEqual([
      "AL103",
      "AL108",
      "AL203",
      "AL204",
      "AL205",
      "AL206",
      "AL207",
      "AL212",
      "AL901",
      "AL902",
    ]);
    const args = ["check", path, "--isolated", "--select", "AL212,AL901"];
    const preview = cli(...args, "--diff");
    expect(preview.status).toBe(1);
    expect(preview.stdout).toContain("+@IsTest class Example {}");
    expect(readFileSync(path, "utf8")).toBe(source);
    expect(runCli([...args, "--fix"])).toBe(0);
    expect(readFileSync(path, "utf8")).toBe("@IsTest class Example {}\n");
    expect(cli(...args, "--diff").status).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function openApex(uri: string, text: string, args: string[], rootUri?: string) {
  const input = [
    { id: 1, method: "initialize", params: { capabilities: {}, rootUri } },
    { method: "initialized", params: {} },
    {
      method: "textDocument/didOpen",
      params: {
        textDocument: { uri, languageId: "apex", version: 1, text },
      },
    },
    { id: 2, method: "shutdown", params: null },
    { method: "exit", params: null },
  ]
    .map((message) => {
      const json = JSON.stringify({ jsonrpc: "2.0", ...message });
      return `Content-Length: ${Buffer.byteLength(json)}\r\n\r\n${json}`;
    })
    .join("");
  const result = spawnSync(process.execPath, ["bin/aplint.cjs", "server", "--isolated", ...args], {
    input,
    encoding: "utf8",
    timeout: 10000,
  });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout
    .split(/Content-Length: \d+\r\n\r\n/)
    .filter(Boolean)
    .map((body) => JSON.parse(body));
}

test("serves unsaved Apex diagnostics over the Node CLI's stdio", () => {
  const uri = pathToFileURL(join(tmpdir(), "Example Test.cls")).href;
  const messages = openApex(uri, "@istest class Example {}", ["--select", "AL212"]);
  expect(messages).toMatchObject([
    { id: 1, result: { serverInfo: { name: "aplint", version: version() } } },
    {
      method: "textDocument/publishDiagnostics",
      params: { uri, version: 1, diagnostics: [{ code: "AL212", source: "aplint" }] },
    },
    { id: 2, result: null },
  ]);
});

test("resolves callers on disk for an unsaved Apex class in project mode", () => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-project-"));
  try {
    writeFileSync(join(dir, "Caller.cls"), "class Caller { void go(){ Service.run(); } }");
    const uri = pathToFileURL(join(dir, "Service.cls")).href;
    const messages = openApex(
      uri,
      "class Service { public static void run(){} public static void unusedMethod(){} }",
      ["--project", "--select", "AL310"],
      pathToFileURL(dir).href,
    );
    expect(messages[1]).toMatchObject({
      method: "textDocument/publishDiagnostics",
      params: {
        uri,
        diagnostics: [{ code: "AL310", message: expect.stringContaining("unusedMethod") }],
      },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("applies all ten guarded fixes through the Node CLI", () => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-fixes-"));
  try {
    const file = join(dir, "Example.cls");
    const config = join(dir, "aplint.toml");
    const codes = [
      "AL103",
      "AL108",
      "AL203",
      "AL204",
      "AL205",
      "AL206",
      "AL207",
      "AL212",
      "AL901",
      "AL902",
    ];
    writeFileSync(
      config,
      `select = ${JSON.stringify(codes)}
[rules.NoMixedIndentation]
indentStyle = "spaces"
tabWidth = 4
`,
    );
    writeFileSync(
      file,
      "@istest class Example {  \n \tstatic testMethod void example() {\n        Integer unused;\n        Integer a = 1, b = 2;\n        if (a < b) work(); else stop();\n        for (Integer i = 0; i < b; i++) work();\n        while (a < b) a++;\n    }\n}\n",
    );
    const args = ["check", file, "--config", config];
    const before = cli(...args, "--format", "json");
    expect(
      [...new Set(JSON.parse(before.stdout).map((d: { code: string }) => d.code))].sort(),
    ).toEqual(codes);
    const fix = cli(...args, "--fix");
    expect(fix.status, fix.stderr + fix.stdout).toBe(0);
    expect(readFileSync(file, "utf8")).toEqual(`@IsTest class Example {
    @IsTest static void example() {
        Integer a = 1;
        Integer b = 2;
        if (a < b) { work(); } else { stop(); }
        for (Integer i = 0; i < b; i++) { work(); }
        while (a < b) { a++; }
    }
}
`);
    expect(cli(...args, "--diff").stdout).toBe("");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("migrates XPath rules and reports consistent metadata through the CLI and bindings", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-xpath-"));
  try {
    const config = join(dir, "aplint.toml");
    const xml = join(dir, "ruleset.xml");
    const path = join(dir, "Example.cls");
    const source = "class Example { void run(){ System.debug(1); } }";
    writeFileSync(path, source);
    writeFileSync(
      xml,
      `<ruleset>
      <rule name="NoDebug" class="net.sourceforge.pmd.lang.rule.xpath.XPathRule" language="apex" message="Remove {0}">
        <properties><property name="xpath" value="//MethodCallExpression[@MethodName='debug']"/></properties>
      </rule>
    </ruleset>`,
    );
    expect(cli("migrate", xml, "--output", config).status).toBe(0);
    const options = { config, select: ["xpath"] };
    expect(rules(options)).toMatchObject([
      {
        code: "NoDebug",
        category: "xpath",
        helpUrl: expect.stringContaining("#custom-apex-xpath-rules"),
      },
    ]);
    const found = await lintSource({ ...options, path, source });
    expect(found).toMatchObject([{ code: "NoDebug", category: "xpath", message: "Remove debug" }]);
    expect((await lint({ ...options, paths: [path] })).diagnostics).toEqual(found);
    const result = cli(
      "check",
      path,
      "--config",
      config,
      "--select",
      "xpath",
      "--format",
      "json",
      "--exit-zero",
    );
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject([
      { code: "NoDebug", category: "xpath", message: "Remove debug" },
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("reports duplicate Apex blocks through the Node CLI", () => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-cpd-"));
  try {
    for (const file of ["A.cls", "B.cls"]) {
      writeFileSync(join(dir, file), "Integer count = 0;");
    }
    const result = cli("cpd", dir, "--isolated", "--minimum-tokens", "5", "--format", "json");
    expect(result.status).toBe(1);
    const groups = JSON.parse(result.stdout);
    expect(groups).toHaveLength(1);
    expect(groups[0].tokens).toBe(5);
    expect(groups[0].locations.map((site: { path: string }) => site.path)).toEqual([
      join(dir, "A.cls"),
      join(dir, "B.cls"),
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("keeps all six CPD languages separate in a combined Node CLI report", () => {
  const dir = mkdtempSync(join(tmpdir(), "aplint-cpd-all-"));
  try {
    const markup = "<p>Hello</p>";
    const fixtures = {
      apex: ["cls", "Integer x = 1;"],
      javascript: ["js", "const x = 1;"],
      typescript: ["ts", "const x = 1;"],
      html: ["html", markup],
      visualforce: ["page", markup],
      xml: ["xml", markup],
    };
    for (const [ext, source] of Object.values(fixtures)) {
      for (const name of ["A", "B"]) {
        writeFileSync(join(dir, `${name}.${ext}`), source);
      }
    }
    const result = cli(
      "cpd",
      dir,
      "--isolated",
      "--language",
      "all",
      "--minimum-tokens",
      "4",
      "--format",
      "json",
      "--exit-zero",
    );
    expect(result.status).toBe(0);
    const groups = JSON.parse(result.stdout);
    expect(groups).toHaveLength(6);
    for (const [language, [ext]] of Object.entries(fixtures)) {
      expect(groups).toContainEqual(
        expect.objectContaining({
          language,
          locations: ["A", "B"].map((name) =>
            expect.objectContaining({ path: join(dir, `${name}.${ext}`) }),
          ),
        }),
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
