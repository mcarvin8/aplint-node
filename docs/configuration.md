# Configuration and CI

Run from your Salesforce project root. The CLI and library discover the nearest `aplint.toml` in the current directory or its parents. Pass `--config PATH` to load a specific file or `--isolated` to skip discovery.

## Salesforce project setup

For project-wide Apex rules such as `UnusedMethod` and `AvoidInterfaceAsMapKey`, aplint reads the nearest `sfdx-project.json` and indexes the Apex files in its `packageDirectories`. Declare managed package namespaces in `plugins.dependencies` when their source is unavailable. See [project-wide Apex rules](https://github.com/mcarvin8/aplint/blob/main/docs/compatibility.md#project-wide-apex-rules).

## Configure project rules

The embedded Rust engine supports [configuration migration](https://github.com/mcarvin8/aplint#migrate-an-existing-configuration).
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

## Custom Apex XPath rules

Add a native XPath check to `aplint.toml` and run `npx aplint check . --select xpath`.
The Node CLI and both lint APIs use the same Rust matcher. No Java installation is required.

```toml
[[xpath]]
name = "NoDebug"
expression = "//MethodCallExpression[lower-case(@FullMethodName) = 'system.debug']"
message = "Remove debug logging"
```

Use `rules({ select: ["xpath"] })` to list configured XPath rules. Migration imports
[supported inline PMD rules](https://github.com/mcarvin8/aplint/blob/main/docs/configuration.md#custom-apex-xpath-rules)
and warns about unsupported expressions. Review those warnings before replacing PMD.

## Fail CI only on new findings

Generate a [baseline](https://github.com/mcarvin8/aplint#fail-ci-only-on-new-findings) once from a full scan.
Commit `aplint-baseline.json`, then run the second command in CI.

```sh
npx aplint check . --generate-baseline
npx aplint check . --baseline aplint-baseline.json
```

Refresh the baseline after fixing existing findings. Generation replaces the entire snapshot,
so use the same full scan scope and review the diff.

Use [the JavaScript API](api.md#baselines) to generate or read the same snapshot programmatically.

[Back to the README](../README.md)
