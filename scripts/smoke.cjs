const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { join, dirname } = require("node:path");
const binding = require("@mcarvin/aplint");

async function main() {
  const esm = await import("@mcarvin/aplint");
  assert.equal(esm.version(), binding.version());
  assert.equal(esm.rules({ isolated: true, select: ["AL401"] })[0].name, "EmptyCatchBlock");
  const [lwc] = await esm.lintSource({
    path: "lwc/panel/panel.js",
    source: "class Panel { @wire() records; }",
    select: ["lwc"],
    isolated: true,
  });
  assert.equal(lwc.code, "LW031");
  const [finding] = await binding.lintSource({
    path: "sample.txt",
    source: "blacklist",
    isolated: true,
  });
  assert.equal(finding.code, "AL903");
  const bin = join(dirname(require.resolve("@mcarvin/aplint/package.json")), "bin/aplint.cjs");
  const output = spawnSync(process.execPath, [bin, "--version"], { encoding: "utf8" });
  assert.equal(output.status, 0, output.stderr);
  assert.equal(output.stdout.trim(), `aplint ${binding.version()}`);
  console.log(output.stdout.trim(), process.platform, process.arch);
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
