<br />
<div align="center">  
  <img src="https://raw.githubusercontent.com/mcarvin8/aplint-vscode/main/images/icon.png" width="128" alt="APLint logo">
  <h1 align="center">APLint for Node </h1>

  <p align="center">
    A fast Salesforce linter written in Rust and exported to Node.js with a standalone CLI.
  </p>
</div>

[![npm version](https://img.shields.io/npm/v/@mcarvin/aplint)](https://www.npmjs.com/package/@mcarvin/aplint)
[![License](https://img.shields.io/npm/l/@mcarvin/aplint)](https://github.com/mcarvin8/aplint-node/blob/main/LICENSE.md)
[![Monthly downloads](https://img.shields.io/npm/dm/@mcarvin/aplint)](https://www.npmjs.com/package/@mcarvin/aplint)

[Rule catalog](https://mcarvin8.github.io/aplint/rules/) ? [Benchmarks](https://mcarvin8.github.io/aplint/node/) ? [JavaScript API](https://github.com/mcarvin8/aplint-node/blob/main/docs/api.md)

## Install

Use Node.js 22.22.1 or later. Install the package in your project and run your first scan.

```sh
npm install --save-dev @mcarvin/aplint
npx aplint check force-app
```

For live diagnostics and quick fixes, install [aplint for VS Code](https://marketplace.visualstudio.com/items?itemName=mcarvin8.aplint-vscode). The extension bundles its own native server and works independently of npm.

## Run as a CLI

```sh
npx aplint check . --select security,AL401
npx aplint check force-app --select lwc
npx aplint check . --format json
npx aplint rules
npx aplint cpd force-app --language all --format json
```

Use [`aplint cpd`](https://github.com/mcarvin8/aplint/blob/main/docs/cpd.md) to find repeated blocks of 100 or more tokens.
The default scan covers Apex. With `--language all`, the CLI compares files separately
within Apex, JavaScript, TypeScript, HTML, Visualforce and XML. Each JSON group includes
its language, token count and locations. To check just one language, try
`npx aplint cpd force-app --language html --minimum-tokens 25`.

By default, findings produce exit code 1. Use `--exit-zero` to report findings without failing the job.

### Apex graph preview

Run `npx aplint check . --select graph` to find unimplemented types, database work
inside loops and repeated schema lookups across Apex helpers. These checks are opt-in.
From JavaScript, use `await lint({ paths: ["."], select: ["graph"] })` so the linter
can index other files. See the [resolution limits](https://github.com/mcarvin8/aplint/blob/main/docs/rules.md#apex-graph-preview).

### Salesforce metadata

The [ten metadata checks](https://github.com/mcarvin8/aplint/blob/main/docs/rules.md#salesforce-metadata)
catch broken references in permission sets, profiles, Flows and Lightning web components.
Enable only types your Salesforce project contains in full. For example, if you keep
all Apex classes locally, add this to `aplint.toml`.

```toml
[metadata]
complete-apex-classes = true
```

Run `npx aplint check force-app --select metadata` to check references across package directories.
Add `--cache --stats` to see reuse across scans. The engine tracks parent relationships
in LWC schema imports and can also check [package dependencies](https://github.com/mcarvin8/aplint/blob/main/docs/configuration.md#package-dependencies).

### Aura JavaScript

The [five default Aura checks](https://github.com/mcarvin8/aplint/blob/main/docs/rules.md#aura-javascript)
run on controllers, helpers and renderers in Aura bundles. For projects using Lightning
Locker, run `npx aplint check force-app --select aura,locker` to include its three checks.

### Lightning Web Components

The native engine checks JavaScript and TypeScript directly inside `lwc/<bundle>/` by default. Its
[48 LWC rules](https://github.com/mcarvin8/aplint/blob/main/docs/rules.md#lwc-javascript-and-typescript)
cover imports, DOM access, decorators, wire adapters, Apex calls, component lifecycle
checks and deprecated APIs. No ESLint setup or `tsconfig.json` is required.
Use `npx aplint rules --select lwc` to list them.

### Cache repeated checks

Run `npx aplint check . --cache --stats` to reuse findings for unchanged files and see cache hits and misses. Add `.aplint_cache/` to `.gitignore`. The [cache guide](https://github.com/mcarvin8/aplint/blob/main/docs/ci.md) explains dependency invalidation and CI usage.

### Preview and apply safe fixes

```sh
npx aplint rules --fixable
npx aplint check force-app --diff
npx aplint check force-app --fix
```

Review the diff before writing changes. The ten [fixable rules](https://mcarvin8.github.io/aplint/rules/#fixable) cover legacy test methods, unused locals, braces, combined declarations, annotation casing and whitespace. Mixed indentation fixes require an explicit tab width and indentation style. See [autofix safety checks](https://github.com/mcarvin8/aplint/blob/main/docs/autofix.md).

### Start the language server

Configure a compatible editor to launch `npx aplint server` over standard input and output. The [language server](https://github.com/mcarvin8/aplint/blob/main/docs/lsp.md) checks open documents and offers quick fixes. For cross-file Apex references and Flow subflows, launch `npx aplint server --project` from the Salesforce project root. Indexing large projects adds startup time and memory use. Only open documents receive diagnostics. Run `npx aplint check .` for a full report.

## Run as a library

```js
import { lint } from "@mcarvin/aplint";

const report = await lint({ paths: ["force-app"] });
console.log(report.diagnostics);
```

Use `lintSource()` for in-memory text and `rules()` to inspect the configured rule set. The [API guide](https://github.com/mcarvin8/aplint-node/blob/main/docs/api.md) includes CommonJS, baselines and autofixes through `runCli()`.

## Configure project rules

Use `aplint.toml` to select rules, override severity, exclude files and add custom Regex and [Apex XPath checks](docs/configuration.md#custom-apex-xpath-rules). You can also preview a migration from PMD or Salesforce Code Analyzer.

```sh
npx aplint migrate ruleset.xml
npx aplint migrate code-analyzer.yml
```

See [project configuration](https://github.com/mcarvin8/aplint-node/blob/main/docs/configuration.md) for examples and Salesforce package discovery.

## Fail CI only on new findings

Generate a baseline once with `npx aplint check . --generate-baseline` and commit `aplint-baseline.json`. In CI, read the committed snapshot.

```sh
npx aplint check . --baseline aplint-baseline.json
```

## Why a standalone Node CLI?

The CLI loads the native engine without starting Salesforce CLI or its plugins. This keeps startup costs low for short scans and pre-commit hooks. Compare [startup and full scans](https://mcarvin8.github.io/aplint/node/) against Salesforce Code Analyzer.

## Documentation

| Guide | Topics |
| --- | --- |
| [JavaScript API](https://github.com/mcarvin8/aplint-node/blob/main/docs/api.md) | File and source scans, rule metadata, baselines and CLI access |
| [Configuration and CI](https://github.com/mcarvin8/aplint-node/blob/main/docs/configuration.md) | Project setup, migration, rule options and baselines |
| [Benchmarks](https://github.com/mcarvin8/aplint-node/blob/main/docs/benchmarks.md) | Native parity checks and Salesforce CLI comparisons |
| [Rust engine](https://github.com/mcarvin8/aplint#documentation) | Rule coverage, compatibility and output formats |

## Supported Platforms

This package ships with prebuilt native binaries as platform-specific optional npm packages — your package manager installs only the one matching your `os` / `cpu` / `libc`:

| Platform    | Architectures                        |
| ----------- | ------------------------------------ |
| **macOS**   | x64 (Intel), arm64 (Apple Silicon)   |
| **Linux**   | x64 (gnu + musl), arm64 (gnu + musl) |
| **Windows** | x64, arm64                           |

## License

[MIT](https://github.com/mcarvin8/aplint-node/blob/main/LICENSE.md)
