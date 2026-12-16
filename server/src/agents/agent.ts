import type { AgentName } from "@ocr/shared";
import type { z } from "zod";
import type { SafeLlmClient } from "../security/safe-llm-client";

export interface AgentContext {
  readonly now: Date;
  /** Aborted when the attempt times out. */
  readonly signal: AbortSignal;
  /** The only LLM access an agent has. It masks PII and checks the reply. */
  readonly llm: SafeLlmClient;
}

export interface Agent<I, O> {
  readonly name: AgentName;
  readonly goal: string;
  /** Dot paths of the case fields the agent may read. The Supervisor shares nothing else. */
  readonly dataScope: readonly string[];
  readonly inputSchema: z.ZodType<I>;
  readonly outputSchema: z.ZodType<O>;
  /** Takes unknown because the input is validated against inputSchema first. */
  run(input: unknown, ctx: AgentContext): Promise<O>;
}

/** Validates input before and output after the agent's own logic. */
export abstract class BaseAgent<I, O> implements Agent<I, O> {
  abstract readonly name: AgentName;
  abstract readonly goal: string;
  abstract readonly dataScope: readonly string[];
  abstract readonly inputSchema: z.ZodType<I>;
  abstract readonly outputSchema: z.ZodType<O>;

  async run(input: unknown, ctx: AgentContext): Promise<O> {
    const parsed = this.inputSchema.parse(input);
    return this.outputSchema.parse(await this.evaluate(parsed, ctx));
  }

  protected abstract evaluate(input: I, ctx: AgentContext): O | Promise<O>;
}

export const isoDay = (date: Date): string => date.toISOString().slice(0, 10);

/** Lower case, with runs of spaces and commas collapsed to one space. */
export const normalise = (text: string): string =>
  text.toLowerCase().replace(/[\s,]+/g, " ").trim();
