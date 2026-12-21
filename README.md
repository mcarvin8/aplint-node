# @mcarvin/aplint

[![npm version](https://img.shields.io/npm/v/@mcarvin/aplint)](https://www.npmjs.com/package/@mcarvin/aplint)
[![License](https://img.shields.io/npm/l/@mcarvin/aplint)](https://github.com/mcarvin8/aplint-node/blob/main/LICENSE.md)
[![Monthly downloads](https://img.shields.io/npm/dm/@mcarvin/aplint)](https://www.npmjs.com/package/@mcarvin/aplint)

Node.js bindings and a standalone CLI for the [aplint](https://github.com/mcarvin8/aplint) rust crate, a Salesforce Apex and Flow linter. 

It requires no Salesforce CLI, authenticated org, Salesforce Code Analyzer, Java or Python.

## Why a standalone Node CLI?

For a single file or a pre-commit hook, startup can take a large share of the total time.
The Node CLI loads the Rust engine directly, so linting can start without launching
Salesforce CLI or loading its plugins. You can still use both tools in the same DX project.

The [benchmarks](https://mcarvin8.github.io/aplint/node/) measure version and help commands
separately from full scans. A full scan also includes engine initialization, file discovery,
analysis and reporting.

## Prerequisites

- Salesforce DX project with a `sfdx-project.json`
    - For project-wide Apex rules such as `UnusedMethod` and `AvoidInterfaceAsMapKey`, aplint looks up the nearest
      `sfdx-project.json` file and indexes Apex files in its `packageDirectories`. This avoids requiring an environment
      variable like PMD. If your project references managed packages whose source is unavailable, declare their namespaces
      in `sfdx-project.json`. See [Project-Wide Apex Rules](https://github.com/mcarvin8/aplint#project-wide-apex-rules).
- Node.js 22.22.1 or later

## Install

```sh
npm install @mcarvin/aplint
```

## Run as a CLI

```sh
npx aplint check force-app
npx aplint check force-app --select flow,regex
npx aplint check force-app --select appexchange
npx aplint rules --format json
```

The CLI supports the same flags, configuration and exit codes as the Rust executable.
See the [rules](https://mcarvin8.github.io/aplint/rules/) and
[configuration guide](https://github.com/mcarvin8/aplint#configuration).

## Configure project rules

The embedded aplint 0.9.0 engine supports [configuration migration](https://github.com/mcarvin8/aplint#migrate-an-existing-configuration).
Preview supported settings from PMD or create a new file from Salesforce Code Analyzer.

```sh
npx aplint migrate ruleset.xml
npx aplint migrate code-analyzer.yml --output aplint.toml
```

Review warnings on stderr for skipped settings. The output path must be a new file.
You can also edit `aplint.toml` directly to override a built-in severity and define a
[custom Regex rule](https://github.com/mcarvin8/aplint#custom-regex-rules).

```toml
[rules.EmptyCatchBlock]
severity = "error"

[[regex]]
name = "NoTodo"
pattern = '(?i)\bTODO\b'
files = ["*.cls", "*.trigger"]
message = "Resolve this TODO before deployment."
severity = "warning"
```

Select the custom rule with `npx aplint check force-app --select NoTodo`. The `regex` selector includes
both custom and built-in Regex rules. Severity changes the reported level. Findings at all levels
still count toward the CLI exit code.

## Fail CI only on new findings

Generate a [baseline](https://github.com/mcarvin8/aplint#fail-ci-only-on-new-findings) once from a full scan.
Commit `aplint-baseline.json`, then run the second command in CI.

```sh
npx aplint check . --generate-baseline
npx aplint check . --baseline aplint-baseline.json
```

Refresh the baseline after fixing existing findings. Generation replaces the entire snapshot,
so use the same full scan scope and review the diff.

## Run as a Library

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

The async workspace API shares baseline files with the CLI. Use only one of the two options per call.

```js
import { lint } from "@mcarvin/aplint";

// Run once to save the baseline and return the full report.
await lint({ paths: ["."], generateBaseline: "aplint-baseline.json" });
```

In CI, read the committed snapshot and fail on unmatched findings.

```js
import { lint } from "@mcarvin/aplint";

const changes = await lint({ paths: ["."], baseline: "aplint-baseline.json" });
if (changes.diagnostics.length) process.exitCode = 1;
```

- `lint({ paths, manifests? })` scans files and directories asynchronously. Use it for project-wide Apex and subflow resolution. Multiple package.xml paths restrict findings to their combined members.
- `lintSource({ path, source })` checks a string asynchronously. Its path controls rule applicability, config matching and companion metadata lookup. This call has no workspace index.
- Both return findings with `path`, one-based `line` and `column`, `code`, `rule`, `category`, `severity` and `message`. A workspace scan also returns warnings and the selected file count.
- `rules(options?)` lists built-in rule metadata with default severities followed by selected custom rules. All three calls accept `select` and `ignore` arrays plus an optional `config` path or `isolated: true`. By default the engine discovers configuration from the current working directory.
- `version()` reports the embedded Rust engine version. The npm package has its own version.
- `runCli(args)` writes to stdout and stderr synchronously. Pass arguments without an executable name. The return code is 0 for success, 1 for findings and 2 for invalid syntax. Runtime errors throw. Prefer the async calls for servers and editors.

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

The corpus comparison runs on relevant pull requests and manual dispatch.
It runs independently of npm publishing.

## Salesforce CLI benchmark

The [Salesforce CLI comparison](https://github.com/mcarvin8/aplint-node/actions/workflows/compare-salesforce.yml)
runs on benchmark PRs, published releases and manual dispatch independently of npm publication.
Stable releases include a salesforce-comparison.json asset for the aplint benchmark site.
Open the job summary for timings or download `salesforce-comparison` for individual samples,
tool versions, rule selectors and project revisions.

The benchmark compares `node bin/aplint.cjs check` with `sf code-analyzer run`. It scans one
class and the full apex-recipes project with Apex rules, dreamhouse-lwc with Flow rules,
apex-recipes with AppExchange alone and with all four rule groups combined, and NPSP with Regex and its `force-app` package with Apex.
The AppExchange case selects the 13 Apex rules by name from the embedded rule inventory.
The combined case includes them alongside upstream PMD, Flow and Regex. Apex-only cases
exclude AppExchange to preserve the earlier comparison scope.

Upstream Apex cases use the rule names exported by `aplint rules --format pmd-ruleset` and set
`PMD_APEX_ROOT_DIRECTORY` to the project root for Salesforce, including single-file and
`force-app` scans. The separate broad PMD baseline repeats apex-recipes with `pmd:Apex`
and no project variable to preserve the original comparison. It includes Salesforce
AppExchange and legacy rules. The summary shows per-rule count differences (Node minus
Salesforce). Equal counts do not establish identical finding locations.

Each sample includes process startup, plugin loading, analysis and writing JSON to disk. Both tools
use the same checkout. Salesforce engine defaults and file discovery can differ from
aplint, so compare finding counts alongside timing.

Each case uses five fresh processes per tool, alternating order after one untimed run.
If Salesforce finding counts vary by rule, the benchmark discards the entire case and retries
it once with a fresh warmup. A repeat mismatch or any aplint inconsistency fails the run.
The untimed run samples summed process-tree RSS every 10 ms, including Java and Python
children. Shared memory may be counted multiple times and short peaks can be missed.
To reproduce after installing the workflow dependencies, building the addon and setting APLINT to the matching native binary, run
`RUNS=5 python scripts/salesforce.py /path/to/projects` with the three named Git checkouts
under that directory. Reports go to `target/salesforce-out`.

## License

MIT
