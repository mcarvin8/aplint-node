# Benchmarks and parity

The [benchmarks](https://mcarvin8.github.io/aplint/node/) measure version and help commands
separately from full scans. A full scan also includes engine initialization, file discovery,
analysis and reporting.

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
exclude AppExchange to preserve the earlier comparison scope. Both the Apex and combined
cases exclude LWC because the Salesforce command does not run the ESLint engine.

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

[Back to the README](../README.md)
