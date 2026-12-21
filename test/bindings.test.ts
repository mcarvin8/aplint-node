import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lint, lintSource, rules, runCli, version } from "@mcarvin/aplint";
import { expect, test } from "vitest";

const apex = "class Example { void run(){ try { work(); } catch (Exception e) {} } }";
const flow =
  '<?xml version="1.0"?>\n<Flow><label>No description</label><startElementReference>Begin</startElementReference></Flow>';
const cli = (...args: string[]) =>
  spawnSync(process.execPath, ["bin/aplint.cjs", ...args], { encoding: "utf8" });

test("exposes the embedded version and filters rule metadata", () => {
  expect(cli("--version").stdout.trim()).toBe(`aplint ${version()}`);
  expect(rules({ isolated: true })).toHaveLength(102);
  expect(rules({ isolated: true, select: ["appexchange"] })).toHaveLength(13);
  expect(rules({ select: ["regex"], ignore: ["AL901"], isolated: true })).toHaveLength(5);
  expect(rules({ select: ["AL401"], isolated: true })[0]).toMatchObject({
    code: "AL401",
    name: "EmptyCatchBlock",
    category: "errorprone",
  });
  expect(() => rules({ select: ["NoSuchRule"] })).toThrow(/unknown rule selector/);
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
  expect(version()).toBe("0.9.1");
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
      "AL212",
      "AL901",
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
