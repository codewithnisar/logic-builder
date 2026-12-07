import type { ComparisonOperator, RuntimeValue } from '../types/flowchart';

type TokenType =
  | 'number'
  | 'string'
  | 'boolean'
  | 'identifier'
  | 'operator'
  | 'paren_open'
  | 'paren_close'
  | 'comma'
  | 'eof';

interface Token {
  type: TokenType;
  value: string;
  position: number;
}

const TWO_CHAR_OPS = new Set(['==', '!=', '<=', '>=', '&&', '||', '**']);
const ONE_CHAR_OPS = new Set(['+', '-', '*', '/', '%', '<', '>', '!']);

export function tokenizeExpression(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'paren_open', value: '(', position: i });
      i++;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'paren_close', value: ')', position: i });
      i++;
      continue;
    }

    if (ch === ',') {
      tokens.push({ type: 'comma', value: ',', position: i });
      i++;
      continue;
    }

    // String literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i++;
      let str = '';
      let closed = false;
      while (i < input.length) {
        const cur = input[i];
        if (cur === '\\' && i + 1 < input.length) {
          const next = input[i + 1];
          if (next === 'n') str += '\n';
          else if (next === 't') str += '\t';
          else str += next;
          i += 2;
          continue;
        }
        if (cur === quote) {
          closed = true;
          i++;
          break;
        }
        str += cur;
        i++;
      }
      if (!closed) {
        throw new Error(`Unterminated string literal at position ${start + 1}`);
      }
      tokens.push({ type: 'string', value: str, position: start });
      continue;
    }

    // Number literal
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < input.length && /[0-9]/.test(input[i + 1]))) {
      const start = i;
      let numStr = '';
      let dotSeen = false;
      while (i < input.length && (/[0-9]/.test(input[i]) || (input[i] === '.' && !dotSeen))) {
        if (input[i] === '.') dotSeen = true;
        numStr += input[i];
        i++;
      }
      tokens.push({ type: 'number', value: numStr, position: start });
      continue;
    }

    // Two-character operators (also allow === and !== by consuming 3rd =)
    const two = input.slice(i, i + 2);
    if (TWO_CHAR_OPS.has(two)) {
      if ((two === '==' || two === '!=') && input[i + 2] === '=') {
        tokens.push({ type: 'operator', value: two, position: i });
        i += 3;
      } else {
        tokens.push({ type: 'operator', value: two, position: i });
        i += 2;
      }
      continue;
    }

    // Single-character operators
    if (ONE_CHAR_OPS.has(ch)) {
      tokens.push({ type: 'operator', value: ch, position: i });
      i++;
      continue;
    }

    // Identifier / keyword
    if (/[a-zA-Z_$]/.test(ch)) {
      const start = i;
      let ident = '';
      while (i < input.length && /[a-zA-Z0-9_$]/.test(input[i])) {
        ident += input[i];
        i++;
      }
      const lower = ident.toLowerCase();
      if (lower === 'true' || lower === 'false') {
        tokens.push({ type: 'boolean', value: lower, position: start });
      } else if (lower === 'and') {
        tokens.push({ type: 'operator', value: '&&', position: start });
      } else if (lower === 'or') {
        tokens.push({ type: 'operator', value: '||', position: start });
      } else if (lower === 'not') {
        tokens.push({ type: 'operator', value: '!', position: start });
      } else {
        tokens.push({ type: 'identifier', value: ident, position: start });
      }
      continue;
    }

    throw new Error(`Unexpected character "${ch}" at position ${i + 1}`);
  }

  tokens.push({ type: 'eof', value: '', position: input.length });
  return tokens;
}

const SAFE_FUNCTIONS: Record<string, (...args: RuntimeValue[]) => RuntimeValue> = {
  abs: (x) => Math.abs(toNumeric(x, 'abs')),
  round: (x) => Math.round(toNumeric(x, 'round')),
  floor: (x) => Math.floor(toNumeric(x, 'floor')),
  ceil: (x) => Math.ceil(toNumeric(x, 'ceil')),
  sqrt: (x) => {
    const n = toNumeric(x, 'sqrt');
    if (n < 0) throw new Error('Cannot take square root of a negative number');
    return Math.sqrt(n);
  },
  min: (...args) => {
    if (args.length === 0) throw new Error('min() requires at least 1 argument');
    return Math.min(...args.map((a) => toNumeric(a, 'min')));
  },
  max: (...args) => {
    if (args.length === 0) throw new Error('max() requires at least 1 argument');
    return Math.max(...args.map((a) => toNumeric(a, 'max')));
  },
  pow: (a, b) => Math.pow(toNumeric(a, 'pow'), toNumeric(b, 'pow')),
  len: (x) => String(x ?? '').length,
  length: (x) => String(x ?? '').length,
  toNumber: (x) => {
    const n = Number(x);
    if (Number.isNaN(n)) throw new Error(`Cannot convert "${String(x)}" to a number`);
    return n;
  },
  toString: (x: RuntimeValue) => String(x ?? ''),
  upper: (x: RuntimeValue) => String(x ?? '').toUpperCase(),
  lower: (x: RuntimeValue) => String(x ?? '').toLowerCase(),
};

function toNumeric(val: RuntimeValue, context: string): number {
  if (typeof val === 'number') {
    if (Number.isNaN(val)) throw new Error(`Invalid number (NaN) in ${context}`);
    return val;
  }
  if (typeof val === 'boolean') return val ? 1 : 0;
  const trimmed = String(val).trim();
  if (trimmed === '') throw new Error(`Expected a number in ${context}, got empty string`);
  const parsed = Number(trimmed);
  if (Number.isNaN(parsed)) {
    throw new Error(`Expected a number in ${context}, got "${val}"`);
  }
  return parsed;
}

export interface CustomFunctionDefinition {
  name: string;
  params: string[];
  bodyExpr: string;
}

export type CustomFunctionMap = Record<string, CustomFunctionDefinition>;

const MAX_FUNCTION_CALL_DEPTH = 32;

export function isBuiltInFunctionName(name: string): boolean {
  return Object.hasOwn(SAFE_FUNCTIONS, name.trim());
}

export function parseFunctionParameterList(rawParams: string): {
  params: string[];
  error: string | null;
} {
  const trimmed = rawParams.trim();
  if (!trimmed) {
    return { params: [], error: null };
  }

  const parts = trimmed.split(',');
  const params: string[] = [];
  const seen = new Set<string>();

  for (const part of parts) {
    const param = part.trim();
    if (!param) {
      return { params: [], error: 'Parameter list contains an empty parameter.' };
    }
    if (isReservedIdentifier(param)) {
      return {
        params: [],
        error: `Cannot use reserved identifier "${param}" as a parameter name.`,
      };
    }
    if (!isValidIdentifier(param)) {
      return {
        params: [],
        error: `Invalid parameter name "${param}". Use letters, numbers, or underscores.`,
      };
    }
    if (seen.has(param)) {
      return {
        params: [],
        error: `Duplicate parameter name "${param}".`,
      };
    }
    seen.add(param);
    params.push(param);
  }

  return { params, error: null };
}

export function splitArgumentExpressions(rawArgs: string): {
  args: string[];
  error: string | null;
} {
  const trimmed = rawArgs.trim();
  if (!trimmed) {
    return { args: [], error: null };
  }

  const rawParts: string[] = [];
  let current = '';
  let depth = 0;
  let inQuote: '"' | "'" | null = null;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (inQuote) {
      current += ch;
      if (ch === '\\' && i + 1 < trimmed.length) {
        current += trimmed[i + 1];
        i++;
        continue;
      }
      if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      inQuote = ch;
      current += ch;
      continue;
    }

    if (ch === '(') {
      depth++;
      current += ch;
      continue;
    }

    if (ch === ')') {
      depth--;
      if (depth < 0) {
        return { args: [], error: 'Unbalanced parentheses in argument list.' };
      }
      current += ch;
      continue;
    }

    if (ch === ',' && depth === 0) {
      rawParts.push(current);
      current = '';
      continue;
    }

    current += ch;
  }

  if (inQuote) {
    return { args: [], error: 'Unterminated string literal in argument list.' };
  }
  if (depth !== 0) {
    return { args: [], error: 'Unbalanced parentheses in argument list.' };
  }

  rawParts.push(current);
  const args: string[] = [];
  for (const part of rawParts) {
    const cleaned = part.trim();
    if (!cleaned) {
      return { args: [], error: 'Argument list contains an empty argument.' };
    }
    args.push(cleaned);
  }

  return { args, error: null };
}

function createNullScope(
  source?: Record<string, RuntimeValue>
): Record<string, RuntimeValue> {
  const nullScope = Object.create(null) as Record<string, RuntimeValue>;
  if (source && typeof source === 'object') {
    for (const key of Object.keys(source)) {
      if (Object.hasOwn(source, key) && !RESERVED_IDENTIFIERS.has(key)) {
        nullScope[key] = source[key];
      }
    }
  }
  return nullScope;
}

function createNullFunctionMap(source?: CustomFunctionMap): CustomFunctionMap {
  const map = Object.create(null) as CustomFunctionMap;
  if (source && typeof source === 'object') {
    for (const key of Object.keys(source)) {
      if (
        Object.hasOwn(source, key) &&
        !RESERVED_IDENTIFIERS.has(key) &&
        !isBuiltInFunctionName(key)
      ) {
        map[key] = source[key];
      }
    }
  }
  return map;
}

class ExpressionParser {
  private tokens: Token[];
  private pos = 0;
  private variables: Record<string, RuntimeValue>;
  private syntaxOnly: boolean;
  private customFunctions: CustomFunctionMap;
  private callDepth: number;

  constructor(
    tokens: Token[],
    variables: Record<string, RuntimeValue>,
    syntaxOnly = false,
    customFunctions?: CustomFunctionMap,
    callDepth = 0
  ) {
    this.tokens = tokens;
    this.variables = createNullScope(variables);
    this.syntaxOnly = syntaxOnly;
    this.customFunctions = createNullFunctionMap(customFunctions);
    this.callDepth = callDepth;
  }

  private peek(): Token {
    return this.tokens[this.pos] ?? { type: 'eof', value: '', position: -1 };
  }

  private consume(): Token {
    const tok = this.peek();
    this.pos++;
    return tok;
  }

  public parse(): RuntimeValue {
    const result = this.parseOr();
    if (this.peek().type !== 'eof') {
      throw new Error(`Unexpected token "${this.peek().value}" at position ${this.peek().position + 1}`);
    }
    return result;
  }

  private parseOr(): RuntimeValue {
    let left = this.parseAnd();
    while (this.peek().type === 'operator' && this.peek().value === '||') {
      this.consume();
      const right = this.parseAnd();
      left = Boolean(left) || Boolean(right);
    }
    return left;
  }

  private parseAnd(): RuntimeValue {
    let left = this.parseEquality();
    while (this.peek().type === 'operator' && this.peek().value === '&&') {
      this.consume();
      const right = this.parseEquality();
      left = Boolean(left) && Boolean(right);
    }
    return left;
  }

  private parseEquality(): RuntimeValue {
    let left = this.parseComparison();
    while (
      this.peek().type === 'operator' &&
      (this.peek().value === '==' || this.peek().value === '!=')
    ) {
      const op = this.consume().value;
      const right = this.parseComparison();
      left = op === '==' ? looseEqual(left, right) : !looseEqual(left, right);
    }
    return left;
  }

  private parseComparison(): RuntimeValue {
    let left = this.parseAdditive();
    while (
      this.peek().type === 'operator' &&
      ['<', '<=', '>', '>='].includes(this.peek().value)
    ) {
      const op = this.consume().value as ComparisonOperator;
      const right = this.parseAdditive();
      if (!this.syntaxOnly) {
        left = compareValues(left, op, right);
      } else {
        left = false;
      }
    }
    return left;
  }

  private parseAdditive(): RuntimeValue {
    let left = this.parseMultiplicative();
    while (
      this.peek().type === 'operator' &&
      (this.peek().value === '+' || this.peek().value === '-')
    ) {
      const op = this.consume().value;
      const right = this.parseMultiplicative();
      if (this.syntaxOnly) {
        left = 0;
        continue;
      }
      if (op === '+') {
        if (typeof left === 'string' || typeof right === 'string') {
          left = String(left) + String(right);
        } else {
          left = toNumeric(left, '+') + toNumeric(right, '+');
        }
      } else {
        left = toNumeric(left, '-') - toNumeric(right, '-');
      }
    }
    return left;
  }

  private parseMultiplicative(): RuntimeValue {
    let left = this.parsePower();
    while (
      this.peek().type === 'operator' &&
      (this.peek().value === '*' || this.peek().value === '/' || this.peek().value === '%')
    ) {
      const op = this.consume().value;
      const right = this.parsePower();
      if (this.syntaxOnly) {
        left = 0;
        continue;
      }
      const l = toNumeric(left, op);
      const r = toNumeric(right, op);
      if (op === '*') {
        left = l * r;
      } else if (op === '/') {
        if (r === 0) throw new Error('Division by zero');
        left = l / r;
      } else {
        if (r === 0) throw new Error('Modulo by zero');
        left = l % r;
      }
    }
    return left;
  }

  private parsePower(): RuntimeValue {
    const left = this.parseUnary();
    if (this.peek().type === 'operator' && this.peek().value === '**') {
      this.consume();
      const right = this.parsePower();
      if (this.syntaxOnly) return 0;
      return Math.pow(toNumeric(left, '**'), toNumeric(right, '**'));
    }
    return left;
  }

  private parseUnary(): RuntimeValue {
    if (
      this.peek().type === 'operator' &&
      (this.peek().value === '-' || this.peek().value === '+' || this.peek().value === '!')
    ) {
      const op = this.consume().value;
      const val = this.parseUnary();
      if (this.syntaxOnly) return op === '!' ? false : 0;
      if (op === '!') return !Boolean(val);
      const num = toNumeric(val, `unary ${op}`);
      return op === '-' ? -num : num;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): RuntimeValue {
    const tok = this.peek();

    if (tok.type === 'number') {
      this.consume();
      return Number(tok.value);
    }

    if (tok.type === 'string') {
      this.consume();
      return tok.value;
    }

    if (tok.type === 'boolean') {
      this.consume();
      return tok.value === 'true';
    }

    if (tok.type === 'paren_open') {
      this.consume();
      const inner = this.parseOr();
      if (this.peek().type !== 'paren_close') {
        throw new Error('Missing closing parenthesis ")"');
      }
      this.consume();
      return inner;
    }

    if (tok.type === 'identifier') {
      this.consume();
      // Check if function call
      if (this.peek().type === 'paren_open') {
        this.consume();
        const args: RuntimeValue[] = [];
        if (this.peek().type !== 'paren_close') {
          args.push(this.parseOr());
          while (this.peek().type === 'comma') {
            this.consume();
            args.push(this.parseOr());
          }
        }
        if (this.peek().type !== 'paren_close') {
          throw new Error(`Missing closing parenthesis ")" in ${tok.value}()`);
        }
        this.consume();
        if (this.syntaxOnly) return 0;
        if (Object.hasOwn(SAFE_FUNCTIONS, tok.value)) {
          return SAFE_FUNCTIONS[tok.value](...args);
        }
        if (Object.hasOwn(this.customFunctions, tok.value)) {
          return executeCustomFunction(
            this.customFunctions[tok.value],
            args,
            this.variables,
            this.customFunctions,
            this.callDepth + 1
          );
        }
        throw new Error(`Unknown function "${tok.value}()"`);
      }

      if (this.syntaxOnly) return 0;
      if (!Object.hasOwn(this.variables, tok.value)) {
        throw new Error(`Variable "${tok.value}" is not defined`);
      }
      return this.variables[tok.value];
    }

    if (tok.type === 'eof') {
      throw new Error('Unexpected end of expression');
    }

    throw new Error(`Unexpected token "${tok.value}" at position ${tok.position + 1}`);
  }
}

export function looseEqual(a: RuntimeValue, b: RuntimeValue): boolean {
  if (typeof a === typeof b) return a === b;
  if (typeof a === 'number' && typeof b === 'string' && b.trim() !== '' && !Number.isNaN(Number(b))) {
    return a === Number(b);
  }
  if (typeof b === 'number' && typeof a === 'string' && a.trim() !== '' && !Number.isNaN(Number(a))) {
    return Number(a) === b;
  }
  return String(a) === String(b);
}

export function compareValues(
  left: RuntimeValue,
  operator: ComparisonOperator,
  right: RuntimeValue
): boolean {
  switch (operator) {
    case '==':
      return looseEqual(left, right);
    case '!=':
      return !looseEqual(left, right);
    case '>':
    case '<':
    case '>=':
    case '<=': {
      const l = toNumeric(left, operator);
      const r = toNumeric(right, operator);
      if (operator === '>') return l > r;
      if (operator === '<') return l < r;
      if (operator === '>=') return l >= r;
      return l <= r;
    }
  }
}

export function executeCustomFunction(
  fnDef: CustomFunctionDefinition,
  argValues: RuntimeValue[],
  globalVariables: Record<string, RuntimeValue>,
  customFunctions?: CustomFunctionMap,
  callDepth = 0
): RuntimeValue {
  if (callDepth > MAX_FUNCTION_CALL_DEPTH) {
    throw new Error(
      `Maximum function call depth (${MAX_FUNCTION_CALL_DEPTH}) exceeded for "${fnDef.name}()".`
    );
  }
  if (argValues.length !== fnDef.params.length) {
    throw new Error(
      `Function "${fnDef.name}()" expects ${fnDef.params.length} argument(s), got ${argValues.length}.`
    );
  }
  const body = fnDef.bodyExpr.trim();
  if (!body) {
    throw new Error(`Function "${fnDef.name}()" has an empty formula expression.`);
  }

  const localScope = createNullScope(globalVariables);
  for (let i = 0; i < fnDef.params.length; i++) {
    const paramName = fnDef.params[i];
    if (isReservedIdentifier(paramName) || !isValidIdentifier(paramName)) {
      throw new Error(`Invalid parameter name "${paramName}" in "${fnDef.name}()".`);
    }
    localScope[paramName] = argValues[i];
  }

  return evaluateExpression(body, localScope, customFunctions, callDepth);
}

export function evaluateExpression(
  expression: string,
  variables: Record<string, RuntimeValue>,
  customFunctions?: CustomFunctionMap,
  callDepth = 0
): RuntimeValue {
  const trimmed = expression.trim();
  if (!trimmed) {
    throw new Error('Expression cannot be empty');
  }
  const tokens = tokenizeExpression(trimmed);
  const parser = new ExpressionParser(
    tokens,
    variables,
    false,
    customFunctions,
    callDepth
  );
  return parser.parse();
}

export function validateExpressionSyntax(expression: string): string | null {
  const trimmed = expression.trim();
  if (!trimmed) return 'Expression cannot be empty';
  try {
    const tokens = tokenizeExpression(trimmed);
    const parser = new ExpressionParser(tokens, {}, true);
    parser.parse();
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'Invalid expression';
  }
}

export function evaluateStructuredCondition(
  leftExpr: string,
  operator: ComparisonOperator,
  rightExpr: string,
  variables: Record<string, RuntimeValue>,
  customFunctions?: CustomFunctionMap
): boolean {
  const leftVal = evaluateExpression(leftExpr, variables, customFunctions);
  const rightVal = evaluateExpression(rightExpr, variables, customFunctions);
  return compareValues(leftVal, operator, rightVal);
}

export function parseUserInputValue(
  raw: string,
  inputType: 'auto' | 'number' | 'string' | 'boolean'
): RuntimeValue {
  const trimmed = raw.trim();
  if (inputType === 'string') {
    return raw;
  }
  if (inputType === 'number') {
    if (trimmed === '' || Number.isNaN(Number(trimmed))) {
      throw new Error(`"${raw}" is not a valid number`);
    }
    return Number(trimmed);
  }
  if (inputType === 'boolean') {
    if (trimmed.toLowerCase() === 'true' || trimmed === '1') return true;
    if (trimmed.toLowerCase() === 'false' || trimmed === '0') return false;
    throw new Error(`"${raw}" must be true or false`);
  }
  // auto inference
  if (trimmed.toLowerCase() === 'true') return true;
  if (trimmed.toLowerCase() === 'false') return false;
  if (trimmed !== '' && !Number.isNaN(Number(trimmed))) return Number(trimmed);
  return raw;
}

const RESERVED_IDENTIFIERS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toLocaleString',
  'true',
  'false',
  'and',
  'or',
  'not',
]);

export function isReservedIdentifier(name: string): boolean {
  return RESERVED_IDENTIFIERS.has(name.trim());
}

export function isValidIdentifier(name: string): boolean {
  const trimmed = name.trim();
  if (RESERVED_IDENTIFIERS.has(trimmed)) {
    return false;
  }
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(trimmed);
}

export function executeAssignmentStatement(
  targetVar: string,
  expression: string,
  variables: Record<string, RuntimeValue>,
  customFunctions?: CustomFunctionMap
): { variable: string; value: RuntimeValue } {
  const cleanVar = targetVar.trim();
  if (isReservedIdentifier(cleanVar)) {
    throw new Error(`Cannot use reserved identifier "${cleanVar}" as a variable name.`);
  }
  if (!isValidIdentifier(cleanVar)) {
    throw new Error(`Invalid variable name "${targetVar}". Use letters, numbers, or underscores.`);
  }
  const value = evaluateExpression(expression, variables, customFunctions);
  return { variable: cleanVar, value };
}
