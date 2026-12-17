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

## License

MIT
