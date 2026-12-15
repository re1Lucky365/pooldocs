import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { extname, join } from 'node:path'
import { z } from 'zod'
import { location, validate, type Evidence, type PoolDoc, type Section } from './model.js'
import { key, observeFile, sha, type Parsed, type Fact } from './facts.js'
import { typescript } from './typescript.js'
import { rust } from './rust.js'

export type Adapter = (file: string, source: string) => Parsed
export const readers: Record<string, Adapter> = { '.ts': typescript, '.tsx': typescript, '.rs': rust }
const skip = new Set(['node_modules', 'dist', 'target', 'build', 'coverage', 'vendor', 'out'])
function pathAt(root: string, file: string) {
  location.shape.file.parse(file)
  let absolute = root
  for (const part of file.split('/')) {
    absolute = join(absolute, part)
    if (lstatSync(absolute).isSymbolicLink())
      throw Error('Symbolic links are outside the scan: ' + file)
  }
  return absolute
}

export function readFile(root: string, file: string, adapters = readers): Parsed {
  const path = pathAt(realpathSync(root), file)
  const reader = Object.hasOwn(adapters, extname(file)) ? adapters[extname(file)] : undefined
  if (!reader || !lstatSync(path).isFile()) throw Error('Unsupported input ' + file)
  const { facts, warnings } = reader(file, readFileSync(path, 'utf8'))
  return { facts, warnings }
}

export function filesIn(root: string, adapters = readers): string[] {
  const files: string[] = []
  function walk(dir: string) {
    for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.isSymbolicLink()) continue
      const file = dir + e.name
      if (e.isDirectory() && !skip.has(e.name)) walk(file + '/')
      if (e.isFile() && Object.hasOwn(adapters, extname(file)) && !e.name.endsWith('.d.ts'))
        files.push(file)
    }
  }
  walk('')
  return files.sort()
}
export type ScanOptions = {
  files?: string[]
  internal?: boolean
  title?: string
  adapters?: Record<string, Adapter>
}
export function scan(root: string, options: ScanOptions = {}) {
  const files = [...new Set(options.files ?? filesIn(root, options.adapters))].sort()
  const sections: Section[] = []
  const warnings: string[] = []
  let count = 0
  for (const file of files) {
    const parsed = readFile(root, file, options.adapters)
    warnings.push(...parsed.warnings)
    const facts = parsed.facts.filter((f) => options.internal || f.public)
    if (!facts.length) continue
    count += facts.length
    sections.push({ id: 's' + sha(file).slice(0, 16), title: file, terms: observeFile(facts) })
  }
  if (!count) throw Error('No supported declarations found. Check the selected files and visibility.')
  const doc = validate({
    format: 'pooldocs/1',
    title: options.title ?? 'Source inventory',
    intro:
      'These are candidate concepts from declarations and explicit guards. A function may be a calculation. Confirm meaning and permissions with the owning team.',
    sections,
  })
  return { doc, warnings, files: files.length, count }
}

// A mapping supplies human language, even when the source predates the format.
// Pin every selected definition so a later rebuild cannot silently renew evidence.
const ref = z.strictObject({
  file: location.shape.file,
  symbol: location.shape.symbol,
  digest: location.shape.digest.optional(),
})
const mapping = z.looseObject({
  sections: z.array(
    z.looseObject({
      terms: z.array(
        z.looseObject({
          basis: z.enum(['declared', 'interpreted']),
          evidence: z.array(ref).optional(),
        }),
      ),
    }),
  ),
})
function lookup(root: string, adapters = readers) {
  const cache = new Map<string, Map<string, Fact>>()
  return (entry: z.infer<typeof ref>) => {
    if (!cache.has(entry.file)) {
      const { facts } = readFile(root, entry.file, adapters)
      cache.set(entry.file, new Map(facts.map((f) => [f.evidence.symbol, f])))
    }
    const result = cache.get(entry.file)!.get(entry.symbol)
    if (!result) throw Error('Missing definition ' + entry.file + '#' + entry.symbol)
    if (entry.digest && result.evidence.digest !== entry.digest)
      throw Error('Changed definition ' + key(result))
    return result.evidence
  }
}

export function bind(input: unknown, root: string, adapters = readers): PoolDoc {
  const guide = mapping.parse(input)
  const find = lookup(root, adapters)
  return validate({
    ...guide,
    sections: guide.sections.map((s) => ({
      ...s,
      terms: s.terms.map((t) => ({
        ...t,
        ...(t.evidence ? { evidence: t.evidence.map(find) } : {}),
      })),
    })),
  })
}
export function pin(input: unknown, root: string, adapters = readers) {
  const doc = bind(input, root, adapters)
  return {
    ...doc,
    sections: doc.sections.map((section) => ({
      ...section,
      terms: section.terms.map((term) => {
        if (!term.evidence) return term
        return {
          ...term,
          evidence: term.evidence.map(({ file, symbol, digest }) => ({ file, symbol, digest })),
        }
      }),
    })),
  }
}
export function verify(input: unknown, root: string, adapters = readers) {
  const doc = validate(input)
  const find = lookup(root, adapters)
  const seen = new Map<string, Evidence>()
  for (const t of doc.sections.flatMap((s) => s.terms)) {
    for (const ref of t.evidence ?? []) {
      const current = find(ref)
      if (current.line !== ref.line || current.end !== ref.end)
        throw Error(
          'Moved definition ' + ref.file + '#' + ref.symbol + '. Refresh the line references.',
        )
      seen.set(ref.file + '#' + ref.symbol, current)
    }
  }
  return seen.size
}
