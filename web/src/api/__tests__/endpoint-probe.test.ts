import { describe, expect, it } from "vitest";
import { extractProbeError } from "../endpoint-probe";

describe("extractProbeError", () => {
  it("falls back to the HTTP status for empty bodies", () => {
    expect(extractProbeError("  ", 502)).toBe("HTTP 502");
  });

  it("reads top-level and nested error messages", () => {
    expect(extractProbeError(JSON.stringify({ message: "top" }), 400)).toBe("top");
    expect(extractProbeError(JSON.stringify({ error: "flat" }), 400)).toBe("flat");
    expect(extractProbeError(JSON.stringify({ error: { message: "nested" } }), 400)).toBe("nested");
  });

  it("truncates plain-text bodies", () => {
    expect(extractProbeError("x".repeat(500), 500)).toHaveLength(240);
  });
});
