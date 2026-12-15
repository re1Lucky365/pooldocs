# Pool Docs

Describe how a system works in sentences that link back to the code.

> Borrowing a book reduces the available count by one.
>
> A book with zero or fewer available copies cannot be borrowed.

The first sentence describes an action. The second describes a rule. Open either line in the HTML reader to see its source, the concepts it connects to and how the statement was derived.

Pool Docs is an open JSON format with a TypeScript library, command-line tools and an offline reader. Use it to document an existing project or publish definitions from your own schema. It runs locally without an account, a database or a model provider.

## Read an example

Use Node.js 22.14 or newer and npm.

```sh
git clone https://github.com/shinyobjectz/pooldocs.git
cd pooldocs
npm ci --ignore-scripts
npm run build
node dist/cli.js bind examples/guide.json --root examples --out build/loans
```

Open `build/loans/index.html`. Search for “borrow”, filter by **Condition**, then open the sentence and follow its link to the verb. The output directory also contains `model.json`, `document.md` and `report.json`.

The [fictional library](examples/loans.ts) has no dependency on Pool Docs. Its [guide](examples/guide.json) supplies the words a reader will see. One statement about who sets the title is explicitly declared by the author. The rest have pointers to code.

## Start with existing code

```sh
node dist/cli.js scan examples --out build/inventory
node dist/cli.js scan ../your-project/src --out build/your-project
```

The scanner reads TypeScript, TSX and Rust syntax without running the project. It lists candidate concepts by file. Compare the inventory with the library guide to see how a technical observation becomes a readable explanation.

| Primitive | Question                                | What a scan can find                             |
| --------- | --------------------------------------- | ------------------------------------------------ |
| Noun      | What exists?                            | Named types such as Book                         |
| Adjective | What do we know about it?               | Fields, optionality and some local relationships |
| Verb      | What can happen?                        | Named functions and methods                      |
| Condition | What must be true or what happens next? | Some explicit error paths                        |

A function might only calculate a number. A guard might be caught locally. A field rarely says who sets it. Someone who understands the project should decide which candidates describe behavior, assign durable IDs and write the explanations. Preserve uncertain facts as observations until you can resolve them.

1. Choose a small workflow. Check `report.json` for parser warnings. Use `--internal` to include private declarations.
2. Copy the shape of [the guide](examples/guide.json). Give each interpretation one or more evidence entries using the inventory's relative `file` and `symbol`. Omit `line`, `end` and the initial `digest`. Mark assumptions without code as `declared`.
3. Review the selected definitions, pin them and generate the document. Keep the pinned guide with your sources.

```sh
node dist/cli.js pin guide.json --root ../your-project/src > guide.pinned.json
node dist/cli.js bind guide.pinned.json --root ../your-project/src --out build/docs
node dist/cli.js check build/docs/model.json --root ../your-project/src
```

Use different paths for the input and output of `pin`. If lines move, bind again to refresh locations. If a selected definition changes, inspect the change, update the prose and remove the affected digest from a working copy before pinning it again. Pinning preserves existing digests and refuses mismatches. The check tests source identity. It cannot establish that an explanation is correct or that a test passed.

## Start from your own schema

Emit a [Pool Doc](FORMAT.md) directly from definitions you already control. See the [declared example](examples/library.json) and [JSON Schema](pooldocs.schema.json).

```sh
npm run example
node dist/cli.js check examples/library.json
node dist/cli.js diff build/library/model.json build/loans/model.json
```

The library exposes the same operations. For a new language, supply an adapter that returns facts with source ranges. For an existing database or domain model, map straight to `validate` and skip source scanning.

```js
import { scan, validate, html, markdown, verify } from './dist/index.js'

const { doc, warnings } = scan('examples', { files: ['loans.ts'] })
const model = validate(doc)
console.log(warnings, verify(model, 'examples'))
const page = html(model)
const text = markdown(model)
```

See [the format and adapter contract](FORMAT.md) for field definitions, evidence and extension points.

## Scope and privacy

- The built-in scan walks local directories. It skips symlinks, dotfiles, declarations ending in `.d.ts` and common build and dependency directories. It does not consult Git ignore rules. Point it at a source directory you intend to examine.
- Exported or `pub` declarations are a syntax filter. The scanner does not resolve whole-program visibility, macros, inherited behavior, dynamic imports, authorization or runtime effects. Check warnings for unsupported syntax and ambiguous symbols.
- The built-in readers omit source bodies, literal values and exception text from generated prose. Secret-like field names get a placeholder. Identifiers, paths, fingerprints, user-written text and domain rules can still be sensitive. Review every file before sharing. Keep outputs outside public folders by default.
- The HTML page is self-contained. Search and filters use a small inline script. Sentences and their details remain readable with scripting off.

## Development

Run `npm test` to build and run the tests. Use `npm run schema` after changing the wire format, then review the generated schema diff. The CLI ships from source in this repository.

Licensed under [Apache-2.0](LICENSE).
