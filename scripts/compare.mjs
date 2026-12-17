import { execFileSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { version } from "../index.mjs";
import { compare } from "./parity.mjs";

const roots = process.argv.slice(2).map((dir) => resolve(dir));
const native = process.env.APLINT || "aplint";
const out = resolve(process.env.OUT || "target/compare-out");
const runs = Number(process.env.RUNS || 5);
const linux = process.platform === "linux";
const read = (file) => readFileSync(file, "utf8");
const mean = (values) => values.reduce((a, b) => a + b) / values.length;
if (!roots.length || !Number.isSafeInteger(runs) || runs < 1) {
  throw new Error("Pass corpus directories and a positive integer RUNS");
}
const reference = execFileSync(native, ["--version"], { encoding: "utf8" }).trim();
if (reference !== `aplint ${version()}`) {
  throw new Error(`Expected aplint ${version()}, found ${reference}`);
}
mkdirSync(out, { recursive: true });

function timed([bin, ...args]) {
  const start = performance.now();
  execFileSync(bin, args, { stdio: ["ignore", "ignore", "inherit"] });
  return performance.now() - start;
}

// Collect JSON and peak memory in a separate invocation, outside timed runs.
function capture(command, prefix) {
  const rss = `${prefix}.rss`;
  const file = `${prefix}.json`;
  const [bin, ...args] = linux ? ["/usr/bin/time", "-f", "%M", "-o", rss, ...command] : command;
  const fd = openSync(file, "w");
  try {
    execFileSync(bin, args, { stdio: ["ignore", fd, "inherit"] });
  } finally {
    closeSync(fd);
  }
  return {
    diagnostics: JSON.parse(read(file)),
    rss: linux ? Number(read(rss).trim()) / 1024 : null,
  };
}

const results = [];
for (const root of roots) {
  const project = basename(root);
  const sha = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const prefix = join(out, project);
  const args = ["check", "--isolated", "--exit-zero", "--format", "json", "--", root];
  const commands = [
    [native, ...args],
    [process.execPath, "bin/aplint.cjs", ...args],
    [process.execPath, "scripts/benchmark.mjs", root],
  ];
  console.log(`Checking ${project} @ ${sha.slice(0, 8)}`);
  const [rust, cli, api] = commands.map((cmd, i) =>
    capture(cmd, `${prefix}.${["rust", "cli", "api"][i]}`),
  );
  const checks = [cli, api].map((candidate) => compare(rust.diagnostics, candidate.diagnostics));
  const samples = commands.map(() => []);
  // Capture warmed the filesystem. Rotate first place on each run.
  for (let i = 0; i < runs; i++) {
    for (let j = 0; j < commands.length; j++) {
      const k = (i + j) % commands.length;
      samples[k].push(timed(commands[k]));
    }
  }
  const warm = `${prefix}.warm.json`;
  execFileSync(process.execPath, ["scripts/benchmark.mjs", root, warm, String(runs)], {
    stdio: "inherit",
  });
  results.push({
    project,
    sha,
    checks,
    counts: [rust, cli, api].map((x) => x.diagnostics.length),
    peakMiB: [rust, cli, api].map((x) => x.rss),
    ms: { rust: samples[0], cli: samples[1], api: samples[2], warm: JSON.parse(read(warm)) },
  });
}
writeFileSync(
  join(out, "results.json"),
  JSON.stringify({ reference, node: process.version, runs, results }, null, 2),
);
const report = [
  "## aplint-node vs native aplint",
  "",
  `${reference} / Node ${process.version} / ${runs} samples per project. Times are means in ms.`,
  "Fresh processes include startup and JSON output. Warm API measures repeated lint calls after one warmup, excluding JSON serialization.",
  "",
  "| Project | Revision | Rust CLI | Node CLI | CLI overhead | Cold API | Warm API |",
  "|---|---|---:|---:|---:|---:|---:|",
];
for (const { project, sha, ms } of results) {
  const delta = mean(ms.cli) - mean(ms.rust);
  report.push(
    [
      "",
      project,
      sha.slice(0, 8),
      mean(ms.rust).toFixed(1),
      mean(ms.cli).toFixed(1),
      `${delta >= 0 ? "+" : ""}${delta.toFixed(1)} ms`,
      mean(ms.api).toFixed(1),
      mean(ms.warm).toFixed(1),
      "",
    ].join("|"),
  );
}
if (linux) {
  report.push(
    "",
    "### Peak RSS (MiB)",
    "",
    "| Project | Rust CLI | Node CLI | Cold API |",
    "|---|---:|---:|---:|",
  );
  for (const { project, peakMiB } of results)
    report.push(["", project, ...peakMiB.map((n) => n.toFixed(1)), ""].join("|"));
}
report.push(
  "",
  "### Diagnostic parity",
  "",
  "Every diagnostic field, order and multiplicity must match.",
  "",
  "| Project | Rust CLI | Node CLI | Node API | CLI mismatches | API mismatches |",
  "|---|---:|---:|---:|---:|---:|",
);
for (const { project, counts, checks } of results) {
  report.push(["", project, ...counts, ...checks.map((c) => c.differences), ""].join("|"));
  if (checks.some((c) => c.differences)) process.exitCode = 1;
}
writeFileSync(join(out, "summary.md"), `${report.join("\n")}\n`);
console.log(report.join("\n"));
