export const MAX_GLOSSARY_TERMS = 25;
export const MAX_GLOSSARY_PAIRS = 50;

export interface GlossaryPair {
  source: string;
  target: string;
}

export interface Glossary {
  terms: string[];
  pairs: GlossaryPair[];
}

const LIST_MARKER_PATTERN = /^[-*・•]\s*/;
const PAIR_SEPARATOR_PATTERN = /\s*(?:->|→|=|:|：|\t)\s*/;

export function parseGlossary(text: string): Glossary {
  const terms: string[] = [];
  const pairs: GlossaryPair[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim().replace(LIST_MARKER_PATTERN, "");
    if (line.length === 0) continue;
    const match = PAIR_SEPARATOR_PATTERN.exec(line);
    if (!match) {
      terms.push(line);
      continue;
    }
    const source = line.slice(0, match.index).trim();
    const target = line.slice(match.index + match[0].length).trim();
    if (source.length > 0) {
      pairs.push({ source, target });
    }
  }
  return { terms, pairs };
}

export function serializeGlossary(glossary: Glossary): string {
  return [
    ...glossary.terms,
    ...glossary.pairs.map((pair) => `${pair.source} = ${pair.target}`),
  ].join("\n");
}

function sameTerm(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;
}

export function addGlossaryTerm(glossary: Glossary, rawTerm: string): Glossary {
  const term = rawTerm.trim();
  if (
    term.length === 0 ||
    glossary.terms.length >= MAX_GLOSSARY_TERMS ||
    glossary.terms.some((existing) => sameTerm(existing, term))
  ) {
    return glossary;
  }
  return { ...glossary, terms: [...glossary.terms, term] };
}

export function addGlossaryPair(glossary: Glossary, rawPair: GlossaryPair): Glossary {
  const source = rawPair.source.trim();
  const target = rawPair.target.trim();
  if (source.length === 0 || target.length === 0) return glossary;
  const existing = glossary.pairs.findIndex((pair) => sameTerm(pair.source, source));
  if (existing >= 0) {
    const pairs = glossary.pairs.slice();
    pairs[existing] = { source, target };
    return { ...glossary, pairs };
  }
  if (glossary.pairs.length >= MAX_GLOSSARY_PAIRS) return glossary;
  return { ...glossary, pairs: [...glossary.pairs, { source, target }] };
}
