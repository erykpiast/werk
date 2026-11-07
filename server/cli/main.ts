#!/usr/bin/env bun
// The start-up of the werk command line: runs the chosen verb and exits with its code.
import { runCli } from "./run";

void runCli(process.argv.slice(2), {
  out: (text) => console.log(text),
  err: (text) => console.error(text),
}).then((code) => process.exit(code));
