import { z } from 'zod'

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,159}$/)
const text = z.string().trim().min(1)
export const location = z.strictObject({
  file: text.regex(/^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))(?!.*[\\:\u0000-\u001f])[^/]+(?:\/[^/]+)*$/),
  symbol: text,
  line: z.int().positive(),
  end: z.int().positive(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
})
export type Evidence = z.infer<typeof location>
const base = z.strictObject({
  id,
  label: text,
  aliases: z.array(text).optional(),
  basis: z.enum(['declared', 'observed', 'interpreted']),
  statement: text,
  evidence: z.array(location).optional(),
})
export const term = z.discriminatedUnion('primitive', [
  base.extend({
    primitive: z.literal('Noun'),
    kind: z.enum(['common', 'proper']).optional(),
    parent: id.optional(),
  }),
  base.extend({
    primitive: z.literal('Adjective'),
    kind: z.enum(['manual', 'automatic', 'secret']).optional(),
    owner: id,
    target: id.optional(),
    optional: z.boolean().optional(),
  }),
  base.extend({
    primitive: z.literal('Verb'),
    kind: z.enum(['do', 'done']).optional(),
    actor: id.optional(),
    object: id.optional(),
  }),
  base.extend({
    primitive: z.literal('Condition'),
    kind: z.enum(['must', 'then']).optional(),
    verb: id,
  }),
])
export const document = z.strictObject({
  format: z.literal('pooldocs/1'),
  title: text,
  intro: text.optional(),
  sections: z
    .array(
      z.strictObject({
        id,
        title: text,
        summary: text.optional(),
        terms: z.array(term).min(1),
        checks: z.array(z.strictObject({ id, name: text, steps: z.array(text).min(1) })).optional(),
      }),
    )
    .min(1),
})
export type PoolDoc = z.infer<typeof document>
export type Term = z.infer<typeof term>
export type Section = PoolDoc['sections'][number]
export const schema = () => z.toJSONSchema(document, { target: 'draft-2020-12', reused: 'ref' })

/** The wire schema covers shape. These checks also need the whole document. */
export function validate(input: unknown): PoolDoc {
  const doc = document.parse(input)
  const index = new Map<string, Term>()
  const sections = new Set<string>()
  for (const section of doc.sections) {
    if (sections.has(section.id)) throw Error('Duplicate section ' + section.id)
    sections.add(section.id)
    if (new Set(section.checks?.map((c) => c.id)).size !== (section.checks?.length ?? 0))
      throw Error('Duplicate check in ' + section.id)
    for (const t of section.terms) {
      if (index.has(t.id)) throw Error('Duplicate term ' + t.id)
      index.set(t.id, t)
      if (t.basis !== 'observed' && !t.kind) throw Error('Missing kind for ' + t.id)
      if (t.basis !== 'declared' && !t.evidence?.length) throw Error('Missing evidence for ' + t.id)
      if (t.evidence?.some((e) => e.end < e.line)) throw Error('Reversed source range for ' + t.id)
      if (t.primitive === 'Adjective' && t.kind === 'secret' && t.statement !== 'Protected value.')
        throw Error('Secret statements must use the protected placeholder for ' + t.id)
    }
  }
  const requireRef = (from: Term, ref: string | undefined, type: Term['primitive']) => {
    if (ref !== undefined && index.get(ref)?.primitive !== type)
      throw Error(from.id + ' needs a ' + type + ' reference to ' + ref)
  }
  for (const t of index.values()) {
    switch (t.primitive) {
      case 'Noun':
        requireRef(t, t.parent, 'Noun')
        if (t.parent && (t.kind !== 'proper' || index.get(t.parent)?.kind !== 'common'))
          throw Error('Invalid noun parent for ' + t.id)
        break
      case 'Adjective':
        requireRef(t, t.owner, 'Noun')
        requireRef(t, t.target, 'Noun')
        break
      case 'Verb':
        requireRef(t, t.actor, 'Noun')
        requireRef(t, t.object, 'Noun')
        break
      case 'Condition':
        requireRef(t, t.verb, 'Verb')
        break
    }
  }
  return doc
}

export function diff(before: PoolDoc, after: PoolDoc) {
  const project = (doc: PoolDoc) =>
    new Map(
      validate(doc).sections.flatMap((s) =>
        s.terms.map((t) => {
          const { evidence, ...meaning } = t
          return [
            t.id,
            {
              meaning: JSON.stringify([s.id, meaning]),
              source: JSON.stringify(
                evidence?.map(({ file, symbol, digest }) => [file, symbol, digest]),
              ),
            },
          ] as const
        }),
      ),
    )
  const a = project(before),
    b = project(after)
  const keys = [...new Set([...a.keys(), ...b.keys()])].sort()
  return keys.flatMap((id) => {
    const old = a.get(id),
      next = b.get(id)
    const change = !old
      ? 'added'
      : !next
        ? 'removed'
        : old.meaning !== next.meaning
          ? 'changed'
          : old.source !== next.source
            ? 'source changed'
            : null
    return change ? [{ id, change }] : []
  })
}
