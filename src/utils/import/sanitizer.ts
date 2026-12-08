import type { ImportDiagnostic } from './types';

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMPORT_JSON_DEPTH = 32;
export const MAX_IMPORT_NODES = 1000;
export const MAX_IMPORT_EDGES = 2500;

export const FORBIDDEN_PROTOTYPE_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function sanitizeImportedJsonStructure(
  root: unknown
): { value: unknown; error: ImportDiagnostic | null } {
  const stack: Array<{ val: unknown; depth: number; path: string }> = [
    { val: root, depth: 0, path: '$' },
  ];

  while (stack.length > 0) {
    const current = stack.pop()!;
    const { val, depth, path } = current;

    if (depth > MAX_IMPORT_JSON_DEPTH) {
      return {
        value: null,
        error: {
          code: 'EXCESSIVE_NESTING',
          severity: 'error',
          category: 'blocking',
          path,
          message: `JSON nesting depth exceeds maximum allowed limit (${MAX_IMPORT_JSON_DEPTH}).`,
          recoveryAction:
            'Flatten deeply nested metadata or export a clean diagram JSON without arbitrary nested objects.',
        },
      };
    }

    if (Array.isArray(val)) {
      for (let i = val.length - 1; i >= 0; i--) {
        const item = val[i];
        if (item !== null && typeof item === 'object') {
          stack.push({ val: item, depth: depth + 1, path: `${path}[${i}]` });
        }
      }
      continue;
    }

    if (isPlainObject(val)) {
      const keys = Object.keys(val);
      for (let i = keys.length - 1; i >= 0; i--) {
        const key = keys[i];
        if (FORBIDDEN_PROTOTYPE_KEYS.has(key)) {
          return {
            value: null,
            error: {
              code: 'PROTOTYPE_POLLUTION_RISK',
              severity: 'error',
              category: 'blocking',
              path: `${path}.${key}`,
              originalValue: key,
              message: `Invalid ${path}: forbidden property "${key}" is not allowed in imported JSON.`,
              recoveryAction: `Remove the "${key}" key from the JSON file before importing.`,
            },
          };
        }
        const child = val[key];
        if (child !== null && typeof child === 'object') {
          stack.push({
            val: child,
            depth: depth + 1,
            path: `${path}.${key}`,
          });
        }
      }
    }
  }

  return { value: root, error: null };
}

export function safeCloneJsonValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => safeCloneJsonValue(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (!FORBIDDEN_PROTOTYPE_KEYS.has(key)) {
      out[key] = safeCloneJsonValue((value as Record<string, unknown>)[key]);
    }
  }
  return out as T;
}
