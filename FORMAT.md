# Pool Docs format, version 1

A document is a JSON object. UTF-8 is used for text and for the source bytes hashed by the reference readers. The [schema](pooldocs.schema.json) specifies the wire shape. Use `validate(input)` for the additional reference and evidence rules. Unknown object fields are rejected.

```json
{
  "format": "pooldocs/1",
  "title": "Library",
  "sections": [
    {
      "id": "catalog",
      "title": "Books",
      "terms": [
        {
          "id": "Book",
          "primitive": "Noun",
          "kind": "common",
          "label": "Book",
          "basis": "declared",
          "statement": "A book is a title in the collection."
        }
      ]
    }
  ]
}
```

## Reading order and identity

A document has a title, an optional intro and an ordered array of sections. Each section has a unique ID, a title, an optional summary, one or more terms and optionally an ordered list of checks. Summaries provide context. Keep specific claims in terms where a reader can inspect their origins.

A term has a globally unique ID within this document, a label, an optional list of aliases, one statement, a primitive, a basis and usually a kind. Statements are plain text. IDs start with an ASCII letter and contain up to 160 letters, digits, underscores, dots or hyphens. Keep the ID when a name changes and preserve the previous label as an alias.

| Primitive | Kinds                           | Links and constraints                                                                                                                                        |
| --------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Noun      | `common`, `proper`              | A proper noun can name a common noun as its `parent`.                                                                                                        |
| Adjective | `manual`, `automatic`, `secret` | `owner` names a noun. An optional `target` names a related noun. `optional` is a Boolean when known. A secret's statement must be exactly `Protected value.` |
| Verb      | `do`, `done`                    | Optional `actor` and `object` name nouns. Use `do` for an action and `done` for a recorded occurrence.                                                       |
| Condition | `must`, `then`                  | `verb` names the action restricted or triggered by the condition.                                                                                            |

Links can cross section boundaries. A section can contain multiple concepts with the same label. References always use IDs. A check has an `id` unique within its section, a `name` and one or more plain-text `steps` in order. Use Given, When and Then to describe expected behavior. Execution belongs to the host test suite. A check carries no implicit result.

## What supports a statement?

| Basis         | Meaning                                           | Evidence | Kind                  |
| ------------- | ------------------------------------------------- | -------- | --------------------- |
| `declared`    | Supplied by a domain definition or an author      | Optional | Required              |
| `observed`    | A reader found a declaration or guard             | Required | Optional when unknown |
| `interpreted` | An author explained selected code in domain terms | Required | Required              |

Every evidence entry names a relative `file` with forward slashes, a `symbol` within that file, the one-based inclusive `line` and `end` lines, and a lowercase hexadecimal SHA-256 `digest`. The digest covers the exact selected source text, including internal whitespace. Moving a declaration to a different line leaves its digest intact. Changes to other code, external configuration or dependencies can change behavior without changing that digest.

A **guide** is input to `bind`. It accepts declared and interpreted terms. Replace each evidence entry with `file`, `symbol` and an optional `digest`. A guide can connect one sentence to several definitions. `pin` returns a guide with digests populated. `bind` returns a complete document with current source locations. Neither operation silently updates a mismatched digest. `verify` checks the locations and digests in a complete document and returns the number of distinct source definitions matched. A declared document can have zero source definitions.

## Importing other languages

The reference readers treat types as candidate nouns and identifier fields as candidate adjectives. A bare field type pointing at a unique local type can produce a relationship. TypeScript arrays, Rust `Vec` and Rust `Option` support simple cases. A function yields a candidate verb. An `if` ending in an explicit TypeScript throw or a Rust `return Err(...)` can produce a candidate must condition. These are local observations with incomplete control flow and type information.

Automatic term IDs are derived from the relative file path and symbol. Renaming either changes the observed ID. A guard symbol includes a hash of its test. Repeated symbols get a numeric suffix and a warning because source order can change. Assign long-lived IDs in the guide to survive those changes.

An adapter maps `(file, source)` to `{ facts, warnings }`. The helper `Facts.add(start, end, symbol, fact)` takes zero-based UTF-16 string offsets with an exclusive end. It computes the evidence and returns the actual symbol, which child facts should use as their `parent`. Supply the same adapter to `scan`, `pin`, `bind` and `verify`.

```js
import { Facts, readers, scan, verify } from './dist/index.js'

// Each .entity file contains one public type name.
const adapters = {
  ...readers,
  '.entity'(file, source) {
    const result = new Facts(file, source)
    const name = source.trim()
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name)) throw Error('Invalid entity name')
    result.add(0, source.length, name, { type: 'record', name, public: true })
    return result
  },
}
const { doc } = scan('definitions', { adapters })
verify(doc, 'definitions', adapters)
```

Other fact types are `field`, `function` and `guard`. Fields require a record parent, guards require a function parent. For a direct integration with an existing model, emit the four primitives yourself with `basis` set to `declared`. Leave handler bodies, runtime data, authorization enforcement, credentials and database migrations in the host application.

## Comparing revisions

`diff(before, after)` reports term IDs added, removed, changed in meaning or section, or changed only in source identity. It ignores shifts in line numbers, document titles, summaries, checks and display order. A changed term takes priority over a source-only change. Use a normal JSON diff when you need every editorial change.
