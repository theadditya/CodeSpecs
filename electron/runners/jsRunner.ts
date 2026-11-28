import { parse } from 'acorn';
import { generate } from 'astring';
import { Worker } from 'worker_threads';
import type { ExecutionTrace, TraceRequest } from '../../src/shared/traceSchema';

type AstNode = Record<string, any>;

function collectPatternNames(pattern: AstNode | null | undefined, out: Set<string>): void {
  if (!pattern) return;
  switch (pattern.type) {
    case 'Identifier':
      out.add(pattern.name);
      break;
    case 'ObjectPattern':
      for (const prop of pattern.properties ?? []) {
        if (prop.type === 'RestElement') collectPatternNames(prop.argument, out);
        else collectPatternNames(prop.value, out);
      }
      break;
    case 'ArrayPattern':
      for (const el of pattern.elements ?? []) {
        collectPatternNames(el, out);
      }
      break;
    case 'AssignmentPattern':
      collectPatternNames(pattern.left, out);
      break;
    case 'RestElement':
      collectPatternNames(pattern.argument, out);
      break;
  }
}

function makeSnapshotArrow(varNames: string[]): AstNode {
  const props = varNames.map((name) => ({
    type: 'Property',
    method: false,
    shorthand: false,
    computed: false,
    kind: 'init',
    key: { type: 'Identifier', name },
    value: {
      type: 'ConditionalExpression',
      test: {
        type: 'BinaryExpression',
        operator: '!==',
        left: { type: 'UnaryExpression', operator: 'typeof', prefix: true, argument: { type: 'Identifier', name } },
        right: { type: 'Literal', value: 'undefined' }
      },
      consequent: { type: 'Identifier', name },
      alternate: { type: 'Identifier', name: '__CS_UNINIT' }
    }
  }));

  // Wrap each read inside a safe try/catch IIFE only if needed? No — since we only add variables
  // AFTER their declaration in the block (or hoisted var/params), TDZ only affects same-line
  // `let x = ...` before declaration, which is safe because we add `x` after the VariableDeclaration!
  return {
    type: 'ArrowFunctionExpression',
    id: null,
    expression: true,
    generator: false,
    async: false,
    params: [],
    body: {
      type: 'ObjectExpression',
      properties: props
    }
  };
}

function makeStepCall(line: number, event: string, vars: string[]): AstNode {
  return {
    type: 'ExpressionStatement',
    expression: {
      type: 'CallExpression',
      callee: { type: 'Identifier', name: '__cs_step' },
      arguments: [
        { type: 'Literal', value: line },
        { type: 'Literal', value: event },
        makeSnapshotArrow(vars)
      ]
    }
  };
}

function wrapBodyWithTrace(bodyNode: AstNode, fnName: string, line: number, paramNames: string[], scopeVars: string[]): AstNode {
  const block: AstNode =
    bodyNode.type === 'BlockStatement'
      ? bodyNode
      : {
          type: 'BlockStatement',
          body: [{ type: 'ReturnStatement', argument: bodyNode }]
        };

  const innerVars = Array.from(new Set([...scopeVars, ...paramNames]));
  const instrumentedBody = instrumentStatements(block.body, innerVars);

  return {
    type: 'BlockStatement',
    body: [
      {
        type: 'ExpressionStatement',
        expression: {
          type: 'CallExpression',
          callee: { type: 'Identifier', name: '__cs_enter' },
          arguments: [
            { type: 'Literal', value: fnName },
            { type: 'Literal', value: line },
            makeSnapshotArrow(innerVars)
          ]
        }
      },
      {
        type: 'TryStatement',
        block: { type: 'BlockStatement', body: instrumentedBody },
        handler: null,
        finalizer: {
          type: 'BlockStatement',
          body: [
            {
              type: 'ExpressionStatement',
              expression: {
                type: 'CallExpression',
                callee: { type: 'Identifier', name: '__cs_exit' },
                arguments: [
                  { type: 'Literal', value: block.loc?.end?.line ?? line },
                  makeSnapshotArrow(innerVars)
                ]
              }
            }
          ]
        }
      }
    ]
  };
}

function instrumentExpression(node: any, scopeVars: string[]): any {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map((item) => instrumentExpression(item, scopeVars));

  if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
    const paramNames = new Set<string>();
    for (const p of node.params ?? []) collectPatternNames(p, paramNames);
    const fnName = node.id?.name || 'anonymous';
    const line = node.loc?.start?.line ?? 1;
    const pArr = Array.from(paramNames);
    return {
      ...node,
      expression: false,
      body: wrapBodyWithTrace(
        instrumentExpression(node.body, Array.from(new Set([...scopeVars, ...pArr]))),
        fnName,
        line,
        pArr,
        scopeVars
      )
    };
  }

  if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
    const methods = (node.body?.body ?? []).map((member: AstNode) => {
      if (member.type === 'MethodDefinition' && member.value) {
        const mName = `${node.id?.name ?? 'Class'}.${member.key?.name ?? 'method'}`;
        const paramNames = new Set<string>();
        for (const p of member.value.params ?? []) collectPatternNames(p, paramNames);
        const pArr = Array.from(paramNames);
        return {
          ...member,
          value: {
            ...member.value,
            body: wrapBodyWithTrace(
              member.value.body,
              mName,
              member.loc?.start?.line ?? 1,
              pArr,
              scopeVars
            )
          }
        };
      }
      return member;
    });
    return { ...node, body: { ...node.body, body: methods } };
  }

  const clone: AstNode = { ...node };
  for (const key of Object.keys(clone)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue;
    const val = clone[key];
    if (val && typeof val === 'object') {
      clone[key] = instrumentExpression(val, scopeVars);
    }
  }
  return clone;
}

function instrumentStatement(stmt: AstNode, currentVars: string[]): { nodes: AstNode[]; addedVars: string[] } {
  const line = stmt.loc?.start?.line ?? 1;
  const addedVars: string[] = [];

  if (stmt.type === 'FunctionDeclaration') {
    const fnName = stmt.id?.name || 'fn';
    const paramNames = new Set<string>();
    for (const p of stmt.params ?? []) collectPatternNames(p, paramNames);
    const pArr = Array.from(paramNames);
    const nextScope = Array.from(new Set([...currentVars, fnName]));
    const transformed = {
      ...stmt,
      body: wrapBodyWithTrace(stmt.body, fnName, line, pArr, nextScope)
    };
    return { nodes: [transformed], addedVars: [] };
  }

  if (stmt.type === 'ClassDeclaration') {
    return { nodes: [instrumentExpression(stmt, currentVars)], addedVars: [] };
  }

  if (stmt.type === 'VariableDeclaration') {
    const names = new Set<string>();
    for (const decl of stmt.declarations ?? []) collectPatternNames(decl.id, names);
    addedVars.push(...names);
    const exprStmt = instrumentExpression(stmt, currentVars);
    return {
      nodes: [makeStepCall(line, 'step', currentVars), exprStmt],
      addedVars
    };
  }

  if (stmt.type === 'BlockStatement') {
    return {
      nodes: [{ type: 'BlockStatement', body: instrumentStatements(stmt.body, currentVars) }],
      addedVars: []
    };
  }

  if (stmt.type === 'IfStatement') {
    const cons = instrumentStatement(stmt.consequent, currentVars).nodes;
    const alt = stmt.alternate ? instrumentStatement(stmt.alternate, currentVars).nodes : null;
    const nextIf = {
      ...stmt,
      test: instrumentExpression(stmt.test, currentVars),
      consequent: cons.length === 1 ? cons[0] : { type: 'BlockStatement', body: cons },
      alternate: alt ? (alt.length === 1 ? alt[0] : { type: 'BlockStatement', body: alt }) : null
    };
    return { nodes: [makeStepCall(line, 'step', currentVars), nextIf], addedVars: [] };
  }

  if (stmt.type === 'WhileStatement' || stmt.type === 'DoWhileStatement') {
    const bodyNodes = instrumentStatement(stmt.body, currentVars).nodes;
    const bodyBlock = {
      type: 'BlockStatement',
      body: [makeStepCall(stmt.body.loc?.start?.line ?? line, 'step', currentVars), ...bodyNodes]
    };
    return {
      nodes: [
        makeStepCall(line, 'step', currentVars),
        { ...stmt, test: instrumentExpression(stmt.test, currentVars), body: bodyBlock }
      ],
      addedVars: []
    };
  }

  if (stmt.type === 'ForStatement') {
    const loopVars = [...currentVars];
    if (stmt.init?.type === 'VariableDeclaration') {
      const names = new Set<string>();
      for (const decl of stmt.init.declarations ?? []) collectPatternNames(decl.id, names);
      loopVars.push(...names);
    }
    const bodyNodes = instrumentStatement(stmt.body, loopVars).nodes;
    const bodyBlock = {
      type: 'BlockStatement',
      body: [makeStepCall(line, 'step', loopVars), ...bodyNodes]
    };
    return {
      nodes: [
        makeStepCall(line, 'step', currentVars),
        {
          ...stmt,
          init: instrumentExpression(stmt.init, currentVars),
          test: instrumentExpression(stmt.test, loopVars),
          update: instrumentExpression(stmt.update, loopVars),
          body: bodyBlock
        }
      ],
      addedVars: []
    };
  }

  if (stmt.type === 'ForOfStatement' || stmt.type === 'ForInStatement') {
    const loopVars = [...currentVars];
    if (stmt.left?.type === 'VariableDeclaration') {
      const names = new Set<string>();
      for (const decl of stmt.left.declarations ?? []) collectPatternNames(decl.id, names);
      loopVars.push(...names);
    }
    const bodyNodes = instrumentStatement(stmt.body, loopVars).nodes;
    const bodyBlock = {
      type: 'BlockStatement',
      body: [makeStepCall(line, 'step', loopVars), ...bodyNodes]
    };
    return {
      nodes: [
        makeStepCall(line, 'step', currentVars),
        { ...stmt, right: instrumentExpression(stmt.right, currentVars), body: bodyBlock }
      ],
      addedVars: []
    };
  }

  if (stmt.type === 'ReturnStatement') {
    return {
      nodes: [makeStepCall(line, 'step', currentVars), instrumentExpression(stmt, currentVars)],
      addedVars: []
    };
  }

  return {
    nodes: [makeStepCall(line, 'step', currentVars), instrumentExpression(stmt, currentVars)],
    addedVars: []
  };
}

function instrumentStatements(stmts: AstNode[], initialVars: string[]): AstNode[] {
  const result: AstNode[] = [];
  // Pre-collect hoisted FunctionDeclarations so snapshots can reference them if needed
  const vars = [...initialVars];
  for (const s of stmts) {
    const { nodes, addedVars } = instrumentStatement(s, vars);
    result.push(...nodes);
    for (const v of addedVars) {
      if (!vars.includes(v)) vars.push(v);
    }
  }
  return result;
}

export function instrumentJavaScript(code: string): string {
  const ast = parse(code, { ecmaVersion: 2022, locations: true, sourceType: 'script' }) as unknown as AstNode;
  const body = instrumentStatements(ast.body ?? [], []);
  const lastLine = ast.loc?.end?.line ?? Math.max(1, code.split('\n').length);

  // Collect top-level var/let/const names for final snapshot after last statement
  const topVars: string[] = [];
  for (const s of ast.body ?? []) {
    if (s.type === 'VariableDeclaration') {
      const names = new Set<string>();
      for (const d of s.declarations ?? []) collectPatternNames(d.id, names);
      topVars.push(...names);
    }
  }

  body.push(makeStepCall(lastLine, 'step', Array.from(new Set(topVars))));

  const instrumentedAst: AstNode = {
    type: 'Program',
    sourceType: 'script',
    body
  };
  return generate(instrumentedAst as any);
}

const WORKER_BOOTSTRAP = `
const { parentPort, workerData } = require('worker_threads');

const MAX_STEPS = workerData.maxSteps || 1200;
const MAX_HEAP_NODES = 220;
const __CS_UNINIT = Symbol('uninitialized');

const objIds = new WeakMap();
let nextObjSeq = 1;
const steps = [];
const callStack = [{ fnName: '__main__', line: 1, getLocals: () => ({}) }];
let stdoutBuf = '';
let truncatedReason = null;

class StepLimitError extends Error {}

function getObjId(obj) {
  let id = objIds.get(obj);
  if (!id) {
    id = 'js:' + (nextObjSeq++);
    objIds.set(obj, id);
  }
  return id;
}

function serializeVal(val, heap, seen, depth = 0) {
  if (depth > 14 || Object.keys(heap).length >= MAX_HEAP_NODES) {
    return { kind: 'primitive', type: 'string', value: '<limit>' };
  }
  if (val === __CS_UNINIT) return { kind: 'uninitialized' };
  if (val === null || val === undefined) return { kind: 'null' };
  const t = typeof val;
  if (t === 'boolean') return { kind: 'primitive', type: 'bool', value: val };
  if (t === 'number') {
    if (Number.isInteger(val)) return { kind: 'primitive', type: 'int', value: val };
    return { kind: 'primitive', type: 'float', value: Number(val.toFixed(6)) };
  }
  if (t === 'string') return { kind: 'primitive', type: 'string', value: val.slice(0, 200) };
  if (t === 'bigint') return { kind: 'primitive', type: 'int', value: Number(val) };
  if (t === 'function') return { kind: 'primitive', type: 'string', value: '[fn ' + (val.name || 'anon') + ']' };
  if (t !== 'object') return { kind: 'primitive', type: 'string', value: String(val) };

  const id = getObjId(val);
  if (seen.has(id) || heap[id]) {
    return { kind: 'ref', id };
  }
  seen.add(id);

  if (Array.isArray(val)) {
    const elements = [];
    heap[id] = { id, typeName: 'Array', shape: 'array', elements };
    for (let i = 0; i < Math.min(val.length, 200); i++) {
      elements.push(serializeVal(val[i], heap, seen, depth + 1));
    }
    return { kind: 'ref', id };
  }

  if (val instanceof Map) {
    const entries = [];
    heap[id] = { id, typeName: 'Map', shape: 'map', entries };
    let count = 0;
    for (const [k, v] of val.entries()) {
      if (count++ >= 200) break;
      entries.push({
        key: serializeVal(k, heap, seen, depth + 1),
        value: serializeVal(v, heap, seen, depth + 1)
      });
    }
    return { kind: 'ref', id };
  }

  if (val instanceof Set) {
    const elements = [];
    heap[id] = { id, typeName: 'Set', shape: 'set', elements };
    let count = 0;
    for (const item of val.values()) {
      if (count++ >= 200) break;
      elements.push(serializeVal(item, heap, seen, depth + 1));
    }
    return { kind: 'ref', id };
  }

  const fields = {};
  const typeName = (val.constructor && val.constructor.name) ? val.constructor.name : 'Object';
  heap[id] = { id, typeName, shape: 'struct', fields };
  for (const key of Object.keys(val)) {
    fields[key] = serializeVal(val[key], heap, seen, depth + 1);
  }
  return { kind: 'ref', id };
}

function recordStep(line, event, getLocals, errorInfo) {
  if (steps.length >= MAX_STEPS) {
    truncatedReason = 'step_limit';
    throw new StepLimitError('Step limit reached');
  }
  const top = callStack[callStack.length - 1];
  if (top) {
    top.line = line;
    if (getLocals) top.getLocals = getLocals;
  }

  const heap = {};
  const seen = new Set();
  const stack = callStack.map((f, idx) => {
    let rawLocals = {};
    try { rawLocals = f.getLocals ? f.getLocals() : {}; } catch {}
    const locals = {};
    for (const [k, v] of Object.entries(rawLocals)) {
      if (v === __CS_UNINIT) continue;
      locals[k] = serializeVal(v, heap, seen, 0);
    }
    return {
      frameId: f.fnName + ':' + idx,
      fnName: f.fnName,
      line: f.line,
      locals
    };
  });

  const step = {
    index: steps.length,
    line,
    event,
    stack,
    heap,
    stdout: stdoutBuf
  };
  if (errorInfo) step.error = errorInfo;
  steps.push(step);
}

function __cs_step(line, event, getLocals) {
  recordStep(line, event, getLocals);
}

function __cs_enter(fnName, line, getLocals) {
  callStack.push({ fnName, line, getLocals });
  recordStep(line, 'call', getLocals);
}

function __cs_exit(line, getLocals) {
  recordStep(line, 'return', getLocals);
  if (callStack.length > 1) callStack.pop();
}

const stdinLines = (workerData.stdin || '').split(/\\r?\\n/);
let stdinCursor = 0;

const customConsole = {
  log: (...args) => {
    stdoutBuf += args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ') + '\\n';
  },
  warn: (...args) => {
    stdoutBuf += args.map(String).join(' ') + '\\n';
  },
  error: (...args) => {
    stdoutBuf += args.map(String).join(' ') + '\\n';
  }
};

function readLine() {
  if (stdinCursor < stdinLines.length) return stdinLines[stdinCursor++];
  return '';
}

try {
  const fn = new Function(
    '__cs_step',
    '__cs_enter',
    '__cs_exit',
    '__CS_UNINIT',
    'console',
    'readLine',
    workerData.instrumentedCode
  );
  fn(__cs_step, __cs_enter, __cs_exit, __CS_UNINIT, customConsole, readLine);
} catch (err) {
  if (!(err instanceof StepLimitError)) {
    const lastLine = steps.length > 0 ? steps[steps.length - 1].line : 1;
    recordStep(lastLine, 'error', () => ({}), {
      message: err && err.message ? String(err.message) : String(err),
      line: lastLine
    });
  }
}

parentPort.postMessage({
  schemaVersion: 1,
  language: 'javascript',
  steps,
  truncatedReason
});
`;

export async function runJsTrace(request: TraceRequest): Promise<ExecutionTrace> {
  let instrumentedCode = '';
  try {
    instrumentedCode = instrumentJavaScript(request.code);
  } catch (err: unknown) {
    const e = err as { message?: string };
    return {
      schemaVersion: 1,
      language: 'javascript',
      steps: [],
      compileError: e.message || 'JavaScript syntax error'
    };
  }

  const maxSteps = request.maxSteps ?? 1200;
  const timeoutMs = request.timeoutMs ?? 6000;

  return new Promise<ExecutionTrace>((resolve) => {
    const worker = new Worker(WORKER_BOOTSTRAP, {
      eval: true,
      workerData: {
        instrumentedCode,
        stdin: request.stdin ?? '',
        maxSteps
      }
    });

    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        worker.terminate().catch(() => undefined);
        resolve({
          schemaVersion: 1,
          language: 'javascript',
          steps: [],
          truncatedReason: 'timeout',
          compileError: 'JavaScript execution timed out (possible infinite loop).'
        });
      }
    }, timeoutMs);

    worker.on('message', (trace: ExecutionTrace) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(trace);
      }
    });

    worker.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({
          schemaVersion: 1,
          language: 'javascript',
          steps: [],
          compileError: err.message
        });
      }
    });

    worker.on('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({
          schemaVersion: 1,
          language: 'javascript',
          steps: [],
          compileError: `Worker exited unexpectedly with code ${code}`
        });
      }
    });
  });
}
