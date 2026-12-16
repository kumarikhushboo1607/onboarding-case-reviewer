import { z } from "zod";
import { SyntheticIdSchema } from "./common";

export { SyntheticIdSchema };
export * from "./api";
export * from "./case";
export * from "./results";
export * from "./run";

export const HealthSchema = z.strictObject({ status: z.literal("ok") });
export type Health = z.infer<typeof HealthSchema>;
