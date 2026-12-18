import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  expect(version()).toBe("0.8.0");
});
