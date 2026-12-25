import { describe, it, expect } from "vitest";
import { parseOtlpTarget, renderBootstrap } from "../src/instrument/otel.js";

describe("--otlp given as the full traces URL", () => {
  it.each(["http://localhost:4318/v1/traces", "http://localhost:4318/v1/traces/"])(
    "exports to /v1/traces once for %s",
    (raw) => {
      const bootstrap = renderBootstrap(parseOtlpTarget(raw), "svc");
      expect(bootstrap).toContain('url: "http://localhost:4318/v1/traces"');
    },
  );
});
