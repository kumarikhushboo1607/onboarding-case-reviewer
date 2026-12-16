import type { OnboardingCase } from "@ocr/shared";

export type KnownPii = { kind: "NAME" | "ID" | "DOB" | "ADDRESS"; value: string };
type PiiKind = KnownPii["kind"] | "EMAIL" | "PHONE" | "DATE";

/** Patterns for PII the case does not list. Run after the known values, in this order. */
const DETECTORS: { kind: PiiKind; pattern: RegExp; accept?: (match: string) => boolean }[] = [
  { kind: "EMAIL", pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  { kind: "ID", pattern: /\bSYN-[A-Z]+-\d{4}\b/g },
  { kind: "ID", pattern: /\b[A-Z]{1,2}\d{6,9}\b/g },
  { kind: "DATE", pattern: /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/g },
  { kind: "PHONE", pattern: /\+?\(?\d[\d\s().-]{6,}\d/g, accept: (m) => m.replace(/\D/g, "").length >= 8 },
  {
    kind: "ADDRESS",
    pattern: /\b\d{1,5}\s+(?:[A-Z][a-z]+\s+){1,3}(?:Street|St|Road|Rd|Lane|Ln|Avenue|Ave|Drive|Dr|Way|Close|Court|Ct|Place|Pl)\b/g,
  },
  { kind: "NAME", pattern: /\b(?:Mr|Mrs|Ms|Miss|Dr)\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/g },
];

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type MaskResult = {
  masked: string[];
  /** Distinct values masked, per kind. Never the values themselves. */
  counts: Record<string, number>;
};

/**
 * Replaces PII with tokens such as [NAME_1]. The same value gets the same token in
 * every text. Known values (longest first) go before the pattern detectors.
 */
export function piiMasker(texts: readonly string[], known: readonly KnownPii[]): MaskResult {
  const tokens = new Map<string, string>();
  const counts: Record<string, number> = {};
  const tokenFor = (kind: PiiKind, value: string): string => {
    const key = `${kind}:${value.toLowerCase().replace(/\s+/g, " ").trim()}`;
    const existing = tokens.get(key);
    if (existing) return existing;
    const n = (counts[kind] ?? 0) + 1;
    counts[kind] = n;
    const token = `[${kind}_${n}]`;
    tokens.set(key, token);
    return token;
  };

  const knownPatterns = known
    .map((k) => ({ kind: k.kind, value: k.value.trim() }))
    .filter((k) => k.value.length > 0)
    .sort((a, b) => b.value.length - a.value.length)
    .map((k) => ({ kind: k.kind, pattern: new RegExp(escapeRegExp(k.value).replace(/\s+/g, "\\s+"), "gi") }));
  const rules: { kind: PiiKind; pattern: RegExp; accept?: (match: string) => boolean }[] = [...knownPatterns, ...DETECTORS];

  const masked = texts.map((text) =>
    rules.reduce(
      (out, { kind, pattern, accept }) =>
        out.replace(pattern, (match) => (accept && !accept(match) ? match : tokenFor(kind, match))),
      text,
    ),
  );
  return { masked, counts };
}

/** The personal values a case holds, for piiMasker. */
export function knownPiiFrom(onboardingCase: OnboardingCase): KnownPii[] {
  const { identity, address } = onboardingCase.profile;
  const pii: KnownPii[] = [
    { kind: "NAME", value: identity.name },
    { kind: "ID", value: identity.idDocumentNumber },
    { kind: "DOB", value: identity.dateOfBirth },
    { kind: "ADDRESS", value: address.line1 },
  ];
  for (const doc of onboardingCase.documents) {
    pii.push({ kind: "ID", value: doc.number });
    if (doc.type !== "company_registration") pii.push({ kind: "NAME", value: doc.nameOnDocument });
    if (doc.dateOfBirthOnDocument) pii.push({ kind: "DOB", value: doc.dateOfBirthOnDocument });
    if (doc.addressOnDocument) pii.push({ kind: "ADDRESS", value: doc.addressOnDocument });
  }
  return pii;
}
