# Vue i18n Lens

Lightweight editor extension that shows inline translation previews and lets you edit translations directly from Vue components.

A fast, focused alternative to i18n-ally — no framework detection, no tree views, no bloat. Just inline previews and a click-to-edit flow.

Supports **VS Code** and **Zed**.

## Features

**Inline preview** — translated text appears next to i18n keys. In VS Code, the key is replaced inline with grey italic text that reveals on click. In Zed, translations show as inlay hints after the expression.

**Click to edit** — hover over a key to see all translations. In VS Code, use the CodeLens link or hover menu to edit. In Zed, use the hover tooltip or code action.

**Auto-detection** — automatically finds locale directories (`locales/`, `i18n/`, `lang/`, etc.) and loads JSON files. Supports nested structures like `i18n/locales/`.

**Live reload** — file watchers update previews when locale files change on disk.

## Supported Patterns

| Pattern                 | Example                     |
| ----------------------- | --------------------------- |
| `$t()` / `this.$t()`    | `$t('common.hello')`        |
| `t()` / `tc()` / `te()` | `t('auth.login')`           |
| `i18n.t()`              | `i18n.t('errors.notFound')` |
| `v-t` directive         | `v-t="'nav.menu'"`          |
| `<i18n-t>` component    | `<i18n-t keypath="msg">`    |

Works in `.vue`, `.js`, `.ts`, `.jsx`, `.tsx` files.

## Locale File Structures

Both flat and nested directory layouts are supported:

```
# Flat
locales/en.json
locales/de.json

# Nested
i18n/locales/en.json
i18n/locales/sl.json

# Directory per locale
locales/en/common.json
locales/en/pages.json
```

## Configuration

| Setting                        | Default | Description                                                                              |
| ------------------------------ | ------- | ---------------------------------------------------------------------------------------- |
| `vue-i18n-lens.sourceLanguage` | `"en"`  | Language shown in the inline preview. Falls back to first available locale.              |
| `vue-i18n-lens.localesPaths`   | `[]`    | Manual paths to locale directories (relative to workspace root). Auto-detected if empty. |

## Installation

### VS Code

#### From .vsix

```bash
code --install-extension vue-i18n-lens-1.0.0.vsix
```

#### From source

```bash
git clone https://github.com/zanfras/vue-i18n-lens.git
cd vue-i18n-lens
npm install
npm run build
```

Then press F5 in VS Code to launch the Extension Development Host.

### Zed

#### From extensions (once published)

Search for "Vue i18n Lens" in the Zed extensions panel.

#### From source

1. Build the LSP server:

```bash
cd packages/lsp-server
npm install
npm run compile
```

2. Install the LSP server globally:

```bash
npm install -g .
```

3. In Zed, open the extensions panel and click **Install Dev Extension**, then select the `packages/zed-extension/` directory.

## Project Structure

```
vue-i18n-lens/
├── src/                          # VS Code extension
├── packages/
│   ├── lsp-server/               # Standalone Language Server (Node.js)
│   └── zed-extension/            # Zed extension (Rust/WASM)
├── test/
└── package.json
```

The LSP server powers the Zed extension and can also be used with any editor that supports the Language Server Protocol (Neovim, Sublime Text, Helix, etc.).

## License

MIT
