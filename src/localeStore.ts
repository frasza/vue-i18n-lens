import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';

const AUTO_DETECT_DIRS = ['locales', 'locale', 'i18n', 'lang', 'langs', 'language', 'languages', 'messages'];
const IGNORE_DIRS = new Set(['node_modules', 'dist', 'build', '.git', 'tmp', 'vendor', 'target', '.nuxt', '.next', '.output']);
const LOCALE_CODE_RE = /^[a-z]{2,3}(?:[-_][A-Za-z]{2,4})?$/;
const CONFIG_NS = 'vue-i18n-lens';

function isLocaleCode(name: string): boolean {
  return LOCALE_CODE_RE.test(name);
}

type LocaleFileLayout = 'flat' | 'localeDir';

interface LocaleFileEntry {
  locale: string;
  data: Record<string, unknown>;
  prefix: string;
  localeRoot: string;
  layout: LocaleFileLayout;
  relativeFilePath?: string;
}

export class LocaleStore {
  private flatCache = new Map<string, Map<string, string>>(); // locale -> (dotpath -> value)
  private fileData = new Map<string, LocaleFileEntry>(); // filePath -> parsed
  private _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChange = this._onDidChange.event;
  private watchers: vscode.FileSystemWatcher[] = [];
  private localePaths: string[] = [];
  private reloadTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private workspaceRoot: string) {}

  async init(): Promise<void> {
    this.localePaths = this.resolveLocalePaths();
    this.loadAll();
    this.setupWatchers();
  }

  dispose(): void {
    if (this.reloadTimer) { clearTimeout(this.reloadTimer); }
    this.watchers.forEach(w => w.dispose());
    this._onDidChange.dispose();
  }

  getValue(key: string, locale?: string): string | undefined {
    const lang = locale ?? this.getSourceLanguage();
    return this.flatCache.get(lang)?.get(key);
  }

  getLocales(): string[] {
    return [...this.flatCache.keys()];
  }

  getAllValues(key: string): Map<string, string | undefined> {
    const result = new Map<string, string | undefined>();
    for (const locale of this.getLocales()) {
      result.set(locale, this.flatCache.get(locale)?.get(key));
    }
    return result;
  }

  findKeyLocation(key: string, locale: string): { filePath: string; line: number; column: number } | undefined {
    const match = this.findBestEntry(locale, key);
    if (!match) { return; }

    const valueExists = this.flatCache.get(locale)?.has(key);
    if (!valueExists) { return; }

    let raw: string;
    try {
      raw = fs.readFileSync(match.filePath, 'utf-8');
    } catch {
      return;
    }

    const parts = match.pathInFile.split('.').filter(Boolean);
    const pos = findKeyPosition(raw, parts);
    if (!pos) { return; }

    return { filePath: match.filePath, line: pos.line, column: pos.column };
  }

  async setValue(key: string, locale: string, value: string): Promise<void> {
    const resolved = this.resolveFileForKey(locale, key);
    const data = resolved.entry.data;

    this.setNestedValue(data, resolved.pathInFile, value);

    const dir = path.dirname(resolved.targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(resolved.targetPath, JSON.stringify(data, null, 2) + '\n', 'utf-8');

    this.fileData.set(resolved.targetPath, resolved.entry);
    this.rebuildCacheForLocale(locale);
    this._onDidChange.fire();
  }

  getSourceLanguage(): string {
    const configured = vscode.workspace.getConfiguration(CONFIG_NS).get<string>('sourceLanguage') ?? 'en';
    if (this.flatCache.has(configured)) { return configured; }
    const locales = this.getLocales();
    return locales.length > 0 ? locales[0] : configured;
  }

  // --- Private ---

  private resolveLocalePaths(): string[] {
    const configured = vscode.workspace.getConfiguration(CONFIG_NS).get<string[]>('localesPaths') ?? [];
    if (configured.length > 0) {
      return configured.map(p => path.resolve(this.workspaceRoot, p));
    }
    return this.autoDetectLocalePaths(this.workspaceRoot);
  }

  private autoDetectLocalePaths(root: string): string[] {
    const found: string[] = [];
    this.scanForLocaleDirs(root, 0, found);
    return found.filter(p =>
      !found.some(other => other !== p && other.startsWith(p + path.sep))
    );
  }

  private scanForLocaleDirs(dir: string, depth: number, result: string[]): void {
    if (depth > 4) { return; }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) { continue; }
      if (IGNORE_DIRS.has(entry.name)) { continue; }
      const full = path.join(dir, entry.name);
      if (AUTO_DETECT_DIRS.includes(entry.name.toLowerCase())) {
        if (this.hasJsonFiles(full)) { result.push(full); }
        if (depth < 3) { this.scanForLocaleDirs(full, depth + 1, result); }
      } else if (depth < 3) {
        this.scanForLocaleDirs(full, depth + 1, result);
      }
    }
  }

  private hasJsonFiles(dir: string): boolean {
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const e of entries) {
        if (e.isFile() && e.name.endsWith('.json')) { return true; }
        if (e.isDirectory() && isLocaleCode(e.name)) {
          const sub = fs.readdirSync(path.join(dir, e.name), { withFileTypes: true });
          if (sub.some(s => s.isFile() && s.name.endsWith('.json'))) { return true; }
        }
      }
    } catch { /* ignore */ }
    return false;
  }

  private loadAll(): void {
    this.fileData.clear();
    this.flatCache.clear();

    for (const localeDir of this.localePaths) {
      this.loadDirectory(localeDir);
    }
  }

  private loadDirectory(dir: string): void {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && entry.name.endsWith('.json')) {
        const locale = path.basename(entry.name, '.json');
        this.loadJsonFile(full, {
          locale,
          prefix: '',
          localeRoot: dir,
          layout: 'flat',
        });
      } else if (entry.isDirectory() && isLocaleCode(entry.name)) {
        this.loadLocaleDir(full, entry.name, dir, '', '');
      }
    }
  }

  private loadLocaleDir(
    dir: string,
    locale: string,
    localeRoot: string,
    prefix: string,
    relativeDir: string,
  ): void {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && entry.name.endsWith('.json')) {
        const namespace = path.basename(entry.name, '.json');
        const nsPrefix = prefix ? `${prefix}.${namespace}` : namespace;
        this.loadJsonFile(full, {
          locale,
          prefix: nsPrefix,
          localeRoot,
          layout: 'localeDir',
          relativeFilePath: path.join(relativeDir, entry.name),
        });
      } else if (entry.isDirectory()) {
        const nsPrefix = prefix ? `${prefix}.${entry.name}` : entry.name;
        this.loadLocaleDir(full, locale, localeRoot, nsPrefix, path.join(relativeDir, entry.name));
      }
    }
  }

  private loadJsonFile(filePath: string, meta: Omit<LocaleFileEntry, 'data'>): void {
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { return; }

      const data = parsed as Record<string, unknown>;
      this.fileData.set(filePath, { ...meta, data });

      if (!this.flatCache.has(meta.locale)) {
        this.flatCache.set(meta.locale, new Map());
      }
      this.flatten(data, meta.prefix, this.flatCache.get(meta.locale)!);
    } catch {
      // Skip invalid JSON
    }
  }

  private flatten(obj: unknown, prefix: string, result: Map<string, string>): void {
    if (typeof obj === 'string') {
      result.set(prefix, obj);
      return;
    }
    if (typeof obj === 'number' || typeof obj === 'boolean') {
      result.set(prefix, String(obj));
      return;
    }
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      for (const [k, v] of Object.entries(obj)) {
        this.flatten(v, prefix ? `${prefix}.${k}` : k, result);
      }
    }
  }

  private rebuildCacheForLocale(locale: string): void {
    const flat = new Map<string, string>();
    for (const [, entry] of this.fileData) {
      if (entry.locale === locale) {
        this.flatten(entry.data, entry.prefix, flat);
      }
    }
    this.flatCache.set(locale, flat);
  }

  private setupWatchers(): void {
    this.watchers.forEach(w => w.dispose());
    this.watchers = [];

    for (const dir of this.localePaths) {
      this.addWatcher(dir);
    }
  }

  private addWatcher(dir: string): void {
    const pattern = new vscode.RelativePattern(dir, '**/*.json');
    const watcher = vscode.workspace.createFileSystemWatcher(pattern);

    const debouncedReload = () => {
      if (this.reloadTimer) { clearTimeout(this.reloadTimer); }
      this.reloadTimer = setTimeout(() => {
        this.loadAll();
        this._onDidChange.fire();
      }, 200);
    };

    watcher.onDidChange(debouncedReload);
    watcher.onDidCreate(debouncedReload);
    watcher.onDidDelete(debouncedReload);
    this.watchers.push(watcher);
  }

  private resolveFileForKey(locale: string, key: string): {
    targetPath: string;
    pathInFile: string;
    entry: LocaleFileEntry;
  } {
    const existing = this.findBestEntry(locale, key);
    if (existing) {
      return {
        targetPath: existing.filePath,
        pathInFile: existing.pathInFile,
        entry: existing.entry,
      };
    }

    const template = this.findBestEntry(undefined, key);
    if (template) {
      const targetPath = this.buildTargetPath(template.entry, locale);
      const entry: LocaleFileEntry = {
        ...template.entry,
        locale,
        data: {},
      };
      this.ensureLocalePath(entry.localeRoot);
      return {
        targetPath,
        pathInFile: template.pathInFile,
        entry,
      };
    }

    const localeRoot = this.localePaths[0] ?? path.join(this.workspaceRoot, 'locales');
    let entry: LocaleFileEntry;
    let targetPath: string;
    let pathInFile = key;

    if (this.prefersLocaleDirectories() && key.includes('.')) {
      const [namespace, ...rest] = key.split('.');
      entry = {
        locale,
        data: {},
        prefix: namespace,
        localeRoot,
        layout: 'localeDir',
        relativeFilePath: `${namespace}.json`,
      };
      targetPath = this.buildTargetPath(entry, locale);
      pathInFile = rest.join('.');
    } else {
      entry = {
        locale,
        data: {},
        prefix: '',
        localeRoot,
        layout: 'flat',
      };
      targetPath = this.buildTargetPath(entry, locale);
    }

    this.ensureLocalePath(localeRoot);
    return { targetPath, pathInFile, entry };
  }

  private findBestEntry(
    locale: string | undefined,
    key: string,
  ): { filePath: string; pathInFile: string; entry: LocaleFileEntry } | undefined {
    let bestMatch: { filePath: string; pathInFile: string; entry: LocaleFileEntry } | undefined;

    for (const [filePath, entry] of this.fileData) {
      if (locale && entry.locale !== locale) { continue; }
      if (!this.matchesEntryPrefix(entry.prefix, key)) { continue; }

      if (!bestMatch || entry.prefix.length > bestMatch.entry.prefix.length) {
        bestMatch = {
          filePath,
          pathInFile: this.stripPrefix(key, entry.prefix),
          entry,
        };
      }
    }

    return bestMatch;
  }

  private matchesEntryPrefix(prefix: string, key: string): boolean {
    return prefix === '' || key.startsWith(`${prefix}.`);
  }

  private stripPrefix(key: string, prefix: string): string {
    return prefix ? key.slice(prefix.length + 1) : key;
  }

  private buildTargetPath(entry: LocaleFileEntry, locale: string): string {
    if (entry.layout === 'localeDir') {
      return path.join(entry.localeRoot, locale, entry.relativeFilePath ?? 'messages.json');
    }
    return path.join(entry.localeRoot, `${locale}.json`);
  }

  private prefersLocaleDirectories(): boolean {
    for (const entry of this.fileData.values()) {
      if (entry.layout === 'localeDir') {
        return true;
      }
    }
    return false;
  }

  private ensureLocalePath(dir: string): void {
    if (this.localePaths.includes(dir)) { return; }
    this.localePaths.push(dir);
    this.addWatcher(dir);
  }

  private setNestedValue(data: Record<string, unknown>, key: string, value: string): void {
    const parts = key.split('.').filter(Boolean);
    if (parts.length === 0) { return; }

    let obj: Record<string, unknown> = data;
    for (let i = 0; i < parts.length - 1; i++) {
      if (typeof obj[parts[i]] !== 'object' || obj[parts[i]] === null || Array.isArray(obj[parts[i]])) {
        obj[parts[i]] = {};
      }
      obj = obj[parts[i]] as Record<string, unknown>;
    }

    obj[parts[parts.length - 1]] = value;
  }
}

function findKeyPosition(text: string, pathParts: string[]): { line: number; column: number } | undefined {
  let i = 0;
  const n = text.length;

  const skipWs = (): void => {
    while (i < n) {
      const c = text[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; }
      else { break; }
    }
  };

  const readString = (): string => {
    i++; // opening "
    let s = '';
    while (i < n) {
      const c = text[i];
      if (c === '\\' && i + 1 < n) {
        const next = text[i + 1];
        if (next === 'u' && i + 5 < n) {
          s += String.fromCharCode(parseInt(text.slice(i + 2, i + 6), 16));
          i += 6;
        } else {
          const esc: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
          s += esc[next] ?? next;
          i += 2;
        }
      } else if (c === '"') {
        i++;
        return s;
      } else {
        s += c;
        i++;
      }
    }
    return s;
  };

  const skipValue = (): void => {
    skipWs();
    const c = text[i];
    if (c === '"') { readString(); return; }
    if (c === '{') { skipContainer('{', '}'); return; }
    if (c === '[') { skipContainer('[', ']'); return; }
    while (i < n && !',}]\n\r\t '.includes(text[i])) { i++; }
  };

  const skipContainer = (open: string, close: string): void => {
    let depth = 0;
    while (i < n) {
      const c = text[i];
      if (c === '"') { readString(); continue; }
      if (c === open) { depth++; i++; continue; }
      if (c === close) {
        depth--;
        i++;
        if (depth === 0) { return; }
        continue;
      }
      i++;
    }
  };

  const offsetToLineCol = (offset: number): { line: number; column: number } => {
    let line = 0;
    let col = 0;
    for (let p = 0; p < offset; p++) {
      if (text[p] === '\n') { line++; col = 0; } else { col++; }
    }
    return { line, column: col };
  };

  skipWs();
  if (text[i] !== '{') { return; }

  for (let depth = 0; depth < pathParts.length; depth++) {
    const target = pathParts[depth];
    const isLast = depth === pathParts.length - 1;

    skipWs();
    if (text[i] !== '{') { return; }
    i++;

    let found = false;
    while (i < n) {
      skipWs();
      if (text[i] === '}') { i++; break; }
      if (text[i] !== '"') { i++; continue; }

      const keyStart = i;
      const key = readString();

      skipWs();
      if (text[i] === ':') { i++; }
      skipWs();

      if (key === target) {
        if (isLast) {
          return offsetToLineCol(keyStart);
        }
        found = true;
        break;
      }

      skipValue();
      skipWs();
      if (text[i] === ',') { i++; }
    }
    if (!found) { return; }
  }
  return;
}
