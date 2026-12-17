// Start one process per project for warm samples, or print a single cold scan.
import { writeFileSync } from "node:fs";
import { lint } from "../index.mjs";

const [root, samplesFile, runs] = process.argv.slice(2);
const options = { paths: [root], isolated: true };
if (samplesFile) {
  await lint(options);
  const times = [];
  for (let i = 0; i < Number(runs); i++) {
    const start = performance.now();
    await lint(options);
    times.push(performance.now() - start);
  }
  writeFileSync(samplesFile, JSON.stringify(times));
} else {
  const result = await lint(options);
  for (const warning of result.warnings) console.error("aplint: %s", warning);
  process.stdout.write(`${JSON.stringify(result.diagnostics, null, 2)}\n`);
}
