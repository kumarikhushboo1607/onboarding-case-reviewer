import { z } from "zod";

export const SyntheticIdSchema = z
  .string()
  .max(32)
  .regex(/^SYN-[A-Z]+-\d{4}$/, "ID must match SYN-XXX-0000");

export const shortText = z.string().max(200);
export const longText = z.string().max(2000);
export const isoDate = z.iso.date().max(10);
export const isoDateTime = z.iso.datetime().max(30);
