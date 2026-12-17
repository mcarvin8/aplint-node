"""Compare installed sf and the release build of the local Node CLI."""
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

APEX = ("--ignore", "flow,regex")
CASES = [
    ("Single class", "apex-recipes", "AtFutureRecipes.cls", APEX, ["pmd:Apex"]),
    ("Apex", "apex-recipes", None, APEX, ["pmd:Apex"]),
    ("Flow", "dreamhouse-lwc", None, ("--select", "flow"), ["flow"]),
    ("Regex", "NPSP", None, ("--select", "regex"), ["regex"]),
    ("Combined", "apex-recipes", None, (), ["pmd:Apex", "flow", "regex"]),
    ("Large Apex", "NPSP", "force-app", APEX, ["pmd:Apex"]),
]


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


def measure(cmd, output, engines, memory):
    # Sample the process tree separately so polling doesn't affect timings.
    peak = 0
    with output.open("wb") as stream:
        start = time.perf_counter()
        with subprocess.Popen(cmd, stdout=subprocess.DEVNULL if engines else stream) as proc:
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
        count = validate(data, engines)
    elif isinstance(data, list):
        count = len(data)
    else:
        raise ValueError("Expected aplint JSON diagnostics")
    return count, elapsed, peak / 2**20, data["versions"] if engines else None


def benchmark(case, root, runs, tmp):
    label, project, filename, flags, engines = case
    project_dir = root / project
    target = project_dir
    if filename:
        target = project_dir / filename if filename == "force-app" else next(project_dir.rglob(filename))
    if not target.exists():
        raise FileNotFoundError(target)
    print(f"Checking {label} on {target}", flush=True)
    result = dict(label=label, project=project, target=target.relative_to(root).as_posix(),
                  revision=version("git", "-C", str(project_dir), "rev-parse", "HEAD"),
                  selectors=engines, aplintFlags=flags)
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
            count, ms, rss, versions = measure(cmd, path, engines if tool == "sf" else None, i == 0)
            if i == 0:
                result[tool] = dict(findings=count, peakMiB=round(rss, 1), ms=[])
                if versions:
                    result["engines"] = versions
            else:
                if count != result[tool]["findings"]:
                    raise ValueError(f"Inconsistent {tool} finding count for {label}")
                result[tool]["ms"].append(ms)
    return result


def version(*args):
    return subprocess.check_output(args, text=True).strip()


def main():
    root = Path(sys.argv[1]).resolve()
    runs = int(os.environ.get("RUNS", "5"))
    if not 1 <= runs <= 20:
        raise ValueError("RUNS must be between 1 and 20")
    out = Path(os.environ.get("OUT", "target/salesforce-out"))
    out.mkdir(parents=True, exist_ok=True)
    results = []
    report = dict(plugin=os.getenv("ANALYZER_VERSION"), node=version("node", "--version"), sf=version(shutil.which("sf"), "--version"),
                  aplint=version("node", "bin/aplint.cjs", "--version"), runs=runs, results=results)
    lines = ["## aplint-node vs Salesforce CLI", "",
             f"{report['aplint']} / Node {report['node']} / {report['sf']}",
             f"Means of {runs} fresh processes after one untimed scan per tool. RSS in MiB.",
             "Counts are informational. Engine defaults and file discovery can differ.", "",
             "| Case | Project | Node ms | sf ms | sf / Node | Node RSS | sf RSS | Findings Node / sf |",
             "|---|---|---:|---:|---:|---:|---:|---:|"]
    for case in CASES:
        with tempfile.TemporaryDirectory() as tmp:
            row = benchmark(case, root, runs, Path(tmp))
        results.append(row)
        node, sf = row["node"], row["sf"]
        a, b = statistics.mean(node["ms"]), statistics.mean(sf["ms"])
        line = (f"| {row['label']} | {row['project']} | {a:.1f} | {b:.1f} | {b/a:.1f}x | "
                f"{node['peakMiB']} | {sf['peakMiB']} | {node['findings']} / {sf['findings']} |")
        print(line, flush=True)
        lines.append(line)
        (out / "results.json").write_text(json.dumps(report, indent=2) + "\n")
        (out / "summary.md").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
