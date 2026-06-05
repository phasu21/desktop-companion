import { expect, test } from "vitest";
import { AGENT_VERSION } from "../../src/agent/smoke";

test("toolchain runs", () => {
  expect(AGENT_VERSION).toBe("0.0.0");
});
