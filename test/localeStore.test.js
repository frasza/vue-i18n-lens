const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createVscodeMock, loadWithVscodeMock } = require('./helpers/mockVscode');

function makeTempWorkspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'vue-i18n-lens-'));
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function createStore(workspaceRoot, config = {}) {
  const vscodeMock = createVscodeMock(config);
  const { LocaleStore } = loadWithVscodeMock(path.resolve(__dirname, '../out/localeStore.js'), vscodeMock);
  return new LocaleStore(workspaceRoot);
}

test('edits the matching namespaced file and keeps prefixed lookups intact', async () => {
  const workspaceRoot = makeTempWorkspace();
  writeJson(path.join(workspaceRoot, 'locales/en/common.json'), { hello: 'Hello' });
  writeJson(path.join(workspaceRoot, 'locales/en/pages.json'), { title: 'Title' });
  writeJson(path.join(workspaceRoot, 'locales/de/common.json'), { hello: 'Hallo' });

  const store = createStore(workspaceRoot, { localesPaths: ['locales'] });
  await store.init();

  assert.equal(store.getValue('common.hello', 'en'), 'Hello');
  assert.equal(store.getValue('pages.title', 'en'), 'Title');

  await store.setValue('pages.title', 'en', 'Updated title');

  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(workspaceRoot, 'locales/en/pages.json'), 'utf8')),
    { title: 'Updated title' },
  );
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(workspaceRoot, 'locales/en/common.json'), 'utf8')),
    { hello: 'Hello' },
  );
  assert.equal(store.getValue('pages.title', 'en'), 'Updated title');
  assert.equal(store.getValue('common.hello', 'en'), 'Hello');
});

test('creates a matching namespaced file for a new locale when a template exists', async () => {
  const workspaceRoot = makeTempWorkspace();
  writeJson(path.join(workspaceRoot, 'locales/en/pages.json'), { title: 'Title' });

  const store = createStore(workspaceRoot, { localesPaths: ['locales'] });
  await store.init();

  await store.setValue('pages.title', 'fr', 'Titre');

  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(workspaceRoot, 'locales/fr/pages.json'), 'utf8')),
    { title: 'Titre' },
  );
  assert.equal(store.getValue('pages.title', 'fr'), 'Titre');
});

test('falls back to creating locales/en.json when no locale directory exists yet', async () => {
  const workspaceRoot = makeTempWorkspace();
  const store = createStore(workspaceRoot);
  await store.init();

  await store.setValue('app.title', 'en', 'Hello');

  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(workspaceRoot, 'locales/en.json'), 'utf8')),
    { app: { title: 'Hello' } },
  );
  assert.equal(store.getValue('app.title', 'en'), 'Hello');
});
