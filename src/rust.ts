import { parser } from '@lezer/rust'
import type { SyntaxNode } from '@lezer/common'
import { Facts, sha, words } from './facts.js'

export function rust(file: string, source: string) {
  const out = new Facts(file, source)
  const tree = parser.parse(source)
  const read = (node: SyntaxNode) => source.slice(node.from, node.to)
  const field = (node: SyntaxNode, type: string) => {
    const child = node.getChild(type)
    return child && read(child)
  }
  const visible = (n: SyntaxNode) => field(n, 'Vis') === 'pub'
  const errorAt: number[] = []
  tree.iterate({
    enter: (n) => {
      if (n.type.isError) errorAt.push(n.from)
    },
  })
  if (errorAt.length)
    out.warnings.push(
      file +
        ' has ' +
        errorAt.length +
        ' parser recovery points. Inspect before relying on its coverage.',
    )
  const clean = (n: SyntaxNode) => !errorAt.some((p) => p >= n.from && p <= n.to)
  function rejection(test: SyntaxNode | null) {
    if (!test) return
    if (test.name === 'BinaryExpression') {
      const op = field(test, 'CompareOp')
      const sign: Record<string, string> = {
        '<': 'is below',
        '<=': 'is at most',
        '>': 'is above',
        '>=': 'is at least',
        '==': 'equals',
        '!=': 'differs from',
      }
      const left = field(test, 'Identifier')
      if (
        left &&
        op &&
        sign[op] &&
        field(test, 'Integer') === '0' &&
        test.firstChild?.name === 'Identifier'
      )
        return words(left) + ' ' + sign[op] + ' zero'
    }
    if (test.name === 'CallExpression') {
      const expr = test.getChild('FieldExpression')
      const name = expr && field(expr, 'Identifier')
      if (name && field(expr, 'FieldIdentifier') === 'is_empty') return words(name) + ' is empty'
      if (name && field(expr, 'FieldIdentifier') === 'is_none') return words(name) + ' is absent'
    }
  }
  function fn(n: SyntaxNode, prefix = '') {
    const name = field(n, 'BoundIdentifier')
    if (!name || !clean(n)) return
    const inputs = n
      .getChild('ParamList')
      ?.getChildren('Parameter')
      .flatMap((p) => field(p, 'BoundIdentifier') ?? [])
    const parent = out.add(n.from, n.to, prefix + name, {
      name,
      type: 'function',
      public: visible(n),
      inputs,
    })
    function visit(node: SyntaxNode) {
      if (['FunctionItem', 'ClosureExpression'].includes(node.name)) return
      if (node.name === 'IfExpression') {
        const block = node.getChild('Block')
        const last = block?.lastChild?.prevSibling
        const ret = last?.getChild('ReturnExpression')
        const call = ret?.getChild('CallExpression')
        if (block && call && field(call, 'Identifier') === 'Err') {
          const name = 'guard-' + sha(source.slice(node.from, block.from).trim()).slice(0, 12)
          out.add(node.from, block.to, parent + '.' + name, {
            name,
            type: 'guard',
            parent,
            public: visible(n),
            reason: rejection(node.firstChild?.nextSibling ?? null),
          })
        }
      }
      for (let c = node.firstChild; c; c = c.nextSibling) visit(c)
    }
    const block = n.getChild('Block')
    if (block) visit(block)
  }
  function item(n: SyntaxNode) {
    if (n.name === 'AttributeItem') {
      for (let c = n.firstChild; c; c = c.nextSibling) if (c.name !== 'Attribute') item(c)
    } else if (n.name === 'StructItem' || n.name === 'EnumItem' || n.name === 'TypeItem') {
      const name = field(n, 'TypeIdentifier')
      if (!name || !clean(n)) return
      const parent = out.add(n.from, n.to, name, { type: 'record', name, public: visible(n) })
      for (const d of n.getChild('FieldDeclarationList')?.getChildren('FieldDeclaration') ?? []) {
        const fieldName = field(d, 'FieldIdentifier')
        if (!fieldName) continue
        const type = d.getChild('GenericType')
        const container = type && field(type, 'TypeIdentifier')
        const optional = container === 'Option'
        const many = container === 'Vec'
        const nested = type?.getChild('TypeArgList')
        const refersTo =
          nested && (optional || many) ? field(nested, 'TypeIdentifier') : field(d, 'TypeIdentifier')
        out.add(d.from, d.to, parent + '.' + fieldName, {
          name: fieldName,
          type: 'field',
          public: visible(n) && visible(d),
          parent,
          optional,
          refersTo: refersTo ?? undefined,
          many,
        })
      }
    } else if (n.name === 'FunctionItem') fn(n)
    else if (n.name === 'ImplItem') {
      if (n.getChild('for')) return
      const generic = n.getChild('GenericType')
      const owner = generic ? field(generic, 'TypeIdentifier') : field(n, 'TypeIdentifier')
      if (!owner) return
      for (const method of n.getChild('DeclarationList')?.getChildren('FunctionItem') ?? [])
        fn(method, owner + '.')
    }
  }
  for (let n = tree.topNode.firstChild; n; n = n.nextSibling) item(n)
  return out
}
