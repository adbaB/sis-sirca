import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

interface FlowScreen {
  id: string;
  terminal: boolean;
  data: Record<string, { type?: string; __example__?: unknown }>;
  layout: unknown;
}

interface FlowDefinition {
  version: string;
  data_api_version: string;
  routing_model: Record<string, string[]>;
  screens: FlowScreen[];
}

function collectDataExpressions(node: unknown): string[] {
  const expressions: string[] = [];
  if (typeof node === 'string') {
    const matches = node.matchAll(/\$\{data\.([a-zA-Z0-9_]+)\}/g);
    for (const match of matches) {
      expressions.push(match[1]);
    }
    return expressions;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      expressions.push(...collectDataExpressions(item));
    }
    return expressions;
  }
  if (node && typeof node === 'object') {
    for (const value of Object.values(node)) {
      expressions.push(...collectDataExpressions(value));
    }
  }
  return expressions;
}

describe('consultation-flow.json schema validation (Meta Flow v7.3)', () => {
  const flowPath = path.resolve(__dirname, 'consultation-flow.json');
  const flow = JSON.parse(fs.readFileSync(flowPath, 'utf-8')) as FlowDefinition;
  const screenById = new Map(flow.screens.map((s) => [s.id, s]));

  it('declara Flow JSON v7.3 y Data API v3.0', () => {
    expect(flow.version).toBe('7.3');
    expect(flow.data_api_version).toBe('3.0');
    expect(flow.screens.length).toBeGreaterThanOrEqual(6);
  });

  it('todas las pantallas en routing_model existen y tienen al menos una pantalla terminal', () => {
    const terminals = flow.screens.filter((s) => s.terminal);
    expect(terminals.length).toBeGreaterThanOrEqual(1);

    for (const [from, targets] of Object.entries(flow.routing_model)) {
      expect(screenById.has(from)).toBe(true);
      expect(targets.length).toBeGreaterThanOrEqual(1);
      for (const target of targets) {
        expect(screenById.has(target)).toBe(true);
      }
    }

    for (const screen of flow.screens) {
      if (!screen.terminal) {
        expect(flow.routing_model[screen.id]).toBeDefined();
      }
    }
  });

  it('todas las variables ${data.*} referenciadas en el layout están declaradas con __example__', () => {
    for (const screen of flow.screens) {
      const refs = Array.from(new Set(collectDataExpressions(screen.layout)));
      for (const key of refs) {
        expect(
          screen.data[key],
          `Pantalla ${screen.id} referencia \${data.${key}} sin declararlo en data`,
        ).toBeDefined();
        expect(
          screen.data[key].__example__,
          `Pantalla ${screen.id} data.${key} debe tener __example__`,
        ).toBeDefined();
      }
    }
  });
});
