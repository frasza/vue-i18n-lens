# Vue i18n Lens

Lightweight VS Code extension that shows inline translation previews and lets you edit translations directly from Vue components.

A fast, focused alternative to i18n-ally — no framework detection, no tree views, no bloat. Just inline previews and a click-to-edit flow.

## Features

**Inline preview** — translated text replaces the key inline as grey italic text. Clicking or selecting the preview reveals the original i18n key. Missing translations show in red.

**Click to edit** — hover over a key to see all translations and click "Edit translations", or use the CodeLens link above each key. Opens a quick pick to select a locale and edit the value.

**Auto-detection** — automatically finds locale directories (`locales/`, `i18n/`, `lang/`, etc.) and loads JSON files. Supports nested structures like `i18n/locales/`.

**Live reload** — file watchers update decorations when locale files change on disk.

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

### From .vsix

```bash
code --install-extension vue-i18n-lens-1.0.0.vsix
```

### From source

```bash
git clone https://github.com/zanfras/vue-i18n-lens.git
cd vue-i18n-lens
npm install
npm run build
```

Then press F5 in VS Code to launch the Extension Development Host.

## License

MIT
