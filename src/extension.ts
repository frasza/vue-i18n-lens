import * as vscode from 'vscode';
import { LocaleStore } from './localeStore';
import { Decorator } from './decorator';
import { registerEditCommand } from './editCommand';

let store: LocaleStore | undefined;
let decorator: Decorator | undefined;
let storeChangeSubscription: vscode.Disposable | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const workspaceFolders = vscode.workspace.workspaceFolders;
  if (!workspaceFolders?.length) { return; }

  const root = workspaceFolders[0].uri.fsPath;
  const featureStateChanged = new vscode.EventEmitter<void>();

  store = await createStore(root, featureStateChanged);
  registerEditCommand(context, () => store, featureStateChanged.event);
  refreshDecorator();

  const bootstrapWatcher = vscode.workspace.createFileSystemWatcher('**/*.json');
  bootstrapWatcher.onDidCreate(async () => {
    if (!store || store.getLocales().length > 0) { return; }
    await reloadStore(root, featureStateChanged);
  });
  context.subscriptions.push(featureStateChanged, bootstrapWatcher);

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(async e => {
      if (e.affectsConfiguration('vue-i18n-lens')) {
        await reloadStore(root, featureStateChanged);
      }
    }),
    { dispose: () => storeChangeSubscription?.dispose() },
  );
}

async function createStore(root: string, featureStateChanged: vscode.EventEmitter<void>): Promise<LocaleStore> {
  const nextStore = new LocaleStore(root);
  await nextStore.init();

  storeChangeSubscription?.dispose();
  storeChangeSubscription = nextStore.onDidChange(() => {
    if (!decorator && nextStore.getLocales().length > 0) {
      startDecorating();
    }
    featureStateChanged.fire();
  });

  return nextStore;
}

async function reloadStore(root: string, featureStateChanged: vscode.EventEmitter<void>): Promise<void> {
  decorator?.dispose();
  decorator = undefined;
  store?.dispose();
  store = await createStore(root, featureStateChanged);
  refreshDecorator();
  featureStateChanged.fire();
}

function refreshDecorator(): void {
  if (!store || store.getLocales().length === 0) {
    decorator?.dispose();
    decorator = undefined;
    return;
  }

  startDecorating();
}

function startDecorating(): void {
  if (!store) { return; }
  if (decorator) { return; }

  decorator = new Decorator(store);
  decorator.activate();
}

export function deactivate(): void {
  storeChangeSubscription?.dispose();
  store?.dispose();
  decorator?.dispose();
}
