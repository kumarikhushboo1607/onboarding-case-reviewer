import { describe, expect, it } from "vitest";
import { SyntheticIdSchema } from "./index";

describe("SyntheticIdSchema", () => {
  it("accepts SYN-XXX-0000", () => {
    expect(SyntheticIdSchema.safeParse("SYN-CAS-0001").success).toBe(true);
  });

  it.each(["CAS-0001", "SYN-CA-0001", "SYN-CAS-001", "syn-cas-0001", "SYN-CAS-00011"])(
    "rejects %s",
    (id) => {
      expect(SyntheticIdSchema.safeParse(id).success).toBe(false);
    },
  );
});
