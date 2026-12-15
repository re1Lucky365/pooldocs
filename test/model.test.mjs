import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { validate, schema, diff, html, markdown, bind, verify, pin } from '../dist/index.js'

const load = (file) => JSON.parse(readFileSync(file, 'utf8'))
const library = () => load('examples/library.json')
const guide = () => load('examples/guide.json')
const nouns = (doc) => doc.sections[0].terms

test('the checked-in JSON Schema comes from the running validator', () => {
  assert.deepEqual(load('pooldocs.schema.json'), schema())
})
test('the declared document and source-backed example both render', () => {
  const doc = validate(library())
  assert.equal(verify(doc, 'examples'), 0)
  assert.match(markdown(doc), /Renewal window/)
  const pinned = pin(guide(), 'examples')
  const mapped = bind(pinned, 'examples')
  assert.equal(verify(mapped, 'examples'), 4)
  assert.match(html(mapped), /loans\.ts#L7/)
  assert.deepEqual(mapped, bind(guide(), 'examples'))
})
test('IDs are unique and references must have the right primitive', () => {
  const doc = library()
  const [reader, card, renew, limit] = nouns(doc)
  card.owner = renew.id
  assert.throws(() => validate(doc), /needs a Noun/)
  card.owner = reader.id
  limit.verb = 'Deleted'
  assert.throws(() => validate(doc), /needs a Verb/)
  limit.verb = renew.id
  nouns(doc).push({ ...reader })
  assert.throws(() => validate(doc), /Duplicate term/)
  nouns(doc).pop()
  doc.sections.push(structuredClone(doc.sections[0]))
  assert.throws(() => validate(doc), /Duplicate section/)
})
test('secret fields require a placeholder and reject value properties', () => {
  const doc = library()
  const card = nouns(doc)[1]
  card.statement = 'A secret'
  assert.throws(() => validate(doc), /placeholder/)
  card.statement = 'Protected value.'
  card.value = 'value'
  assert.throws(() => validate(doc))
})
test('unsupported guesses cannot pass as sourced claims', () => {
  const doc = library()
  const reader = nouns(doc)[0]
  reader.basis = 'interpreted'
  assert.throws(() => validate(doc), /Missing evidence/)
  delete reader.kind
  assert.throws(() => validate(doc), /Missing kind/)
  reader.basis = 'observed'
  assert.throws(() => validate(doc), /Missing evidence/)
})
test('HTML and Markdown escape user text and link within the document', () => {
  const doc = library()
  doc.title = '<img src=x onerror="alert(1)">'
  nouns(doc)[0].statement = '[click](bad) </summary><script>bad()</script>'
  for (const render of [html, markdown]) {
    const output = render(doc)
    assert.doesNotMatch(output, /<img|<script>bad/)
    assert.match(output, /&lt;img/)
  }
  assert.match(html(doc), /href="#term-Reader"/)
  assert.doesNotMatch(markdown(doc), /\[click\]\(bad\)/)
})
test('diff compares term meaning and source fingerprints separately', () => {
  const before = bind(guide(), 'examples')
  const after = structuredClone(before)
  nouns(after)[0].label = 'Publication'
  nouns(after)[2].evidence[0].digest = '0'.repeat(64)
  nouns(after).pop()
  nouns(after).push({ ...nouns(after)[0], id: 'Second' })
  assert.deepEqual(diff(before, after), [
    { id: 'Book', change: 'changed' },
    { id: 'Copies', change: 'source changed' },
    { id: 'InStock', change: 'removed' },
    { id: 'Second', change: 'added' },
  ])
})
