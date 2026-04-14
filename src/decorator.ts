import * as vscode from 'vscode'
import { detectKeysInDocument } from './keyDetector'
import { LocaleStore } from './localeStore'

const SUPPORTED_LANGUAGES = new Set([
  'vue',
  'javascript',
  'typescript',
  'javascriptreact',
  'typescriptreact',
])

const TRANSLATED_DECORATION = vscode.window.createTextEditorDecorationType({
  color: 'transparent',
  letterSpacing: '-1em',
  before: {
    color: new vscode.ThemeColor('editorCodeLens.foreground'),
    fontStyle: 'italic',
    margin: '0 0.5em 0 0',
  },
})

const MISSING_DECORATION = vscode.window.createTextEditorDecorationType({
  after: {
    color: '#e74c3c',
    fontStyle: 'italic',
    margin: '0 0 0 0.5em',
  },
})

export class Decorator {
  private timeout: ReturnType<typeof setTimeout> | undefined
  private disposables: vscode.Disposable[] = []

  constructor(private store: LocaleStore) {}

  activate(): void {
    this.disposables.push(
      vscode.window.onDidChangeActiveTextEditor(() => this.triggerUpdate()),
      vscode.window.onDidChangeTextEditorSelection((e) => {
        if (
          vscode.window.activeTextEditor?.document === e.textEditor.document
        ) {
          this.triggerUpdate()
        }
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (vscode.window.activeTextEditor?.document === e.document) {
          this.triggerUpdate()
        }
      }),
      this.store.onDidChange(() => this.triggerUpdate()),
    )
    this.triggerUpdate()
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose())
    if (this.timeout) {
      clearTimeout(this.timeout)
    }
  }

  private triggerUpdate(): void {
    if (this.timeout) {
      clearTimeout(this.timeout)
    }
    this.timeout = setTimeout(() => this.updateDecorations(), 80)
  }

  private updateDecorations(): void {
    const editor = vscode.window.activeTextEditor
    if (!editor) {
      return
    }

    if (!SUPPORTED_LANGUAGES.has(editor.document.languageId)) {
      editor.setDecorations(TRANSLATED_DECORATION, [])
      editor.setDecorations(MISSING_DECORATION, [])
      return
    }

    const keys = detectKeysInDocument(editor.document.getText())
    const { translated, missing } = buildDecorations(
      keys,
      this.store,
      editor.selection.active,
    )

    editor.setDecorations(TRANSLATED_DECORATION, translated)
    editor.setDecorations(MISSING_DECORATION, missing)
  }
}

interface CursorPosition {
  line: number
  character: number
}

interface DecorationState {
  translated: vscode.DecorationOptions[]
  missing: vscode.DecorationOptions[]
}

export function buildDecorations(
  keys: ReturnType<typeof detectKeysInDocument>,
  store: Pick<LocaleStore, 'getValue'>,
  activeCursor: CursorPosition | undefined,
): DecorationState {
  const translated: vscode.DecorationOptions[] = []
  const missing: vscode.DecorationOptions[] = []

  for (const k of keys) {
    const value = store.getValue(k.key)
    const keyRange = new vscode.Range(
      k.line,
      k.range.start,
      k.line,
      k.range.end,
    )
    const afterKeyRange = new vscode.Range(
      k.line,
      k.range.end + 1,
      k.line,
      k.range.end + 1,
    )
    if (value !== undefined) {
      const displayText =
        value.length > 60 ? value.substring(0, 57) + '...' : value
      const revealStart = Math.max(0, k.range.start - displayText.length)
      const isRevealed =
        activeCursor?.line === k.line &&
        activeCursor.character >= revealStart &&
        activeCursor.character <= k.range.end

      if (isRevealed) {
        continue
      }
      translated.push({
        range: keyRange,
        renderOptions: { before: { contentText: displayText } },
      })
    } else {
      missing.push({
        range: afterKeyRange,
        renderOptions: { after: { contentText: '  (missing translation)' } },
      })
    }
  }

  return { translated, missing }
}
