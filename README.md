# @mcarvin/aplint

Node.js bindings and a standalone CLI for [aplint](https://github.com/mcarvin8/aplint).
The npm package embeds the Rust engine with napi-rs and provides TypeScript declarations,
ES modules and CommonJS. The CLI calls Rust in the Node process. It requires no Salesforce
CLI, authenticated org, Java or Python.

## Install

After the first npm release, install on Node.js 22.22.1 or later with optional dependencies enabled.

```sh
npm install --save-dev @mcarvin/aplint
npx aplint check force-app
npx aplint check force-app --select flow,regex
npx aplint rules --format json
```

The CLI supports the same flags, configuration and exit codes as the Rust executable.
See the [rules](https://mcarvin8.github.io/aplint/rules/) and
[configuration guide](https://github.com/mcarvin8/aplint#configuration).

## Node API

```js
import { lint, lintSource, rules, version } from "@mcarvin/aplint";

const report = await lint({
  paths: ["force-app"],
  select: ["security", "flow", "regex"],
  ignore: ["AL901"],
});
console.log(report.filesChecked, report.warnings, report.diagnostics);

const findings = await lintSource({
  path: "Example.cls",
  source: "class Example { void f() { try { work(); } catch (Exception e) {} } }",
  select: ["AL401"],
});
console.log(findings, rules({ select: ["flow"] }), version());
```

CommonJS consumers can use `const { lint } = require("@mcarvin/aplint")`.

- `lint({ paths, manifests? })` scans files and directories asynchronously. Use it for project-wide Apex and subflow resolution. Multiple package.xml paths restrict findings to their combined members.
- `lintSource({ path, source })` checks a string asynchronously. Its path controls rule applicability, config matching and companion metadata lookup. This call has no workspace index.
- Both return findings with `path`, one-based `line` and `column`, `code`, `rule`, `category`, `severity` and `message`. A workspace scan also returns warnings and the selected file count.
- `rules(options?)` lists rule metadata synchronously. All three calls accept `select` and `ignore` arrays plus an optional `config` path or `isolated: true`. By default the engine discovers configuration from the current working directory.
- `version()` reports the embedded Rust engine version. The npm package has its own version.
- `runCli(args)` writes to stdout and stderr synchronously. Pass arguments without an executable name. The return code is 0 for success, 1 for findings and 2 for invalid syntax. Runtime errors throw. Prefer the async calls for servers and editors.

## Development

Install stable Rust and a native C/C++ build toolchain for tree-sitter. From a checkout run

```sh
npm ci
npm run build:debug
npm test
npm run typecheck
npm run lint
npm run smoke
node bin/aplint.cjs check force-app
```

Use `npm run build` for an optimized build. The generated loader, declarations and native binaries stay out of Git. See [RELEASING.md](RELEASING.md) for the platform matrix and publishing procedure.

## Corpus comparison

On Linux x64, run `npm ci`, `npm run build` and `bash scripts/compare.sh`. The script uses Git, curl,
tar, sha256sum and GNU time. It downloads the matching Rust release, verifies its checksum and
clones the projects in that tag's Apex and Flow corpus lists. Only project files are scanned.
No project dependencies are installed. For existing Git checkouts on other platforms, set
`APLINT` to the matching native binary and run `node scripts/compare.mjs path/to/project ...`.

All three entry points use isolated settings. Any difference in diagnostic fields, order or
duplicate counts fails the comparison. Performance is informational. Fresh processes include
startup, linting and JSON output. Warm API calls include conversion to JavaScript objects and
exclude startup and JSON serialization. RSS is measured separately on Linux. Set `RUNS` to
change the five timed repetitions or `OUT` to change the default `target/compare-out` directory.
It contains raw diagnostics, sample times, revisions, mismatch examples and a Markdown summary.

The workflow runs on relevant PR changes, manual dispatch and native packaging. Publishing
requires both the package smoke test and corpus comparison to pass.

## Salesforce CLI benchmark

The [Salesforce CLI comparison](https://github.com/mcarvin8/aplint-node/actions/workflows/compare-salesforce.yml)
runs on benchmark PRs, version tags and manual dispatch independently of npm publication.
Open the job summary for timings or download `salesforce-comparison` for individual samples,
tool versions, rule selectors and project revisions.

The benchmark compares `node bin/aplint.cjs check` with `sf code-analyzer run`. It scans one
class and the full apex-recipes project with Apex rules, dreamhouse-lwc with Flow rules,
apex-recipes with all three engines, and NPSP with Regex and its `force-app` package with Apex.
Each sample
includes process startup, plugin loading, analysis and writing JSON to disk. Both tools
use the same checkout. Salesforce engine defaults and file discovery can differ from
aplint, so compare finding counts alongside timing.

Each case uses five fresh processes per tool, alternating order after one untimed run.
The untimed run samples summed process-tree RSS every 10 ms, including Java and Python
children. Shared memory may be counted multiple times and short peaks can be missed.
To reproduce after installing the workflow dependencies and building the addon, run
`RUNS=5 python scripts/salesforce.py /path/to/projects` with the three named Git checkouts
under that directory. Reports go to `target/salesforce-out`.

## License

MIT
