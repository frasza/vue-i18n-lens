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

export class LocaleStore {
  private flatCache = new Map<string, Map<string, string>>(); // locale -> (dotpath -> value)
  private fileData = new Map<string, { locale: string; data: Record<string, unknown> }>(); // filePath -> parsed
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

  async setValue(key: string, locale: string, value: string): Promise<void> {
    // Find existing file for this locale
    let targetPath: string | undefined;
    let data: Record<string, unknown> | undefined;
    for (const [fp, entry] of this.fileData) {
      if (entry.locale === locale) {
        targetPath = fp;
        data = entry.data;
        break;
      }
    }

    if (!targetPath || !data) {
      const dir = this.localePaths[0];
      if (!dir) { return; }
      targetPath = path.join(dir, `${locale}.json`);
      data = {};
      this.fileData.set(targetPath, { locale, data });
    }

    // Set nested value
    const parts = key.split('.');
    let obj: Record<string, unknown> = data;
    for (let i = 0; i < parts.length - 1; i++) {
      if (typeof obj[parts[i]] !== 'object' || obj[parts[i]] === null) {
        obj[parts[i]] = {};
      }
      obj = obj[parts[i]] as Record<string, unknown>;
    }
    obj[parts[parts.length - 1]] = value;

    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(targetPath, JSON.stringify(data, null, 2) + '\n', 'utf-8');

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
        this.loadJsonFile(full, locale);
      } else if (entry.isDirectory() && isLocaleCode(entry.name)) {
        this.loadLocaleDir(full, entry.name, '');
      }
    }
  }

  private loadLocaleDir(dir: string, locale: string, prefix: string): void {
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
        this.loadJsonFile(full, locale, nsPrefix);
      } else if (entry.isDirectory()) {
        const nsPrefix = prefix ? `${prefix}.${entry.name}` : entry.name;
        this.loadLocaleDir(full, locale, nsPrefix);
      }
    }
  }

  private loadJsonFile(filePath: string, locale: string, prefix?: string): void {
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const data = JSON.parse(raw);
      this.fileData.set(filePath, { locale, data });

      if (!this.flatCache.has(locale)) {
        this.flatCache.set(locale, new Map());
      }
      this.flatten(data, prefix ?? '', this.flatCache.get(locale)!);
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
        this.flatten(entry.data, '', flat);
      }
    }
    this.flatCache.set(locale, flat);
  }

  private setupWatchers(): void {
    for (const dir of this.localePaths) {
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
  }
}
