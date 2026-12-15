import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { AUDIT_CATALOG_REGISTRY } from './audit-catalog.registry';
import { AUDIT_EXCLUDED_HANDLERS } from './reports-system.audit-catalog';

const MUTATION_DECORATORS = new Set(['Post', 'Put', 'Patch', 'Delete']);

function collectControllerFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectControllerFiles(fullPath));
    } else if (entry.name.endsWith('.controller.ts')) {
      results.push(fullPath);
    }
  }
  return results;
}

function getDecoratorNames(node: ts.HasDecorators): string[] {
  const decorators = ts.getDecorators(node);
  if (!decorators) return [];
  return decorators
    .map((dec) => {
      const expr = ts.isCallExpression(dec.expression) ? dec.expression.expression : dec.expression;
      return ts.isIdentifier(expr) ? expr.text : '';
    })
    .filter(Boolean);
}

describe('Audit Catalog Coverage Guard', () => {
  it('covers 100% of mutation endpoints and report export endpoints across all controllers', () => {
    const srcDir = path.resolve(process.cwd(), 'src');
    const controllerFiles = collectControllerFiles(srcDir).filter(
      (filePath) =>
        !filePath.includes(`${path.sep}audit-logs${path.sep}`) &&
        !filePath.endsWith(`${path.sep}app.controller.ts`),
    );

    expect(controllerFiles.length).toBeGreaterThanOrEqual(40);

    const uncoveredEndpoints: string[] = [];

    for (const filePath of controllerFiles) {
      const sourceText = fs.readFileSync(filePath, 'utf-8');
      const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
      const isReportController = filePath.includes(`${path.sep}reports${path.sep}`);

      sourceFile.forEachChild((node) => {
        if (!ts.isClassDeclaration(node) || !node.name?.text.endsWith('Controller')) {
          return;
        }
        const controllerName = node.name.text;
        const classDecorators = getDecoratorNames(node);
        if (classDecorators.includes('AuditExclude')) return;

        for (const member of node.members) {
          if (!ts.isMethodDeclaration(member) || !ts.isIdentifier(member.name)) {
            continue;
          }
          const methodName = member.name.text;
          const decorators = getDecoratorNames(member);
          const isMutation = decorators.some((d) => MUTATION_DECORATORS.has(d));
          const isReportGet = isReportController && decorators.includes('Get');

          if (!isMutation && !isReportGet) continue;

          const hasInlineAudit =
            decorators.includes('AuditAction') || decorators.includes('AuditExclude');
          const key = `${controllerName}.${methodName}`;

          if (
            !hasInlineAudit &&
            !AUDIT_CATALOG_REGISTRY.has(key) &&
            !AUDIT_EXCLUDED_HANDLERS.has(key)
          ) {
            uncoveredEndpoints.push(key);
          }
        }
      });
    }

    expect(uncoveredEndpoints).toEqual([]);
  });
});
