const test = require('node:test')
const assert = require('node:assert/strict')

const { createVscodeMock, loadWithVscodeMock } = require('./helpers/mockVscode')

test('shows the translation preview until the key is revealed', () => {
  const vscodeMock = createVscodeMock()
  const { buildDecorations } = loadWithVscodeMock(
    require.resolve('../out/decorator.js'),
    vscodeMock,
  )

  const keys = [
    {
      key: 'common.hello',
      line: 0,
      range: { start: 3, end: 15 },
    },
  ]
  const store = {
    getValue(key) {
      return key === 'common.hello' ? 'Hello there' : undefined
    },
  }

  const hidden = buildDecorations(keys, store, undefined)
  assert.equal(hidden.translated.length, 1)
  assert.equal(hidden.missing.length, 0)
  assert.equal(hidden.translated[0].range.start.character, 3)
  assert.equal(hidden.translated[0].range.end.character, 15)
  assert.equal(
    hidden.translated[0].renderOptions.before.contentText,
    'Hello there',
  )

  const revealed = buildDecorations(keys, store, { line: 0, character: 6 })
  assert.equal(revealed.translated.length, 0)
  assert.equal(revealed.missing.length, 0)
})

test('keeps missing translations visible', () => {
  const vscodeMock = createVscodeMock()
  const { buildDecorations } = loadWithVscodeMock(
    require.resolve('../out/decorator.js'),
    vscodeMock,
  )

  const keys = [
    {
      key: 'common.goodbye',
      line: 1,
      range: { start: 4, end: 17 },
    },
  ]
  const store = {
    getValue() {
      return undefined
    },
  }

  const result = buildDecorations(keys, store, undefined)
  assert.equal(result.translated.length, 0)
  assert.equal(result.missing.length, 1)
  assert.equal(
    result.missing[0].renderOptions.after.contentText,
    '  (missing translation)',
  )
})
