import test from 'node:test'
import assert from 'node:assert/strict'
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  existsSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { scan, filesIn, bind, verify, readFile, diff, html, Facts, pin } from '../dist/index.js'

function fixture(t, sources = {}) {
  const root = mkdtempSync(join(tmpdir(), 'pooldocs-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [name, text] of Object.entries(sources)) writeFileSync(join(root, name), text)
  return root
}
const bySymbol = (doc, symbol) =>
  doc.sections.flatMap((s) => s.terms).find((t) => t.evidence[0].symbol === symbol)
test('TypeScript is parsed without importing, evaluating or copying literal values', (t) => {
  const root = fixture(t, {
    'a.tsx': [
      'throw new Error("unexpected execution")',
      'export class Shelf { apiKey="private fixture"; private count=2; }',
      'export interface Store { shelves: Shelf[]; title?:string }',
      'export function checkout(count:number){ if(count<=0)throw Error("exception text"); return <span/> }',
      'function local() { return 1 }',
    ].join('\n'),
  })
  const { doc } = scan(root)
  const ref = bySymbol(doc, 'Shelf.apiKey')
  assert.equal(ref.kind, 'secret')
  assert.equal(ref.owner, bySymbol(doc, 'Shelf').id)
  assert.equal(bySymbol(doc, 'Store.shelves').target, ref.owner)
  assert.equal(bySymbol(doc, 'Store.title').optional, true)
  assert.equal(bySymbol(doc, 'Store.title').kind, undefined)
  const guard = doc.sections[0].terms.find((t) => t.primitive === 'Condition')
  assert.equal(guard.verb, bySymbol(doc, 'checkout').id)
  assert.match(guard.statement, /count is at most zero/)
  assert.doesNotMatch(
    JSON.stringify(doc) + html(doc),
    /private fixture|unexpected execution|exception text/,
  )
  assert.equal(bySymbol(doc, 'Shelf.count'), undefined)
  assert.equal(bySymbol(doc, 'local'), undefined)
  assert.ok(bySymbol(scan(root, { internal: true }).doc, 'local'))
})
test('Rust follows named fields, Option, inherent methods and explicit errors', (t) => {
  const root = fixture(t, {
    's.rs': [
      '#[derive(Clone)] pub struct Book { pub author: Option<Author>, price: u32 }',
      'pub struct Author { pub name: String }',
      'impl Book { pub fn borrow(&self, n:i32) -> Result<(),String> { if n <= 0 {return Err("example".into());} Ok(()) } }',
    ].join('\n'),
  })
  const { doc, warnings } = scan(root)
  assert.deepEqual(warnings, [])
  assert.ok(bySymbol(doc, 'Book.author').optional)
  assert.equal(bySymbol(doc, 'Book.author').target, bySymbol(doc, 'Author').id)
  assert.equal(bySymbol(doc, 'Book.price'), undefined)
  const guard = doc.sections[0].terms.find((t) => t.primitive === 'Condition')
  assert.equal(guard.verb, bySymbol(doc, 'Book.borrow').id)
  assert.match(guard.statement, /n is at most zero/)
  assert.doesNotMatch(JSON.stringify(doc), /example/)
})
test('same names in different modules get independent IDs', (t) => {
  const root = fixture(t, { 'x.ts': 'export interface Item {}', 'y.ts': 'export function Item(){}' })
  const { doc } = scan(root)
  assert.notEqual(doc.sections[0].terms[0].id, doc.sections[1].terms[0].id)
  assert.equal(verify(doc, root), 2)
})
test('a nested function owns its own guard', (t) => {
  const root = fixture(t, {
    'x.ts': 'export function factory(){ return function get(x:number){ if (!x) throw Error() } }',
  })
  const { doc } = scan(root)
  const guard = doc.sections[0].terms.find((t) => t.primitive === 'Condition')
  assert.equal(guard.verb, bySymbol(doc, 'factory.get').id)
})
test('moving lines keeps IDs stable, changing a function invalidates pinned interpretations', (t) => {
  const body = readFileSync('examples/loans.ts', 'utf8')
  const root = fixture(t, { 'loans.ts': body })
  const guide = JSON.parse(readFileSync('examples/guide.json', 'utf8'))
  const pinned = pin(guide, root)
  const doc = bind(pinned, root)
  const first = scan(root).doc
  writeFileSync(join(root, 'loans.ts'), '\n' + body)
  assert.deepEqual(diff(first, scan(root).doc), [])
  assert.throws(() => verify(doc, root), /Moved definition/)
  assert.equal(verify(bind(pinned, root), root), 4)
  writeFileSync(join(root, 'loans.ts'), body.replace(' - 1', ' - 2'))
  assert.throws(() => bind(pinned, root), /Changed definition/)
  assert.throws(() => verify(doc, root), /Changed definition/)
  writeFileSync(join(root, 'loans.ts'), body.replace('borrow', 'loan'))
  assert.throws(() => bind(pinned, root), /Missing definition/)
})
test('discovery skips hidden files, dependencies and links, explicit paths must stay inside the root', (t) => {
  const root = fixture(t, {
    'safe.ts': 'export type A = number',
    '.hidden.ts': '',
    'declaration.d.ts': '',
  })
  mkdirSync(join(root, 'node_modules'))
  writeFileSync(join(root, 'node_modules', 'ignored.ts'), '')
  symlinkSync(join(root, 'safe.ts'), join(root, 'link.ts'))
  symlinkSync(root, join(root, 'loop'))
  assert.deepEqual(filesIn(root), ['safe.ts'])
  for (const path of [
    '../safe.ts',
    '/safe.ts',
    'x/../safe.ts',
    'x\\safe.ts',
    'link.ts',
    'loop/safe.ts',
    'C:/safe.ts',
  ]) {
    assert.throws(() => readFile(root, path))
  }
})
test('a custom reader can supply declarations for another architecture', (t) => {
  const root = fixture(t, { 'entity.txt': 'Book' })
  const adapters = {
    '.txt': (file, source) => {
      const out = new Facts(file, source)
      out.add(0, source.length, source, { name: source, type: 'record', public: true })
      return out
    },
  }
  const { doc } = scan(root, { adapters })
  assert.equal(bySymbol(doc, 'Book').primitive, 'Noun')
  assert.equal(verify(doc, root, adapters), 1)
})
test('malformed input and empty scans fail clearly', (t) => {
  const root = fixture(t)
  assert.throws(() => scan(root), /No supported declarations/)
  writeFileSync(join(root, 'bad.ts'), 'export interface {')
  assert.throws(() => scan(root), /syntax errors/)
})
test('CLI generates a bundle and refuses unrelated files and symlinks', (t) => {
  const root = fixture(t, { 'index.html': 'keep me' })
  const run = (...args) => spawnSync(process.execPath, ['dist/cli.js', ...args], { encoding: 'utf8' })
  assert.notEqual(run('scan', 'examples', '--out', root).status, 0)
  assert.equal(readFileSync(join(root, 'index.html'), 'utf8'), 'keep me')
  const out = join(root, 'books')
  const result = run('bind', 'examples/guide.json', '--root', 'examples', '--out', out)
  assert.equal(result.status, 0, result.stderr)
  for (const name of ['model.json', 'index.html', 'document.md', 'report.json'])
    assert.ok(existsSync(join(out, name)))
  assert.equal(run('check', join(out, 'model.json'), '--root', 'examples').status, 0)
  rmSync(join(out, 'model.json'))
  symlinkSync(join(root, 'index.html'), join(out, 'model.json'))
  assert.notEqual(run('build', 'examples/library.json', '--out', out).status, 0)
  assert.equal(readFileSync(join(root, 'index.html'), 'utf8'), 'keep me')
})
