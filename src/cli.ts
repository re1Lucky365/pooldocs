#!/usr/bin/env node
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { bind, pin, scan, verify } from './import.js'
import { diff, schema, validate, type PoolDoc } from './model.js'
import { html, markdown } from './render.js'
import { ZodError } from 'zod'

const help = [
  'pooldocs scan ROOT --out DIR [--internal] [--title TITLE]',
  'pooldocs build MODEL.json --out DIR',
  'pooldocs pin GUIDE.json --root ROOT',
  'pooldocs bind GUIDE.json --root ROOT --out DIR',
  'pooldocs check MODEL.json [--root ROOT]',
  'pooldocs diff BEFORE.json AFTER.json',
  'pooldocs schema',
].join('\n')

const json = (data: unknown) => JSON.stringify(data, null, 2) + '\n'
const load = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))
function emit(out: string, doc: PoolDoc, files?: number, warnings: string[] = []) {
  const summary = {
    generator: 'pooldocs/1',
    files,
    sections: doc.sections.length,
    terms: doc.sections.reduce((n, s) => n + s.terms.length, 0),
    warnings,
  }
  const entries: Record<string, string> = {
    'model.json': json(doc),
    'index.html': html(doc),
    'document.md': markdown(doc),
    'report.json': json(summary),
  }
  mkdirSync(out, { recursive: true })
  const report = join(out, 'report.json')
  const outputs = Object.keys(entries).map((name) => join(out, name))
  for (const file of outputs) {
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (stat && !stat.isFile()) throw Error('Expected a regular output file at ' + file)
  }
  if (
    outputs.some((file) => existsSync(file)) &&
    (!existsSync(report) || (load(report) as { generator?: string })?.generator !== 'pooldocs/1')
  )
    throw Error('Choose an empty output directory. Existing files would be overwritten.')
  for (const [name, content] of Object.entries(entries)) {
    const dest = join(out, name),
      tmp = dest + '.' + process.pid + '.tmp'
    writeFileSync(tmp, content, { flag: 'wx' })
    renameSync(tmp, dest)
  }
  console.log(
    summary.sections +
      ' sections, ' +
      summary.terms +
      ' statements, ' +
      warnings.length +
      ' warnings. See ' +
      join(out, 'index.html') +
      ' and ' +
      report,
  )
}
function main() {
  const {
    positionals: [command, ...args],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      root: { type: 'string' },
      title: { type: 'string' },
      internal: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help || !command) return console.log(help)
  const allowed: Record<string, string[]> = {
    scan: ['out', 'title', 'internal'],
    build: ['out'],
    pin: ['root'],
    bind: ['out', 'root'],
    check: ['root'],
    diff: [],
    schema: [],
  }
  if (
    !Object.hasOwn(allowed, command) ||
    Object.keys(values).some((o) => !allowed[command].includes(o)) ||
    args.length !== (command === 'schema' ? 0 : command === 'diff' ? 2 : 1)
  )
    throw Error(help)
  if (command === 'schema') return process.stdout.write(json(schema()))
  if (command === 'diff')
    return process.stdout.write(json(diff(validate(load(args[0])), validate(load(args[1])))))
  if (command === 'check') {
    const doc = validate(load(args[0]))
    return console.log(
      values.root ? 'Verified ' + verify(doc, values.root) + ' source definitions.' : 'Valid Pool Doc.',
    )
  }
  if (command === 'pin') {
    if (!values.root) throw Error('Choose the source tree with --root ROOT')
    return process.stdout.write(json(pin(load(args[0]), values.root)))
  }
  if (!values.out) throw Error('Choose an output directory with --out DIR')
  if (command === 'scan') {
    const result = scan(args[0], { title: values.title, internal: values.internal })
    return emit(values.out, result.doc, result.files, result.warnings)
  }
  if (command === 'bind') {
    if (!values.root) throw Error('Choose the source tree with --root ROOT')
    return emit(values.out, bind(load(args[0]), values.root))
  }
  emit(values.out, validate(load(args[0])))
}
try {
  main()
} catch (error) {
  console.error(
    error instanceof ZodError
      ? error.issues.map((i) => 'Invalid ' + i.path.join('.') + ' (' + i.code + ')').join('\n')
      : error instanceof SyntaxError
        ? 'Invalid JSON'
        : error instanceof Error
          ? error.message
          : 'Could not generate document.',
  )
  process.exitCode = 1
}
