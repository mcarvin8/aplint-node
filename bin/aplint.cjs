#!/usr/bin/env node
try {
  const { runCli } = require("../index.js");
  process.exitCode = runCli(process.argv.slice(2));
} catch (error) {
  console.error("Error:", error.message);
  process.exitCode = 1;
}
