import * as vscode from 'vscode';
import { detectKeys } from './keyDetector';
import { LocaleStore } from './localeStore';

const DOCUMENT_SELECTOR: vscode.DocumentSelector = [
  { language: 'vue' },
  { language: 'javascript' },
  { language: 'typescript' },
  { language: 'javascriptreact' },
  { language: 'typescriptreact' },
];

type StoreAccessor = () => LocaleStore | undefined;

export function registerEditCommand(
  context: vscode.ExtensionContext,
  getStore: StoreAccessor,
  onDidChangeState: vscode.Event<void>,
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('vue-i18n-lens.editKey', async (keyArg?: string) => {
      const store = getStore();
      if (!store) { return; }

      const key = keyArg ?? (await getKeyAtCursor());
      if (!key) { return; }
      await showEditMenu(store, key);
    }),
    vscode.commands.registerCommand('vue-i18n-lens.openTranslationFile', async (key: string, locale: string) => {
      const store = getStore();
      if (!store || !key || !locale) { return; }

      const location = store.findKeyLocation(key, locale);
      if (!location) {
        vscode.window.showWarningMessage(`No translation file found for ${locale}: ${key}`);
        return;
      }

      const doc = await vscode.workspace.openTextDocument(location.filePath);
      const editor = await vscode.window.showTextDocument(doc);
      const pos = new vscode.Position(location.line, location.column);
      editor.selection = new vscode.Selection(pos, pos);
      editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
    }),
    vscode.languages.registerCodeLensProvider(DOCUMENT_SELECTOR, new I18nCodeLensProvider(getStore, onDidChangeState)),
    vscode.languages.registerHoverProvider(DOCUMENT_SELECTOR, new I18nHoverProvider(getStore)),
  );
}

async function getKeyAtCursor(): Promise<string | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) { return; }

  const line = editor.document.lineAt(editor.selection.active.line);
  const keys = detectKeys(line.text, line.lineNumber);
  const cursor = editor.selection.active.character;

  for (const k of keys) {
    if (cursor >= k.range.start && cursor <= k.range.end) { return k.key; }
  }
  if (keys.length === 1) { return keys[0].key; }
  if (keys.length > 1) {
    return vscode.window.showQuickPick(keys.map(k => k.key), { placeHolder: 'Select key to edit' });
  }
  return vscode.window.showInputBox({ prompt: 'Enter i18n key to edit' });
}

async function showEditMenu(store: LocaleStore, key: string): Promise<void> {
  const allValues = store.getAllValues(key);

  const items: vscode.QuickPickItem[] = store.getLocales().map(locale => {
    const value = allValues.get(locale);
    return {
      label: locale,
      description: value ?? '(not set)',
      detail: value !== undefined ? undefined : 'Click to add translation',
    };
  });

  items.push({ label: '$(add) Add new locale...', description: '' });

  const selected = await vscode.window.showQuickPick(items, {
    placeHolder: `Edit translations for: ${key}`,
  });
  if (!selected) { return; }

  let locale: string;
  if (selected.label.startsWith('$(add)')) {
    const newLocale = await vscode.window.showInputBox({ prompt: 'Enter locale code (e.g. fr, de, zh)' });
    if (!newLocale) { return; }
    locale = newLocale;
  } else {
    locale = selected.label;
  }

  const current = store.getValue(key, locale) ?? '';
  const newValue = await vscode.window.showInputBox({
    prompt: `Translation for "${key}" [${locale}]`,
    value: current,
  });
  if (newValue === undefined) { return; }

  await store.setValue(key, locale, newValue);
  vscode.window.showInformationMessage(`Updated ${locale}: ${key}`);
}

class I18nCodeLensProvider implements vscode.CodeLensProvider {
  private _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this._onDidChange.event;

  constructor(private getStore: StoreAccessor, onDidChangeState: vscode.Event<void>) {
    onDidChangeState(() => this._onDidChange.fire());
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const store = this.getStore();
    if (!store) { return []; }

    const lines = document.getText().split('\n');
    const lenses: vscode.CodeLens[] = [];

    for (let i = 0; i < lines.length; i++) {
      for (const k of detectKeys(lines[i], i)) {
        const range = new vscode.Range(i, k.range.start, i, k.range.end);
        lenses.push(new vscode.CodeLens(range, {
          title: store.getValue(k.key) !== undefined ? 'Edit translations' : 'Add translation',
          command: 'vue-i18n-lens.editKey',
          arguments: [k.key],
        }));
      }
    }

    return lenses;
  }
}

class I18nHoverProvider implements vscode.HoverProvider {
  constructor(private getStore: StoreAccessor) {}

  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const store = this.getStore();
    if (!store) { return; }

    const line = document.lineAt(position.line);
    const keys = detectKeys(line.text, position.line);

    for (const k of keys) {
      if (position.character < k.range.start || position.character > k.range.end) { continue; }

      const allValues = store.getAllValues(k.key);
      const lines: string[] = [`**i18n: \`${k.key}\`**\n`];

      for (const [locale, value] of allValues) {
        if (value !== undefined) {
          const args = encodeURIComponent(JSON.stringify([k.key, locale]));
          const openLink = `[$(go-to-file)](command:vue-i18n-lens.openTranslationFile?${args} "Open ${locale}.json at this key")`;
          lines.push(`- **${locale}** ${openLink}: ${value}`);
        } else {
          lines.push(`- **${locale}**: *(missing)*`);
        }
      }
      if (allValues.size === 0) { lines.push('*No translations found*'); }

      lines.push(`\n[Edit translations](command:vue-i18n-lens.editKey?${encodeURIComponent(JSON.stringify(k.key))})`);

      const md = new vscode.MarkdownString(lines.join('\n'), true);
      md.isTrusted = true;
      return new vscode.Hover(md, new vscode.Range(position.line, k.range.start, position.line, k.range.end));
    }
    return undefined;
  }
}
