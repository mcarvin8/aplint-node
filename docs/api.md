# JavaScript API

## Scan files and source text

```js
import { lint, lintSource, rules, version } from "@mcarvin/aplint";

const report = await lint({
  paths: ["force-app"],
  select: ["security", "flow", "regex", "lwc"],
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

## Lightning Web Components

Give `lintSource` a bundle path so the engine recognizes LWC JavaScript or TypeScript. For example,
LT004 flags passing a string to an Apex method that expects named parameters.

```js
import { lintSource } from "@mcarvin/aplint";

const findings = await lintSource({
  path: "force-app/main/default/lwc/searchPanel/searchPanel.js",
  source: "import search from '@salesforce/apex/Accounts.search';\nsearch('Acme');",
  select: ["lwc"],
});
console.log(findings);
```

Use `search({ term: 'Acme' })` when the Apex parameter is named `term`.
For workspace scans, `lint` also accepts manifests containing `LightningComponentBundle`
members. Use a direct bundle path like `lwc/searchPanel/helper.ts` for typed source.
The same 48 checks run without a `tsconfig.json` or type inference. LWC checks skip
declarations (`.d.ts`), TSX, nested Jest files and Aura scripts.

## Aura JavaScript

Use a bundle path such as `aura/Card/CardController.js` with `lintSource`.
Workspace scans also support `AuraDefinitionBundle` manifest members.

```js
const findings = await lintSource({
  path: "force-app/main/default/aura/Card/CardController.js",
  source: "$A.getEvt('c:Ready'); window.top;",
  select: ["aura", "locker"],
});
```

This reports AU003 and AU008. Omit `select` to run default checks including AU003.
Unfiltered `rules()` lists all built-ins, including the optional Locker checks.
Explicit `ALL` and `AU` selectors also enable Locker.

## Metadata references

Use `lint()` for project-wide reference checks. LWC schema imports can follow up to three
parent relationships through local field metadata. Set `check-package-dependencies = true`
under `[metadata]` to check visibility between named local packages for the enabled inventories.

The engine reads package directories from
`sfdx-project.json` and checks only types declared complete in the
[`[metadata]` configuration](https://github.com/mcarvin8/aplint/blob/main/docs/configuration.md#salesforce-metadata).
Selecting the rules alone does not declare any type complete.

```js
const report = await lint({
  paths: ["force-app"],
  config: "aplint.toml",
  select: ["metadata"],
});
console.log(report.diagnostics);
```

## Options and results

- `lint({ paths, manifests? })` scans files and directories asynchronously. Use it for project-wide Apex and subflow resolution. Multiple package.xml paths restrict findings to their combined members.
- `lintSource({ path, source })` checks a string asynchronously. Its path controls rule applicability, config matching and companion metadata lookup. This call has no workspace index.
- Both return findings with `path`, one-based `line` and `column`, `code`, `rule`, `category`, `severity` and `message`. A workspace scan also returns warnings and the selected file count.
- `rules(options?)` lists built-in rule metadata with default severities followed by selected custom rules. All three calls accept `select` and `ignore` arrays plus an optional `config` path or `isolated: true`. By default the engine discovers configuration from the current working directory.
- `version()` reports the embedded Rust engine version. The npm package has its own version.
- `runCli(args)` writes to stdout and stderr synchronously. Pass arguments without an executable name. The return code is 0 for success, 1 for findings and 2 for invalid syntax. Runtime errors throw. For LSP clients, launch the CLI with `aplint server` in a dedicated process. Calling `runCli(["server"])` directly blocks the Node.js event loop and uses process stdin and stdout until shutdown.

## Baselines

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

## Preview and apply fixes

`lint()` and `lintSource()` leave source files unchanged. Use `runCli()` to preview or apply edits from JavaScript. It prints the unified diff to stdout and returns 1 if edits are available.

```js
import { runCli } from "@mcarvin/aplint";

const status = runCli(["check", "force-app", "--diff"]);
if (status === 1) console.log("Safe edits are available.");
```

After reviewing the preview, call `runCli(["check", "force-app", "--fix"])` to write changes and report remaining findings. Use `runCli(["rules", "--fixable"])` to print the eligible rules. See the [autofix guide](https://github.com/mcarvin8/aplint/blob/main/docs/autofix.md) for safety checks.

[Back to the README](../README.md)
