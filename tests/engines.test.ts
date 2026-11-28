import { describe, expect, it } from 'vitest';
import type { TraceStep } from '../src/shared/traceSchema';
import { computeStepDiff } from '../src/engine/diffEngine';
import { classifyStructShape, detectLenses, parseSpecDirectives } from '../src/engine/lensRegistry';
import { layoutChainGraph } from '../src/engine/layout/chainLayout';
import { layoutTreeGraph } from '../src/engine/layout/treeLayout';

describe('Diff, Layout, and Lens Engines', () => {
  it('detects array swap mutations and link establishment', () => {
    const s0: TraceStep = {
      index: 0,
      line: 1,
      event: 'step',
      stdout: '',
      stack: [{ frameId: 'main:0', fnName: 'main', line: 1, locals: { arr: { kind: 'ref', id: 'a1' } } }],
      heap: {
        a1: {
          id: 'a1',
          typeName: 'Array',
          shape: 'array',
          elements: [
            { kind: 'primitive', type: 'int', value: 5 },
            { kind: 'primitive', type: 'int', value: 2 }
          ]
        },
        n1: { id: 'n1', typeName: 'Node', shape: 'struct', fields: { next: { kind: 'null' } } },
        n2: { id: 'n2', typeName: 'Node', shape: 'struct', fields: { next: { kind: 'null' } } }
      }
    };
    const s1: TraceStep = {
      ...s0,
      index: 1,
      heap: {
        a1: {
          id: 'a1',
          typeName: 'Array',
          shape: 'array',
          elements: [
            { kind: 'primitive', type: 'int', value: 2 },
            { kind: 'primitive', type: 'int', value: 5 }
          ]
        },
        n1: { id: 'n1', typeName: 'Node', shape: 'struct', fields: { next: { kind: 'ref', id: 'n2' } } },
        n2: { id: 'n2', typeName: 'Node', shape: 'struct', fields: { next: { kind: 'null' } } }
      }
    };

    const diff = computeStepDiff(s0, s1);
    expect(diff.swaps).toHaveLength(1);
    expect(diff.swaps[0]).toEqual({ objId: 'a1', indexA: 0, indexB: 1 });
    expect(diff.mutatedFields).toHaveLength(1);
    expect(diff.mutatedFields[0].isLinkEstablished).toBe(true);
  });

  it('classifies chain vs tree topology and lays out staged unlinked nodes', () => {
    const chainStep: TraceStep = {
      index: 0,
      line: 1,
      event: 'step',
      stdout: '',
      stack: [
        {
          frameId: 'main:0',
          fnName: 'main',
          line: 1,
          locals: {
            head: { kind: 'ref', id: 'n1' },
            newNode: { kind: 'ref', id: 'n3' }
          }
        }
      ],
      heap: {
        n1: { id: 'n1', typeName: 'Node', shape: 'struct', fields: { data: { kind: 'primitive', type: 'int', value: 10 }, next: { kind: 'ref', id: 'n2' } } },
        n2: { id: 'n2', typeName: 'Node', shape: 'struct', fields: { data: { kind: 'primitive', type: 'int', value: 40 }, next: { kind: 'null' } } },
        n3: { id: 'n3', typeName: 'Node', shape: 'struct', fields: { data: { kind: 'primitive', type: 'int', value: 30 }, next: { kind: 'null' } } }
      }
    };

    expect(classifyStructShape(chainStep.heap)).toBe('chain');
    const chainLayout = layoutChainGraph(chainStep);
    const n3Pos = chainLayout.nodes.find((n) => n.id === 'n3');
    const n1Pos = chainLayout.nodes.find((n) => n.id === 'n1');
    expect(n3Pos?.isStaged).toBe(true);
    expect(n1Pos?.isStaged).toBe(false);

    const treeStep: TraceStep = {
      index: 0,
      line: 1,
      event: 'step',
      stdout: '',
      stack: [{ frameId: 'main:0', fnName: 'main', line: 1, locals: { root: { kind: 'ref', id: 't1' } } }],
      heap: {
        t1: {
          id: 't1',
          typeName: 'TreeNode',
          shape: 'struct',
          fields: { val: { kind: 'primitive', type: 'int', value: 50 }, left: { kind: 'ref', id: 't2' }, right: { kind: 'null' } }
        },
        t2: {
          id: 't2',
          typeName: 'TreeNode',
          shape: 'struct',
          fields: { val: { kind: 'primitive', type: 'int', value: 30 }, left: { kind: 'null' }, right: { kind: 'null' } }
        }
      }
    };

    expect(classifyStructShape(treeStep.heap)).toBe('tree');
    const treeLayout = layoutTreeGraph(treeStep);
    expect(treeLayout.nodes).toHaveLength(2);
    expect(treeLayout.edges.some((e) => e.toId === 't2')).toBe(true);
  });

  it('parses optional @spec directives', () => {
    const dirs = parseSpecDirectives('// @spec bars\nconst arr = [1, 2];');
    expect(dirs.preferredLens).toBe('sequence');
    expect(dirs.sequenceStyle).toBe('bars');

    const lenses = detectLenses(undefined, [], dirs);
    expect(lenses[0].id).toBe('sequence');
  });
});
