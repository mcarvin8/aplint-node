import { expect, test } from "vitest";
import { compare } from "../scripts/parity.mjs";

const finding = {
  path: "Example.cls",
  line: 1,
  column: 2,
  code: "AL401",
  rule: "EmptyCatchBlock",
  category: "errorprone",
  severity: "error",
  message: "Empty catch block",
};
test("compares every field but ignores object key order", () => {
  expect(compare([finding], [{ message: finding.message, ...finding }]).differences).toBe(0);
  for (const key of Object.keys(finding)) {
    expect(compare([finding], [{ ...finding, [key]: null }]).differences).toBe(1);
  }
});

test("detects reordered, duplicate, missing and extra diagnostics", () => {
  const other = { ...finding, line: 2 };
  expect(compare([finding, other], [other, finding]).differences).toBe(2);
  expect(compare([finding, finding], [finding]).differences).toBe(1);
  expect(compare([], [other]).differences).toBe(1);
  expect(() => compare(null, [])).toThrow(TypeError);
});
