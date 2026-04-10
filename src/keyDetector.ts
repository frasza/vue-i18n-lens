export interface DetectedKey {
  key: string;
  range: { start: number; end: number }; // character offsets within the line
  line: number;
}

// Matches:
//   $t('key')  $t("key")  $t(`key`)
//   t('key')   t("key")   t(`key`)
//   $tc('key') $te('key') etc.
//   i18n.t('key')  i18n.tc('key')
//   this.$t('key')
//   v-t="'key'"  v-t='"key"'
//   :label="$t('key')"
//   i18n path="key"  i18n-t keypath="key"
const PATTERNS: RegExp[] = [
  // $t('key'), this.$t('key'), i18n.t('key'), t('key'), tc('key'), te('key'), $tc, $te, etc.
  /(?:this\.\$|(?<!\w)\$|(?<!\w)i18n\.|(?<!\w))(?:t[ce]?)\(\s*(['"`])((?:(?!\1).)+?)\1/g,
  // v-t="'key'" or v-t='"key"' or v-t="`key`"
  /v-t=["'](['"`])((?:(?!\1).)+?)\1["']/g,
  // <i18n path="key"> or <i18n-t keypath="key">
  /i18n(?:-\w+)?\s+(?:\w+=["'][^"']*["']\s+)*(?:key)?path=["']((?:(?!["']).)+?)["']/g,
];

export function detectKeys(line: string, lineNumber: number): DetectedKey[] {
  const results: DetectedKey[] = [];

  for (const pattern of PATTERNS) {
    // Reset lastIndex for each line
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(line)) !== null) {
      // The key is always in the last capturing group with content
      const key = pattern === PATTERNS[2] ? match[1] : match[2];
      if (!key || key.includes('${')) { continue; } // Skip template literals with expressions

      // Find the position of the key string in the match
      const keyStart = line.indexOf(key, match.index);
      const keyEnd = keyStart + key.length;

      results.push({
        key,
        range: { start: keyStart, end: keyEnd },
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
