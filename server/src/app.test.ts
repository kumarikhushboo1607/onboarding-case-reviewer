import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { HealthSchema } from "@ocr/shared";
import { createApp } from "./app";

describe("GET /api/health", () => {
  it("returns a valid health payload", async () => {
    const server = createApp().listen(0);
    const { port } = server.address() as AddressInfo;
    try {
      const res = await fetch(`http://localhost:${port}/api/health`);
      expect(HealthSchema.parse(await res.json())).toEqual({ status: "ok" });
    } finally {
      server.close();
    }
  });
});
