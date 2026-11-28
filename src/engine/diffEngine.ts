import type { HeapObject, TraceStep, ValueRef } from '../shared/traceSchema';

export interface FieldMutation {
  objId: string;
  field: string;
  oldVal?: ValueRef;
  newVal?: ValueRef;
  isLinkEstablished: boolean;
  isLinkBroken: boolean;
}

export interface ArrayIndexMutation {
  objId: string;
  index: number;
  oldVal?: ValueRef;
  newVal?: ValueRef;
}

export interface SwapMutation {
  objId: string;
  indexA: number;
  indexB: number;
}

export interface PointerMove {
  frameId: string;
  varName: string;
  oldId: string | null;
  newId: string | null;
}

export interface StepDiff {
  createdObjectIds: Set<string>;
  removedObjectIds: Set<string>;
  mutatedFields: FieldMutation[];
  mutatedArrayIndices: ArrayIndexMutation[];
  swaps: SwapMutation[];
  movedPointers: PointerMove[];
  stdoutDelta: string;
}

export function valuesEqual(a: ValueRef | undefined, b: ValueRef | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'ref' && b.kind === 'ref') return a.id === b.id;
  if (a.kind === 'primitive' && b.kind === 'primitive') {
    return a.type === b.type && a.value === b.value;
  }
  return true;
}

export function formatValueShort(v: ValueRef | undefined): string {
  if (!v) return '—';
  switch (v.kind) {
    case 'null':
      return 'null';
    case 'uninitialized':
      return 'uninit';
    case 'ref':
      return `@${v.id}`;
    case 'primitive':
      if (v.type === 'string') return `"${v.value}"`;
      if (v.type === 'char') return `'${v.value}'`;
      return String(v.value);
  }
}

function diffStructFields(
  prevObj: HeapObject,
  currObj: HeapObject,
  mutatedFields: FieldMutation[]
): void {
  const prevFields = prevObj.fields ?? {};
  const currFields = currObj.fields ?? {};
  const allKeys = new Set([...Object.keys(prevFields), ...Object.keys(currFields)]);

  for (const field of allKeys) {
    const oldVal = prevFields[field];
    const newVal = currFields[field];
    if (!valuesEqual(oldVal, newVal)) {
      const wasRef = oldVal?.kind === 'ref';
      const isRef = newVal?.kind === 'ref';
      mutatedFields.push({
        objId: currObj.id,
        field,
        oldVal,
        newVal,
        isLinkEstablished: isRef && (!wasRef || (oldVal?.kind === 'ref' && newVal?.kind === 'ref' && oldVal.id !== newVal.id)),
        isLinkBroken: wasRef && !isRef
      });
    }
  }
}

function diffArrayElements(
  prevObj: HeapObject,
  currObj: HeapObject,
  mutatedArrayIndices: ArrayIndexMutation[],
  swaps: SwapMutation[]
): void {
  const prevEls = prevObj.elements ?? [];
  const currEls = currObj.elements ?? [];
  const maxLen = Math.max(prevEls.length, currEls.length);
  const changedIndices: number[] = [];

  for (let i = 0; i < maxLen; i++) {
    const oldVal = prevEls[i];
    const newVal = currEls[i];
    if (!valuesEqual(oldVal, newVal)) {
      changedIndices.push(i);
      mutatedArrayIndices.push({
        objId: currObj.id,
        index: i,
        oldVal,
        newVal
      });
    }
  }

  // Detect pure pairwise swap (e.g. sorting step)
  if (changedIndices.length === 2) {
    const [a, b] = changedIndices;
    if (
      a < prevEls.length &&
      b < prevEls.length &&
      a < currEls.length &&
      b < currEls.length &&
      valuesEqual(prevEls[a], currEls[b]) &&
      valuesEqual(prevEls[b], currEls[a])
    ) {
      swaps.push({ objId: currObj.id, indexA: a, indexB: b });
    }
  }
}

export function computeStepDiff(prev: TraceStep | undefined, curr: TraceStep | undefined): StepDiff {
  const createdObjectIds = new Set<string>();
  const removedObjectIds = new Set<string>();
  const mutatedFields: FieldMutation[] = [];
  const mutatedArrayIndices: ArrayIndexMutation[] = [];
  const swaps: SwapMutation[] = [];
  const movedPointers: PointerMove[] = [];

  if (!curr) {
    return {
      createdObjectIds,
      removedObjectIds,
      mutatedFields,
      mutatedArrayIndices,
      swaps,
      movedPointers,
      stdoutDelta: ''
    };
  }

  if (!prev) {
    for (const id of Object.keys(curr.heap)) {
      createdObjectIds.add(id);
    }
    return {
      createdObjectIds,
      removedObjectIds,
      mutatedFields,
      mutatedArrayIndices,
      swaps,
      movedPointers,
      stdoutDelta: curr.stdout
    };
  }

  for (const id of Object.keys(curr.heap)) {
    if (!prev.heap[id]) {
      createdObjectIds.add(id);
    } else {
      const pObj = prev.heap[id];
      const cObj = curr.heap[id];
      if (cObj.shape === 'struct' && pObj.shape === 'struct') {
        diffStructFields(pObj, cObj, mutatedFields);
      } else if (cObj.shape === 'array' && pObj.shape === 'array') {
        diffArrayElements(pObj, cObj, mutatedArrayIndices, swaps);
      }
    }
  }

  for (const id of Object.keys(prev.heap)) {
    if (!curr.heap[id]) {
      removedObjectIds.add(id);
    }
  }

  // Compare stack pointers
  const prevFrames = new Map(prev.stack.map((f) => [f.frameId, f]));
  for (const frame of curr.stack) {
    const pf = prevFrames.get(frame.frameId);
    for (const [varName, val] of Object.entries(frame.locals)) {
      const prevVal = pf?.locals[varName];
      const oldId = prevVal?.kind === 'ref' ? prevVal.id : null;
      const newId = val.kind === 'ref' ? val.id : null;
      if (oldId !== newId) {
        movedPointers.push({
          frameId: frame.frameId,
          varName,
          oldId,
          newId
        });
      }
    }
  }

  const stdoutDelta = curr.stdout.startsWith(prev.stdout)
    ? curr.stdout.slice(prev.stdout.length)
    : curr.stdout;

  return {
    createdObjectIds,
    removedObjectIds,
    mutatedFields,
    mutatedArrayIndices,
    swaps,
    movedPointers,
    stdoutDelta
  };
}
