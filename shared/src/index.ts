import { z } from "zod";
import { SyntheticIdSchema } from "./common";

export { SyntheticIdSchema };
export * from "./case";
export * from "./results";
export * from "./run";

export const CaseSchema = z.strictObject({
  id: SyntheticIdSchema,
  status: z.enum(["new"]),
});
export type Case = z.infer<typeof CaseSchema>;

export const HealthSchema = z.strictObject({ status: z.literal("ok") });
export type Health = z.infer<typeof HealthSchema>;
