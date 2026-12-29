"""Compare installed sf and the release build of the local Node CLI."""
from collections import Counter
import xml.etree.ElementTree as ET
import json
import os
from pathlib import Path
import shutil
import statistics
import subprocess
import sys
import tempfile
import time

import psutil

APEX = ("--ignore", "flow,regex,appexchange,lwc")
CASES = [
    ("Single class", "apex-recipes", "AtFutureRecipes.cls", APEX, ["pmd:Apex"]),
    ("Apex", "apex-recipes", None, APEX, ["pmd:Apex"]),
    ("Flow", "dreamhouse-lwc", None, ("--select", "flow"), ["flow"]),
    ("Regex", "NPSP", None, ("--select", "regex"), ["regex"]),
    ("AppExchange", "apex-recipes", None, ("--select", "appexchange"), ["appexchange"]),
    ("Combined", "apex-recipes", None, ("--ignore", "lwc"), ["pmd:Apex", "appexchange", "flow", "regex"]),
    ("Large Apex", "NPSP", "force-app", APEX, ["pmd:Apex"]),
]


def apex_selectors(xml):
    rules = ET.fromstring(xml).findall("{*}rule")
    names = sorted({rule.attrib["ref"].rsplit("/", 1)[-1] for rule in rules})
    if not names:
        raise ValueError("Empty aplint PMD inventory")
    return ["pmd:" + name for name in names]


def appexchange_selectors(inventory):
    names = sorted({rule["name"] for rule in inventory if rule["category"] == "appexchange"})
    if not names:
        raise ValueError("Empty AppExchange inventory")
    return ["pmd:" + name for name in names]


def expand_case(case, exchange):
    label, project, filename, flags, engines = case
    if "appexchange" in engines:
        engines = [e for e in engines if e != "appexchange"] + exchange
    return label, project, filename, flags, engines


def differences(node, sf):
    return {rule: node.get(rule, 0) - sf.get(rule, 0)
            for rule in sorted(set(node) | set(sf)) if node.get(rule, 0) != sf.get(rule, 0)}


def validate(report, engines):
    versions = report["versions"]
    expected = {name.split(":")[0] for name in engines}
    if "unknown" in versions.values() or not expected.issubset(versions):
        raise ValueError(f"Missing or failed engine: {versions}")
    for item in report["violations"]:
        if item["engine"] not in expected or item["rule"] in (
            "UninstantiableEngineError", "UnexpectedError", "EngineError"
        ):
            raise ValueError(item)
    if report["violationCounts"]["total"] != len(report["violations"]):
        raise ValueError("Incomplete Code Analyzer report")
    return len(report["violations"])


def measure(cmd, output, engines, memory, env):
    # Sample the process tree separately so polling doesn't affect timings.
    peak = 0
    with output.open("wb") as stream:
        start = time.perf_counter()
        with subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL if engines else stream) as proc:
            if memory:
                parent = psutil.Process(proc.pid)
                while proc.poll() is None:
                    try:
                        processes = [parent, *parent.children(recursive=True)]
                        total = 0
                        for child in processes:
                            try:
                                total += child.memory_info().rss
                            except psutil.NoSuchProcess:
                                pass
                        peak = max(peak, total)
                    except psutil.NoSuchProcess:
                        break
                    time.sleep(0.01)
            if proc.wait():
                raise subprocess.CalledProcessError(proc.returncode, cmd)
            elapsed = (time.perf_counter() - start) * 1000
    data = json.loads(output.read_bytes())
    if engines:
        validate(data, engines)
        findings = data["violations"]
    elif isinstance(data, list):
        findings = data
    else:
        raise ValueError("Expected aplint JSON diagnostics")
    return Counter(item["rule"] for item in findings), elapsed, peak / 2**20, data["versions"] if engines else None


class SalesforceCountMismatch(ValueError):
    pass


def benchmark(case, root, runs, tmp, selectors):
    # Keep one complete, internally consistent series including its warmup.
    for attempt in (1, 2):
        folder = tmp / str(attempt)
        folder.mkdir()
        try:
            row = run_case(case, root, runs, folder, selectors)
        except SalesforceCountMismatch as error:
            if attempt == 2:
                raise
            print(f"::warning::{error}. Discarding this series and repeating the case once.", flush=True)
        else:
            row["attempts"] = attempt
            return row


def run_case(case, root, runs, tmp, selectors):
    label, project, filename, flags, engines = case
    project_dir = root / project
    env = os.environ.copy()
    env.pop("PMD_APEX_ROOT_DIRECTORY", None)
    if "pmd:Apex" in engines and selectors:
        env["PMD_APEX_ROOT_DIRECTORY"] = str(project_dir)
        engines = selectors + [e for e in engines if e != "pmd:Apex"]
    target = project_dir
    if filename:
        target = project_dir / filename if filename == "force-app" else next(project_dir.rglob(filename))
    if not target.exists():
        raise FileNotFoundError(target)
    print(f"Checking {label} on {target}", flush=True)
    result = dict(label=label, project=project, target=target.relative_to(root).as_posix(),
                  revision=version("git", "-C", str(project_dir), "rev-parse", "HEAD"),
                  selectors=engines, aplintFlags=flags, pmdRoot=project if "PMD_APEX_ROOT_DIRECTORY" in env else None)
    for i in range(runs + 1):
        for tool in (["node", "sf"] if i % 2 == 0 else ["sf", "node"]):
            path = tmp / f"{tool}-{i}.json"
            if tool == "sf":
                cmd = [shutil.which("sf"), "code-analyzer", "run", "--workspace", str(target)]
                for engine in engines:
                    cmd.extend(["--rule-selector", engine])
                cmd.extend(["--output-file", str(path)])
            else:
                cmd = ["node", "bin/aplint.cjs", "check", "--isolated", "--exit-zero",
                       "--format", "json", *flags, "--", str(target)]
            counts, ms, rss, versions = measure(
                cmd, path, engines if tool == "sf" else None, i == 0, env
            )
            if i == 0:
                result[tool] = dict(findings=sum(counts.values()), byRule=counts, peakMiB=round(rss, 1), ms=[])
                if versions:
                    result["engines"] = versions
            else:
                if counts != result[tool]["byRule"]:
                    delta = differences(counts, result[tool]["byRule"])
                    error = SalesforceCountMismatch if tool == "sf" else ValueError
                    raise error(f"{label} {tool} sample {i} minus warmup by rule: {delta}")
                result[tool]["ms"].append(ms)
    result["delta"] = differences(result["node"]["byRule"], result["sf"]["byRule"])
    return result


def version(*args):
    return subprocess.check_output(args, text=True).strip()


def startup(runs, expected):
    native = os.environ.get("APLINT", "aplint")
    sf = shutil.which("sf")
    if version(native, "--version") != expected:
        raise ValueError("Native and Node aplint versions differ")
    commands = [
        ("aplint --version", [native, "--version"]),
        ("node bin/aplint.cjs --version", ["node", "bin/aplint.cjs", "--version"]),
        ("sf --version", [sf, "--version"]),
        ("sf code-analyzer run --help", [sf, "code-analyzer", "run", "--help"]),
    ]
    samples = {name: [] for name, _ in commands}
    for i in range(runs + 1):
        offset = i % len(commands)
        for name, command in commands[offset:] + commands[:offset]:
            start = time.perf_counter()
            subprocess.run(command, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            elapsed = (time.perf_counter() - start) * 1000
            if i:
                samples[name].append(elapsed)
    return samples


def main():
    root = Path(sys.argv[1]).resolve()
    runs = int(os.environ.get("RUNS", "5"))
    if not 1 <= runs <= 20:
        raise ValueError("RUNS must be between 1 and 20")
    out = Path(os.environ.get("OUT", "target/salesforce-out"))
    out.mkdir(parents=True, exist_ok=True)
    results = []
    report = dict(schemaVersion=2, plugin=os.getenv("ANALYZER_VERSION"), node=version("node", "--version"), sf=version(shutil.which("sf"), "--version"),
                  aplint=version("node", "bin/aplint.cjs", "--version"), runs=runs, results=results)
    report["startupMs"] = startup(runs, report["aplint"])
    lines = ["## aplint-node vs Salesforce CLI", "",
             f"{report['aplint']} / Node {report['node']} / {report['sf']}",
             f"Means of {runs} fresh processes after one untimed scan per tool. RSS in MiB.",
             "Counts are informational. Engine defaults and file discovery can differ.", "",
             "| Case | Project | Node ms | sf ms | sf / Node | Node RSS | sf RSS | Findings Node / sf |",
             "|---|---|---:|---:|---:|---:|---:|---:|"]
    selectors = apex_selectors(version("node", "bin/aplint.cjs", "rules", "--format", "pmd-ruleset"))
    exchange = appexchange_selectors(json.loads(version("node", "bin/aplint.cjs", "rules", "--format", "json")))
    details = ["", "### Finding count differences (Node minus sf)", "",
               "| Case | Rule | Node | sf | Delta |", "|---|---|---:|---:|---:|"]
    startup_lines = ["", "### CLI startup without linting", "",
                    "Fresh processes after one warmup. Help includes command loading and rendering.",
                    "", "| Command | Mean ms |", "|---|---:|"]
    for command, values in report["startupMs"].items():
        startup_lines.append(f"| `{command}` | {statistics.mean(values):.1f} |")
    baseline = ("Broad PMD baseline", "apex-recipes", None, APEX, ["pmd:Apex"])
    for case in [*CASES, baseline]:
        case = expand_case(case, exchange)
        with tempfile.TemporaryDirectory() as tmp:
            row = benchmark(case, root, runs, Path(tmp), None if case == baseline else selectors)
        results.append(row)
        node, sf = row["node"], row["sf"]
        a, b = statistics.mean(node["ms"]), statistics.mean(sf["ms"])
        line = (f"| {row['label']} | {row['project']} | {a:.1f} | {b:.1f} | {b/a:.1f}x | "
                f"{node['peakMiB']} | {sf['peakMiB']} | {node['findings']} / {sf['findings']} |")
        print(line, flush=True)
        lines.append(line)
        if row["attempts"] > 1:
            print(f"Using the complete second series for {row['label']}", flush=True)
        for rule, delta in row["delta"].items():
            details.append(f"| {row['label']} | {rule} | {node['byRule'].get(rule, 0)} "
                           f"| {sf['byRule'].get(rule, 0)} | {delta:+d} |")
        (out / "results.json").write_text(json.dumps(report, indent=2) + "\n")
        (out / "summary.md").write_text("\n".join(lines + details + startup_lines) + "\n")


if __name__ == "__main__":
    main()
