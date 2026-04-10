import * as vscode from 'vscode';
import { LocaleStore } from './localeStore';
import { Decorator } from './decorator';
import { registerEditCommand } from './editCommand';

let store: LocaleStore | undefined;
let decorator: Decorator | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const workspaceFolders = vscode.workspace.workspaceFolders;
  if (!workspaceFolders?.length) { return; }

  const root = workspaceFolders[0].uri.fsPath;

  store = new LocaleStore(root);
  await store.init();

  if (store.getLocales().length === 0) {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.json');
    const reinit = async () => {
      watcher.dispose();
      await store!.init();
      if (store!.getLocales().length > 0) {
        startDecorating(context);
      }
    };
    watcher.onDidCreate(reinit);
    context.subscriptions.push(watcher);
    registerEditCommand(context, store);
    return;
  }

  startDecorating(context);

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('vue-i18n-lens')) {
        store?.dispose();
        store = new LocaleStore(root);
        store.init().then(() => {
          if (decorator) { decorator.dispose(); }
          decorator = new Decorator(store!);
          decorator.activate();
        });
      }
    }),
  );
}

function startDecorating(context: vscode.ExtensionContext): void {
  if (!store) { return; }

  decorator = new Decorator(store);
  decorator.activate();
  registerEditCommand(context, store);

  context.subscriptions.push(
    { dispose: () => store?.dispose() },
    { dispose: () => decorator?.dispose() },
  );
}

export function deactivate(): void {
  store?.dispose();
  decorator?.dispose();
}
