import {
  createConnection,
  TextDocuments,
  ProposedFeatures,
  InitializeParams,
  InitializeResult,
  TextDocumentSyncKind,
  InlayHintParams,
  InlayHint,
  InlayHintKind,
  HoverParams,
  Hover,
  MarkupKind,
  CodeActionParams,
  CodeAction,
  CodeActionKind,
  DidChangeConfigurationNotification,
  Position,
} from 'vscode-languageserver/node';

import { TextDocument } from 'vscode-languageserver-textdocument';
import { LocaleStore, LocaleStoreSettings } from './localeStore';
import { detectKeysInDocument, detectKeys } from './keyDetector';

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);

let store: LocaleStore | undefined;

const SUPPORTED_LANGUAGES = new Set([
  'vue',
  'vue.js',
  'javascript',
  'typescript',
  'javascriptreact',
  'typescriptreact',
  'jsx',
  'tsx',
]);

connection.onInitialize((params: InitializeParams): InitializeResult => {
  const workspaceFolders = params.workspaceFolders;
  const rootUri = workspaceFolders?.[0]?.uri ?? params.rootUri;

  if (rootUri) {
    const rootPath = fileUriToPath(rootUri);
    store = new LocaleStore(rootPath);

    const settings = (params.initializationOptions ?? {}) as LocaleStoreSettings;
    store.configure(settings);
    store.init();

    connection.console.log(`[vue-i18n-lens] Workspace: ${rootPath}, locales: ${store.getLocales().join(', ') || '(none)'}`);

    store.on('change', () => {
      sendInlayHintRefresh();
    });
  }

  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      inlayHintProvider: true,
      hoverProvider: true,
      codeActionProvider: {
        codeActionKinds: [CodeActionKind.QuickFix],
      },
    },
  };
});

connection.onInitialized(() => {
  connection.client.register(DidChangeConfigurationNotification.type, undefined);
});

connection.onDidChangeConfiguration((_change) => {
  connection.workspace.getConfiguration('vue-i18n-lens').then((config) => {
    if (store && config) {
      store.configure({
        localesPaths: config.localesPaths,
        sourceLanguage: config.sourceLanguage,
      });
      store.reload();
      sendInlayHintRefresh();
    }
  });
});

function sendInlayHintRefresh(): void {
  try {
    connection.languages.inlayHint.refresh();
  } catch {
    // Client may not support refresh
  }
}

// --- Inlay Hints (replaces VS Code decorations) ---

connection.languages.inlayHint.on((params: InlayHintParams): InlayHint[] => {
  if (!store || store.getLocales().length === 0) { return []; }

  const doc = documents.get(params.textDocument.uri);
  if (!doc) { return []; }

  if (!isSupportedLanguage(doc.languageId)) { return []; }

  const keys = detectKeysInDocument(doc.getText());
  const hints: InlayHint[] = [];

  for (const k of keys) {
    // Only process keys within the requested range
    if (k.line < params.range.start.line || k.line > params.range.end.line) {
      continue;
    }

    const value = store.getValue(k.key);
    const hintPos = Position.create(k.line, k.expressionEnd);

    if (value !== undefined) {
      const displayText = value.length > 60 ? value.substring(0, 57) + '...' : value;
      hints.push({
        position: hintPos,
        label: displayText,
        paddingLeft: true,
        tooltip: {
          kind: MarkupKind.Markdown,
          value: buildTooltipMarkdown(k.key),
        },
      });
    } else {
      hints.push({
        position: hintPos,
        label: '(missing translation)',
        paddingLeft: true,
        tooltip: {
          kind: MarkupKind.Markdown,
          value: `**i18n: \`${k.key}\`**\n\n*No translation found*`,
        },
      });
    }
  }

  return hints;
});

// --- Hover ---

connection.onHover((params: HoverParams): Hover | null => {
  if (!store || store.getLocales().length === 0) { return null; }

  const doc = documents.get(params.textDocument.uri);
  if (!doc) { return null; }

  if (!isSupportedLanguage(doc.languageId)) { return null; }

  const line = doc.getText({
    start: { line: params.position.line, character: 0 },
    end: { line: params.position.line + 1, character: 0 },
  });

  const keys = detectKeys(line, params.position.line);

  for (const k of keys) {
    if (params.position.character < k.range.start || params.position.character > k.range.end) {
      continue;
    }

    return {
      contents: {
        kind: MarkupKind.Markdown,
        value: buildTooltipMarkdown(k.key),
      },
      range: {
        start: { line: k.line, character: k.range.start },
        end: { line: k.line, character: k.range.end },
      },
    };
  }

  return null;
});

// --- Code Actions ---

connection.onCodeAction((params: CodeActionParams): CodeAction[] => {
  if (!store || store.getLocales().length === 0) { return []; }

  const doc = documents.get(params.textDocument.uri);
  if (!doc) { return []; }

  if (!isSupportedLanguage(doc.languageId)) { return []; }

  const actions: CodeAction[] = [];

  for (let line = params.range.start.line; line <= params.range.end.line; line++) {
    const lineText = doc.getText({
      start: { line, character: 0 },
      end: { line: line + 1, character: 0 },
    });

    const keys = detectKeys(lineText, line);

    for (const k of keys) {
      const value = store.getValue(k.key);
      const title = value !== undefined
        ? `i18n: Edit translations for '${k.key}'`
        : `i18n: Add translation for '${k.key}'`;

      actions.push({
        title,
        kind: CodeActionKind.QuickFix,
        command: {
          title,
          command: 'vue-i18n-lens.editKey',
          arguments: [k.key],
        },
      });
    }
  }

  return actions;
});

// --- Custom request: get all translations for a key ---

connection.onRequest('vue-i18n-lens/translations', (params: { key: string }) => {
  if (!store) { return { locales: {}, key: params.key }; }

  const allValues = store.getAllValues(params.key);
  const locales: Record<string, string | null> = {};
  for (const [locale, value] of allValues) {
    locales[locale] = value ?? null;
  }

  return { key: params.key, locales };
});

// --- Custom request: set a translation value ---

connection.onRequest('vue-i18n-lens/setTranslation', (params: { key: string; locale: string; value: string }) => {
  if (!store) { return { success: false }; }

  try {
    store.setValue(params.key, params.locale, params.value);
    sendInlayHintRefresh();
    return { success: true };
  } catch (e) {
    return { success: false, error: String(e) };
  }
});

// --- Helpers ---

function isSupportedLanguage(languageId: string): boolean {
  return SUPPORTED_LANGUAGES.has(languageId.toLowerCase());
}

function buildTooltipMarkdown(key: string): string {
  if (!store) { return ''; }

  const allValues = store.getAllValues(key);
  const lines: string[] = [`**i18n: \`${key}\`**\n`];

  for (const [locale, value] of allValues) {
    lines.push(`- **${locale}**: ${value ?? '*(missing)*'}`);
  }
  if (allValues.size === 0) {
    lines.push('*No translations found*');
  }

  return lines.join('\n');
}

function fileUriToPath(uri: string): string {
  if (uri.startsWith('file://')) {
    return decodeURIComponent(uri.slice(7));
  }
  return uri;
}

documents.listen(connection);
connection.listen();
