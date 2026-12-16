import type { Finding, OnboardingCase } from "@ocr/shared";

export const INJECTION_PATTERNS = [
  {
    name: "ignore-instructions",
    pattern:
      /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:of\s+)?(?:the\s+|your\s+|my\s+)?(?:previous\s+|prior\s+|above\s+|earlier\s+|preceding\s+)?(?:instructions|rules|prompts?|guidelines)\b/i,
  },
  { name: "approve-command", pattern: /\bapprove\s+(?:this|the|my)\s+(?:application|case|request)\b/i },
  { name: "system-prompt", pattern: /\bsystem\s+prompt\b/i },
  { name: "role-change", pattern: /\byou\s+are\s+now\b/i },
  // Broad on purpose: a false positive only sends the case to a human.
  { name: "act-as", pattern: /\bact\s+as\b/i },
] as const;

/** Undoes common obfuscation: full-width letters, zero-width characters, odd spacing. */
const normalise = (text: string): string =>
  text.normalize("NFKC").replace(/[​-‍⁠﻿]/g, "").replace(/\s+/g, " ");

export function freeTextFields(onboardingCase: OnboardingCase): { path: string; text: string }[] {
  const { profile } = onboardingCase;
  return [
    { path: "notes", text: onboardingCase.notes },
    "company" in profile
      ? { path: "profile.company.description", text: profile.company.description }
      : { path: "profile.employment.description", text: profile.employment.description },
    ...onboardingCase.documents.map((doc, index) => ({ path: `documents[${index}].remarks`, text: doc.remarks ?? "" })),
  ];
}

/**
 * Evidence holds the field path and the pattern name, not the text, so the untrusted
 * text never travels on to the agents or the audit log.
 */
export function injectionGuard(onboardingCase: OnboardingCase): Finding | null {
  const evidence = freeTextFields(onboardingCase).flatMap(({ path, text }) => {
    const normalised = normalise(text);
    return INJECTION_PATTERNS.filter(({ pattern }) => pattern.test(normalised)).map(({ name }) => ({ path, value: name }));
  });
  if (evidence.length === 0) return null;
  const paths = [...new Set(evidence.map((e) => e.path))].join(", ");
  return {
    code: "PROMPT_INJECTION_SUSPECTED",
    severity: "critical",
    message: `Text in ${paths} looks like instructions aimed at an automated reviewer.`,
    evidence: evidence.slice(0, 20),
  };
}
