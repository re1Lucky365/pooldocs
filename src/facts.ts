import { createHash } from 'node:crypto'
import type { Term, Evidence } from './model.js'

export function sha(value: string) {
  return createHash('sha256').update(value).digest('hex')
}
export function words(name: string) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
}
export function sentence(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1) + '.'
}
export function list(items: string[]) {
  return new Intl.ListFormat('en', { type: 'conjunction' }).format(items)
}
export function sensitive(name: string) {
  return /(?:^| )(?:password|passphrase|credential|secret|token|private key|api key|access key|signing key)(?:s)?(?:$| )/.test(
    words(name),
  )
}
type Kind = 'record' | 'field' | 'function' | 'guard'
export type Fact = {
  type: Kind
  name: string
  evidence: Evidence
  parent?: string
  optional?: boolean
  public: boolean
  inputs?: string[]
  output?: string
  reason?: string
  refersTo?: string
  many?: boolean
}
export type Parsed = { facts: Fact[]; warnings: string[] }
export class Facts {
  readonly facts: Fact[] = []
  readonly warnings: string[] = []
  private occurrences = new Map<string, number>()
  private starts = [0]
  constructor(
    readonly file: string,
    readonly source: string,
  ) {
    for (let i = 0; i < source.length; i++) if (source[i] === '\n') this.starts.push(i + 1)
  }
  private line(pos: number) {
    let lo = 0,
      hi = this.starts.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.starts[mid] <= pos) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  add(start: number, end: number, symbol: string, data: Omit<Fact, 'evidence'>) {
    const n = (this.occurrences.get(symbol) ?? 0) + 1
    this.occurrences.set(symbol, n)
    if (n > 1) {
      this.warnings.push(this.file + ' has repeated symbol ' + symbol + '. Check the source order.')
      symbol += '~' + n
    }
    const evidence = {
      file: this.file,
      symbol,
      line: this.line(start),
      end: this.line(end - 1),
      digest: sha(this.source.slice(start, end)),
    }
    this.facts.push({ ...data, evidence })
    return symbol
  }
}
export function key(f: Fact) {
  return f.evidence.file + '#' + f.evidence.symbol
}
export function termId(file: string, symbol: string) {
  return 't' + sha(file + '\0' + symbol).slice(0, 24)
}
// Only resolve a name when there is a single visible declaration in this file.
export function observeFile(facts: Fact[]): Term[] {
  const names = new Map<string, string | null>()
  for (const f of facts)
    if (f.type === 'record') {
      names.set(f.name, names.has(f.name) ? null : termId(f.evidence.file, f.evidence.symbol))
    }
  return facts.map((f) => {
    const term = observe(f)
    const target = f.refersTo && names.get(f.refersTo)
    if (term.primitive === 'Adjective' && term.kind !== 'secret' && target && f.refersTo) {
      term.target = target
      term.statement = sentence(
        'The ' +
          (term.optional ? 'optional ' : '') +
          '“' +
          f.name +
          '” field on ' +
          f.parent +
          ' refers to ' +
          (f.many ? 'a list of values of type ' : 'the type ') +
          f.refersTo,
      )
    }
    return term
  })
}
export function observe(f: Fact): Term {
  const { file, symbol } = f.evidence
  const base = {
    id: termId(file, symbol),
    basis: 'observed' as const,
    label: words(f.name) || f.name,
    evidence: [f.evidence],
  }
  const owner = termId(file, f.parent ?? '')
  const parent = words(f.parent?.split('~')[0] ?? '')
  switch (f.type) {
    case 'record':
      return {
        ...base,
        primitive: 'Noun',
        kind: 'common',
        statement: sentence(f.name + ' is a named data type'),
      }
    case 'field': {
      const secret = sensitive(f.name)
      return {
        ...base,
        primitive: 'Adjective',
        owner,
        optional: f.optional,
        ...(secret ? { kind: 'secret' as const } : {}),
        statement: secret
          ? 'Protected value.'
          : sentence(
              f.parent +
                ' has ' +
                (f.optional ? 'an optional' : 'a') +
                ' field called “' +
                f.name +
                '”',
            ),
      }
    }
    case 'function': {
      const inputs = f.inputs?.length
        ? ' accepts ' + list(f.inputs.map((i) => (sensitive(i) ? 'a protected input' : words(i) || i)))
        : ''
      return {
        ...base,
        primitive: 'Verb',
        statement: sentence(
          'The “' +
            f.name +
            '” function' +
            inputs +
            (f.output
              ? (inputs ? ' and returns ' : ' returns ') + words(f.output)
              : inputs
                ? ''
                : ' has an implementation'),
        ),
      }
    }
    case 'guard':
      return {
        ...base,
        label: 'Guard on ' + parent,
        primitive: 'Condition',
        kind: 'must',
        verb: owner,
        statement: sentence(
          'The “' +
            f.parent +
            '” function ' +
            (f.reason ? 'has an error path when ' + f.reason : 'has an error path that needs review'),
        ),
      }
  }
}
