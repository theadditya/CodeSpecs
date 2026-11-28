import type { HeapObject, TraceStep, ValueRef } from '../shared/traceSchema';

export type LensId =
  | 'pointer-graph'
  | 'sequence'
  | 'matrix'
  | 'container'
  | 'key-value'
  | 'recursion-tree';

export type GraphSubMode = 'chain' | 'tree' | 'graph';

export interface SpecDirectives {
  preferredLens?: LensId;
  graphMode?: GraphSubMode;
  sequenceStyle?: 'cells' | 'bars';
}

export interface LensDetection {
  id: LensId;
  label: string;
  confidence: number; // 0..100
  reason: string;
}

const CHAIN_PTR_FIELDS = new Set(['next', 'prev', 'previous', 'tail', 'head', 'random', 'sibling']);
const TREE_PTR_FIELDS = new Set(['left', 'right', 'children', 'child', 'kids', 'tries', 'l', 'r']);
const GRAPH_PTR_FIELDS = new Set(['neighbors', 'adj', 'edges', 'parent', 'targets']);

export function parseSpecDirectives(code: string): SpecDirectives {
  const directives: SpecDirectives = {};
  const lines = code.split('\n').slice(0, 25);
  for (const line of lines) {
    const m = line.match(/@spec\s+([^\n]+)/i);
    if (!m) continue;
    const tokens = m[1].toLowerCase().split(/\s+/);
    for (const tok of tokens) {
      if (tok === 'chain' || tok === 'list' || tok === 'linkedlist') {
        directives.preferredLens = 'pointer-graph';
        directives.graphMode = 'chain';
      } else if (tok === 'tree' || tok === 'bst' || tok === 'trie') {
        directives.preferredLens = 'pointer-graph';
        directives.graphMode = 'tree';
      } else if (tok === 'graph' || tok === 'dag') {
        directives.preferredLens = 'pointer-graph';
        directives.graphMode = 'graph';
      } else if (tok === 'bars' || tok === 'sort') {
        directives.preferredLens = 'sequence';
        directives.sequenceStyle = 'bars';
      } else if (tok === 'array' || tok === 'cells') {
        directives.preferredLens = 'sequence';
        directives.sequenceStyle = 'cells';
      } else if (tok === 'matrix' || tok === 'grid' || tok === 'dp') {
        directives.preferredLens = 'matrix';
      } else if (tok === 'stack' || tok === 'queue' || tok === 'heap') {
        directives.preferredLens = 'container';
      } else if (tok === 'map' || tok === 'dict' || tok === 'kv') {
        directives.preferredLens = 'key-value';
      } else if (tok === 'recursion' || tok === 'calls') {
        directives.preferredLens = 'recursion-tree';
      }
    }
  }
  return directives;
}

export function classifyStructShape(heap: Record<string, HeapObject>): GraphSubMode {
  const structs = Object.values(heap).filter((o) => o.shape === 'struct');
  let treeScore = 0;
  let chainScore = 0;
  let graphScore = 0;

  for (const obj of structs) {
    const fields = obj.fields ?? {};
    for (const [k, v] of Object.entries(fields)) {
      const kl = k.toLowerCase();
      if (TREE_PTR_FIELDS.has(kl)) treeScore += 2;
      if (CHAIN_PTR_FIELDS.has(kl)) chainScore += 2;
      if (GRAPH_PTR_FIELDS.has(kl)) graphScore += 2;

      if (v.kind === 'ref' && heap[v.id]?.shape === 'array') {
        const arr = heap[v.id];
        if ((arr.elements ?? []).some((e) => e.kind === 'ref')) {
          if (TREE_PTR_FIELDS.has(kl)) treeScore += 2;
          else graphScore += 2;
        }
      }
    }
  }

  // Adjacency list map or array-of-arrays (e.g. adj = [[1,2],[0,2]])
  for (const obj of Object.values(heap)) {
    if (obj.shape === 'map' && (obj.entries ?? []).some((e) => e.value.kind === 'ref' && heap[e.value.id]?.shape === 'array')) {
      graphScore += 3;
    }
  }

  if (treeScore >= chainScore && treeScore >= graphScore && treeScore > 0) return 'tree';
  if (graphScore > chainScore && graphScore > 0) return 'graph';
  if (chainScore > 0) return 'chain';
  return 'graph';
}

export function is2DArray(obj: HeapObject, heap: Record<string, HeapObject>): boolean {
  if (obj.shape !== 'array' || !obj.elements || obj.elements.length === 0) return false;
  return obj.elements.every((el) => el.kind === 'ref' && heap[el.id]?.shape === 'array');
}

export function isContainerTyped(obj: HeapObject): boolean {
  const t = obj.typeName.toLowerCase();
  return t.includes('stack') || t.includes('queue') || t.includes('deque') || t.includes('heap');
}

export function detectLenses(
  step: TraceStep | undefined,
  allSteps: TraceStep[],
  directives?: SpecDirectives
): LensDetection[] {
  const results: LensDetection[] = [];
  if (!step) {
    const defaults: LensDetection[] = [
      { id: 'pointer-graph', label: 'Pointer Graph', confidence: 50, reason: 'Default memory graph' },
      { id: 'sequence', label: 'Sequence', confidence: 20, reason: 'Linear memory' }
    ];
    if (directives?.preferredLens) {
      const match = defaults.find((d) => d.id === directives.preferredLens);
      if (match) match.confidence = 100;
      else defaults.unshift({ id: directives.preferredLens, label: directives.preferredLens, confidence: 100, reason: '@spec directive' });
    }
    return defaults.sort((a, b) => b.confidence - a.confidence);
  }

  const heapObjs = Object.values(step.heap);
  const structs = heapObjs.filter((o) => o.shape === 'struct');
  const arrays = heapObjs.filter((o) => o.shape === 'array');
  const mapsOrSets = heapObjs.filter((o) => o.shape === 'map' || o.shape === 'set');

  // 1. Pointer Graph (structs with refs or any struct on heap)
  const hasPointerFields = structs.some((s) =>
    Object.values(s.fields ?? {}).some((v) => v.kind === 'ref' || v.kind === 'null')
  );
  const hasRefArrays = arrays.some((a) => (a.elements ?? []).some((e) => e.kind === 'ref'));
  if (structs.length > 0 || hasRefArrays) {
    const subMode = classifyStructShape(step.heap);
    const boost = hasPointerFields ? 95 : 70;
    results.push({
      id: 'pointer-graph',
      label: subMode === 'chain' ? 'Linked Nodes' : subMode === 'tree' ? 'Tree Graph' : 'Pointer Graph',
      confidence: boost,
      reason: `${structs.length} heap node(s)`
    });
  }

  // 2. Matrix (2D arrays)
  const matrices = arrays.filter((a) => is2DArray(a, step.heap));
  if (matrices.length > 0) {
    results.push({
      id: 'matrix',
      label: 'Matrix / Grid',
      confidence: 92,
      reason: `${matrices.length} 2D array(s)`
    });
  }

  // 3. Container (Stack / Queue / Deque / Heap)
  const containers = arrays.filter((a) => isContainerTyped(a));
  if (containers.length > 0) {
    results.push({
      id: 'container',
      label: 'Stack / Queue',
      confidence: 88,
      reason: `${containers.length} STL/typed container(s)`
    });
  }

  // 4. Sequence (1D arrays / strings)
  const oneDArrays = arrays.filter((a) => !is2DArray(a, step.heap));
  if (oneDArrays.length > 0) {
    results.push({
      id: 'sequence',
      label: 'Sequence',
      confidence: matrices.length > 0 ? 60 : 86,
      reason: `${oneDArrays.length} array(s)`
    });
  }

  // 5. Key-Value (Maps / Sets)
  if (mapsOrSets.length > 0) {
    results.push({
      id: 'key-value',
      label: 'Key-Value / Set',
      confidence: 82,
      reason: `${mapsOrSets.length} map/set(s)`
    });
  }

  // 6. Recursion Tree (multiple call frames across trace)
  const maxDepth = allSteps.reduce((m, s) => Math.max(m, s.stack.length), 0);
  if (maxDepth >= 2) {
    results.push({
      id: 'recursion-tree',
      label: 'Call Tree',
      confidence: structs.length === 0 && oneDArrays.length === 0 && matrices.length === 0 ? 90 : 58,
      reason: `Max stack depth ${maxDepth}`
    });
  }

  // Fallback so canvas always has lenses
  if (results.length === 0) {
    results.push({
      id: 'pointer-graph',
      label: 'Pointer Graph',
      confidence: 30,
      reason: 'Ready'
    });
  }

  if (directives?.preferredLens) {
    const match = results.find((r) => r.id === directives.preferredLens);
    if (match) match.confidence = 100;
    else results.unshift({ id: directives.preferredLens, label: directives.preferredLens, confidence: 100, reason: '@spec directive' });
  }

  return results.sort((a, b) => b.confidence - a.confidence);
}

export function getScalarSummary(obj: HeapObject): Array<{ key: string; value: ValueRef }> {
  const out: Array<{ key: string; value: ValueRef }> = [];
  for (const [k, v] of Object.entries(obj.fields ?? {})) {
    if (v.kind !== 'ref') {
      out.push({ key: k, value: v });
    }
  }
  return out;
}
