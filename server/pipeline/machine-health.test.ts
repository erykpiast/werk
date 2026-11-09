import { expect, test } from "bun:test";
import { isHealthy } from "./machine-health";

const calm = { load1: 1, cpus: 8, processes: 100, processLimit: 1000 };

test("a quiet machine below 80 percent of its process limit is healthy", () => {
  expect(isHealthy(calm)).toBe(true);
});
test("a one-minute load at the processor count is not healthy", () => {
  expect(isHealthy({ ...calm, load1: 8 })).toBe(false);
  expect(isHealthy({ ...calm, load1: 7.9 })).toBe(true);
});
test("processes at 80 percent of the limit are not healthy", () => {
  expect(isHealthy({ ...calm, processes: 800 })).toBe(false);
  expect(isHealthy({ ...calm, processes: 799 })).toBe(true);
});
test("a machine with no process limit is judged by its load alone", () => {
  const { processLimit: _, ...open } = calm;
  expect(isHealthy({ ...open, processes: 99999 })).toBe(true);
});
