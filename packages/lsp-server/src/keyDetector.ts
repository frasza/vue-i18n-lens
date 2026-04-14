export interface DetectedKey {
  key: string;
  range: { start: number; end: number };
  /** End offset of the full expression (past the closing quote/paren) */
  expressionEnd: number;
  line: number;
}

const PATTERNS: RegExp[] = [
  /(?:this\.\$|(?<!\w)\$|(?<!\w)i18n\.|(?<!\w))(?:t[ce]?)\(\s*(['"`])((?:(?!\1).)+?)\1/g,
  /v-t=["'](['"`])((?:(?!\1).)+?)\1["']/g,
  /i18n(?:-\w+)?\s+(?:\w+=["'][^"']*["']\s+)*(?:key)?path=["']((?:(?!["']).)+?)["']/g,
];

// Characters that commonly follow the key in each pattern.
// Pattern 0: $t('key') — after the match we have the closing quote, then scan for ')'
// Pattern 1: v-t="'key'" — match ends at closing quote+outer quote
// Pattern 2: keypath="key" — match ends at closing quote
function findExpressionEnd(line: string, matchEnd: number, patternIndex: number): number {
  if (patternIndex === 0) {
    // The regex matched up to the closing quote. Scan forward for the closing ')'.
    let i = matchEnd;
    while (i < line.length) {
      if (line[i] === ')') { return i + 1; }
      i++;
    }
    return matchEnd;
  }
  // For patterns 1 and 2 the full match already covers the expression
  return matchEnd;
}

export function detectKeys(line: string, lineNumber: number): DetectedKey[] {
  const results: DetectedKey[] = [];

  for (let pi = 0; pi < PATTERNS.length; pi++) {
    const pattern = PATTERNS[pi];
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(line)) !== null) {
      const key = pi === 2 ? match[1] : match[2];
      if (!key || key.includes('${')) { continue; }

      const keyStart = line.indexOf(key, match.index);
      const keyEnd = keyStart + key.length;
      const matchEnd = match.index + match[0].length;
      const expressionEnd = findExpressionEnd(line, matchEnd, pi);

      results.push({
        key,
        range: { start: keyStart, end: keyEnd },
        expressionEnd,
        line: lineNumber,
      });
    }
  }

  return results;
}

export function detectKeysInDocument(text: string): DetectedKey[] {
  const lines = text.split('\n');
  const results: DetectedKey[] = [];

  for (let i = 0; i < lines.length; i++) {
    results.push(...detectKeys(lines[i], i));
  }

  return results;
}
