import ts from 'typescript'
import { Facts, sha, words } from './facts.js'

function identifier(n: ts.Node | undefined) {
  if (n && ts.isIdentifier(n)) return n.text
}
function relatedType(n: ts.TypeNode | undefined) {
  if (!n) return {}
  const many = ts.isArrayTypeNode(n)
  const type = many ? n.elementType : n
  return ts.isTypeReferenceNode(type) && !type.typeArguments
    ? { refersTo: identifier(type.typeName), many }
    : {}
}
function namedType(n: ts.TypeNode | undefined): string | undefined {
  if (!n) return
  if (ts.isTypeReferenceNode(n)) return identifier(n.typeName)
  if (ts.isArrayTypeNode(n)) return 'an array'
  return [
    ts.SyntaxKind.BooleanKeyword,
    ts.SyntaxKind.StringKeyword,
    ts.SyntaxKind.NumberKeyword,
  ].includes(n.kind)
    ? n.getText()
    : undefined
}
// Restrict automatic explanations to expressions with unambiguous operands.
// Never copy exception strings, initializers or source comments.
function operand(n: ts.Expression): string | undefined {
  if (ts.isIdentifier(n)) return words(n.text) || undefined
  if (ts.isPropertyAccessExpression(n)) {
    const left = operand(n.expression)
    if (left) return left + ' ' + words(n.name.text)
  }
  if (ts.isNumericLiteral(n) && n.text === '0') return 'zero'
  if (n.kind === ts.SyntaxKind.NullKeyword) return 'null'
}
function rejection(e: ts.Expression): string | undefined {
  if (ts.isParenthesizedExpression(e)) return rejection(e.expression)
  if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.ExclamationToken) {
    const field = operand(e.operand)
    if (field) return field + ' is falsy'
    const inner = rejection(e.operand)
    if (inner) return 'the test “' + inner + '” fails'
  }
  if (ts.isBinaryExpression(e)) {
    if (
      e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      e.operatorToken.kind === ts.SyntaxKind.BarBarToken
    ) {
      const a = rejection(e.left),
        b = rejection(e.right)
      if (a && b)
        return (
          '(' +
          a +
          (e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? ' and ' : ' or ') +
          b +
          ')'
        )
      return
    }
    const op: Record<string, string> = {
      '<': 'is below',
      '<=': 'is at most',
      '>': 'is above',
      '>=': 'is at least',
      '===': 'equals',
      '!==': 'differs from',
    }
    const a = operand(e.left),
      b = operand(e.right),
      sign = op[e.operatorToken.getText()]
    if (a && b && sign) return a + ' ' + sign + ' ' + b
  }
}

export function typescript(file: string, source: string) {
  const out = new Facts(file, source)
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const errors = (ast as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] })
    .parseDiagnostics
  if (errors?.length)
    throw Error(
      file +
        ' has syntax errors near line ' +
        (ast.getLineAndCharacterOfPosition(errors[0].start ?? 0).line + 1),
    )
  function fn(n: ts.FunctionLikeDeclaration, name: string, visible: boolean, prefix = '') {
    if (!n.body) return
    const parent = out.add(n.getStart(), n.end, prefix + name, {
      name,
      type: 'function',
      public: visible,
      inputs: n.parameters.flatMap((p) => identifier(p.name) ?? []),
      output: n.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)
        ? 'a promise'
        : namedType(n.type),
    })
    function visit(node: ts.Node) {
      if (ts.isFunctionLike(node)) {
        if (
          ts.isFunctionDeclaration(node) ||
          ts.isFunctionExpression(node) ||
          ts.isArrowFunction(node)
        ) {
          const nested =
            identifier(node.name) ??
            (ts.isVariableDeclaration(node.parent) ? identifier(node.parent.name) : undefined)
          if (nested) fn(node, nested, visible && ts.isReturnStatement(node.parent), parent + '.')
        }
        return
      }
      if (ts.isIfStatement(node)) {
        const body = node.thenStatement
        const last = ts.isBlock(body) ? body.statements.at(-1) : body
        if (last && ts.isThrowStatement(last)) {
          const name = 'guard-' + sha(node.expression.getText()).slice(0, 12)
          out.add(node.getStart(), body.end, parent + '.' + name, {
            name,
            type: 'guard',
            parent,
            public: visible,
            reason: rejection(node.expression),
          })
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(n.body)
  }
  for (const n of ast.statements) {
    const visible =
      ts.canHaveModifiers(n) &&
      !!ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    if (
      ts.isInterfaceDeclaration(n) ||
      ts.isTypeAliasDeclaration(n) ||
      ts.isEnumDeclaration(n) ||
      ts.isClassDeclaration(n)
    ) {
      const name = identifier(n.name)
      if (!name) continue
      const parent = out.add(n.getStart(), n.end, name, { name, type: 'record', public: visible })
      const members = ts.isTypeAliasDeclaration(n)
        ? ts.isTypeLiteralNode(n.type)
          ? n.type.members
          : []
        : n.members
      for (const m of members) {
        const field = identifier(m.name)
        if (!field) continue
        const pub =
          visible &&
          !(
            ts.canHaveModifiers(m) &&
            ts
              .getModifiers(m)
              ?.some(
                (k) =>
                  k.kind === ts.SyntaxKind.PrivateKeyword || k.kind === ts.SyntaxKind.ProtectedKeyword,
              )
          )
        if (ts.isPropertyDeclaration(m) || ts.isPropertySignature(m)) {
          if (
            ts.isPropertyDeclaration(m) &&
            m.modifiers?.some((x) => x.kind === ts.SyntaxKind.StaticKeyword)
          )
            continue
          out.add(m.getStart(), m.end, parent + '.' + field, {
            name: field,
            type: 'field',
            parent,
            optional: !!m.questionToken,
            ...relatedType(m.type),
            public: pub,
          })
        }
        if (ts.isMethodDeclaration(m)) fn(m, field, pub, parent + '.')
      }
    } else if (ts.isFunctionDeclaration(n) && n.name) fn(n, n.name.text, visible)
    else if (ts.isVariableStatement(n))
      for (const d of n.declarationList.declarations) {
        const name = identifier(d.name),
          value = d.initializer
        if (name && value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value)))
          fn(value, name, visible)
      }
  }
  return out
}
