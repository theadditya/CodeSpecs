import React from 'react';
import type { TraceStep } from '../../../shared/traceSchema';
import { formatValueShort } from '../../../engine/diffEngine';

interface Props {
  steps: TraceStep[];
  currentStepIdx: number;
}

interface CallNode {
  id: string;
  fnName: string;
  argsLabel: string;
  children: CallNode[];
  active: boolean;
  completed: boolean;
  x?: number;
  y?: number;
}

export const RecursionTreeLens: React.FC<Props> = ({ steps, currentStepIdx }) => {
  if (steps.length === 0) return null;

  // Build call tree up to currentStepIdx by tracking stack depth transitions
  const root: CallNode = {
    id: 'root:0',
    fnName: '__main__',
    argsLabel: '',
    children: [],
    active: false,
    completed: false
  };

  const stackPath: CallNode[] = [root];
  let seq = 1;

  for (let i = 0; i <= currentStepIdx; i++) {
    const s = steps[i];
    const targetDepth = Math.max(1, s.stack.length);

    while (stackPath.length < targetDepth) {
      const f = s.stack[stackPath.length];
      const argPairs = Object.entries(f?.locals ?? {})
        .slice(0, 3)
        .map(([k, v]) => `${k}=${formatValueShort(v)}`)
        .join(', ');
      const node: CallNode = {
        id: `call:${seq++}`,
        fnName: f?.fnName ?? 'fn',
        argsLabel: argPairs,
        children: [],
        active: false,
        completed: false
      };
      stackPath[stackPath.length - 1].children.push(node);
      stackPath.push(node);
    }

    while (stackPath.length > targetDepth) {
      const popped = stackPath.pop()!;
      popped.completed = true;
    }
  }

  for (const activeNode of stackPath) activeNode.active = true;

  // Simple tidy layout
  const allNodes: CallNode[] = [];
  const allEdges: Array<{ from: CallNode; to: CallNode }> = [];
  const NODE_W = 136;
  const NODE_H = 44;

  function measure(n: CallNode): number {
    if (n.children.length === 0) return NODE_W;
    const sum = n.children.reduce((acc, c) => acc + measure(c), 0);
    return Math.max(NODE_W, sum + 24 * Math.max(0, n.children.length - 1));
  }

  function place(n: CallNode, left: number, top: number, avail: number) {
    n.x = left + avail / 2 - NODE_W / 2;
    n.y = top;
    allNodes.push(n);
    if (n.children.length === 0) return;
    const widths = n.children.map(measure);
    const total = widths.reduce((a, b) => a + b, 0) + 24 * (n.children.length - 1);
    let cursor = left + (avail - total) / 2;
    n.children.forEach((c, idx) => {
      allEdges.push({ from: n, to: c });
      place(c, cursor, top + 84, widths[idx]);
      cursor += widths[idx] + 24;
    });
  }

  const displayRoot = root.children.length === 1 ? root.children[0] : root;
  const totalW = Math.max(540, measure(displayRoot) + 80);
  place(displayRoot, 40, 36, totalW - 80);
  const totalH = Math.max(320, ...allNodes.map((n) => (n.y ?? 0) + NODE_H + 60));

  return (
    <svg width={totalW} height={totalH} style={{ display: 'block' }}>
      {allEdges.map((e, i) => (
        <path
          key={i}
          d={`M ${(e.from.x ?? 0) + NODE_W / 2} ${(e.from.y ?? 0) + NODE_H} L ${(e.to.x ?? 0) + NODE_W / 2} ${e.to.y ?? 0}`}
          stroke={e.to.active ? '#3B82F6' : '#323946'}
          strokeWidth={e.to.active ? 1.8 : 1.2}
          fill="none"
        />
      ))}
      {allNodes.map((n) => {
        const border = n.active ? '#3B82F6' : n.completed ? '#10B981' : '#2D3442';
        return (
          <g key={n.id} transform={`translate(${n.x ?? 0}, ${n.y ?? 0})`}>
            <rect
              width={NODE_W}
              height={NODE_H}
              rx={5}
              fill="#13161B"
              stroke={border}
              strokeWidth={n.active ? 1.8 : 1.2}
            />
            <text x={8} y={17} fill="#E6EDF3" fontSize="11" fontWeight="600" fontFamily="var(--font-mono)">
              {n.fnName}
            </text>
            <text x={8} y={33} fill="#8B949E" fontSize="10" fontFamily="var(--font-mono)">
              ({n.argsLabel.slice(0, 18)})
            </text>
          </g>
        );
      })}
    </svg>
  );
};
