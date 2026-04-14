const Module = require('module')

function createWatcher() {
  return {
    onDidChange() {},
    onDidCreate() {},
    onDidDelete() {},
    dispose() {},
  }
}

function createVscodeMock(config = {}) {
  class EventEmitter {
    constructor() {
      this.listeners = new Set()
      this.event = (listener) => {
        this.listeners.add(listener)
        return { dispose: () => this.listeners.delete(listener) }
      }
    }

    fire(value) {
      for (const listener of this.listeners) {
        listener(value)
      }
    }

    dispose() {
      this.listeners.clear()
    }
  }

  class ThemeColor {
    constructor(id) {
      this.id = id
    }
  }

  class Range {
    constructor(startLine, startCharacter, endLine, endCharacter) {
      this.start = { line: startLine, character: startCharacter }
      this.end = { line: endLine, character: endCharacter }
    }
  }

  class RelativePattern {
    constructor(base, pattern) {
      this.base = base
      this.pattern = pattern
    }
  }

  return {
    EventEmitter,
    ThemeColor,
    Range,
    RelativePattern,
    window: {
      activeTextEditor: undefined,
      createTextEditorDecorationType() {
        return {}
      },
      onDidChangeActiveTextEditor() {
        return { dispose() {} }
      },
      onDidChangeTextEditorSelection() {
        return { dispose() {} }
      },
    },
    workspace: {
      getConfiguration() {
        return {
          get(key) {
            if (key === 'sourceLanguage') {
              return config.sourceLanguage ?? 'en'
            }

            if (key === 'localesPaths') {
              return config.localesPaths ?? []
            }

            return undefined
          },
        }
      },
      onDidChangeTextDocument() {
        return { dispose() {} }
      },
      createFileSystemWatcher() {
        return createWatcher()
      },
    },
  }
}

function loadWithVscodeMock(modulePath, vscodeMock) {
  const originalLoad = Module._load

  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'vscode') {
      return vscodeMock
    }

    return originalLoad.call(this, request, parent, isMain)
  }

  delete require.cache[require.resolve(modulePath)]

  try {
    return require(modulePath)
  } finally {
    Module._load = originalLoad
  }
}

module.exports = {
  createVscodeMock,
  loadWithVscodeMock,
}
