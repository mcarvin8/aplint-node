// Assemble the main package and exact-version optional dependencies in a clean build.
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const root = read("package.json");
const optionalDependencies = {};
const platforms = readdirSync("npm", { withFileTypes: true }).filter((d) => d.isDirectory());
assert.equal(platforms.length, root.napi.targets.length);
for (const { name } of platforms) {
  const dir = join("npm", name);
  const pkg = read(join(dir, "package.json"));
  assert.equal(pkg.name, `${root.name}-${name}`);
  assert.equal(pkg.version, root.version);
  assert.equal(pkg.main, `${root.napi.binaryName}.${name}.node`);
  copyFileSync(join("artifacts", pkg.main), join(dir, pkg.main));
  optionalDependencies[pkg.name] = root.version;
}
mkdirSync("dist/bin", { recursive: true });
for (const file of [...root.files, "LICENSE.md", "README.md"]) {
  copyFileSync(file, join("dist", file));
}
const { devDependencies, scripts, napi, ...metadata } = root;
writeFileSync(
  "dist/package.json",
  `${JSON.stringify({ ...metadata, optionalDependencies }, null, 2)}\n`,
);
