import { z } from "zod";

export const SyntheticIdSchema = z
  .string()
  .regex(/^SYN-[A-Z]{3}-\d{4}$/, "ID must match SYN-XXX-0000");

export const CaseSchema = z.strictObject({
  id: SyntheticIdSchema,
  status: z.enum(["new"]),
});
export type Case = z.infer<typeof CaseSchema>;

export const HealthSchema = z.strictObject({ status: z.literal("ok") });
export type Health = z.infer<typeof HealthSchema>;
