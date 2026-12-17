import { isDeepStrictEqual } from "node:util";

// Compare every field in order, including duplicates. Limit mismatch samples.
export function compare(expected, actual) {
  if (!Array.isArray(expected) || !Array.isArray(actual)) {
    throw new TypeError("Expected JSON arrays of diagnostics");
  }
  const examples = [];
  let differences = 0;
  for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
    if (!isDeepStrictEqual(expected[i], actual[i])) {
      differences++;
      if (examples.length < 5)
        examples.push({ index: i, expected: expected[i], actual: actual[i] });
    }
  }
  return { differences, examples };
}
