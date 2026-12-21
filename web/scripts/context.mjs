/** Compact declaration index for assistants without a running language-server client. */
import ts from 'typescript';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'svelte/compiler';
const query = process.argv.slice(2).join(' ').toLowerCase();
for (const path of readdirSync('src', { recursive: true })
  .map((s) => 'src/' + s.replaceAll('\\', '/'))
  .sort()) {
  if (!/\.(ts|svelte)$/.test(path)) continue;
  const text = readFileSync(path, 'utf8');
  let body = text;
  if (path.endsWith('.svelte')) {
    const script = parse(text, { modern: true }).instance?.content;
    if (!script) continue;
    body =
      '\n'.repeat(text.slice(0, script.start).split('\n').length - 1) +
      text.slice(script.start, script.end);
  }
  const file = ts.createSourceFile(path, body, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const hits = [];
  function visit(node) {
    if (
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      (ts.isVariableDeclaration(node) &&
        node.parent.parent.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
    ) {
      const name = node.name?.getText(file);
      if (name && (path + ' ' + name).toLowerCase().includes(query)) {
        const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
        hits.push(name + ':' + line);
      }
    }
    if (ts.isClassDeclaration(node) || ts.isModuleDeclaration(node) || ts.isModuleBlock(node))
      ts.forEachChild(node, visit);
  }
  ts.forEachChild(file, visit);
  if (hits.length || path.toLowerCase().includes(query)) console.log(path + '  ' + hits.join('  '));
}
