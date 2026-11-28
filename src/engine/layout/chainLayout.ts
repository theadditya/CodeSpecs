import type { HeapObject, TraceStep } from '../../shared/traceSchema';

export interface PositionedNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isStaged: boolean; // True when newly allocated or detached from main chain
}

export interface NodeEdge {
  id: string;
  fromId: string;
  fromField: string;
  toId: string | null; // null represents explicit NULL terminator
  isBackEdge?: boolean;
  isDouble?: boolean;
}

export interface PointerBadge {
  name: string;
  targetId: string;
  frameName: string;
  colorIndex: number;
}

export interface GraphLayoutResult {
  nodes: PositionedNode[];
  edges: NodeEdge[];
  pointers: PointerBadge[];
  width: number;
  height: number;
}

const NODE_W = 148;
const NODE_H = 68;
const CHAIN_GAP_X = 76;
const CHAIN_GAP_Y = 120;

export function collectPointerBadges(step: TraceStep): PointerBadge[] {
  const badges: PointerBadge[] = [];
  let colorIdx = 0;
  for (const frame of step.stack) {
    for (const [varName, val] of Object.entries(frame.locals)) {
      if (val.kind === 'ref' && step.heap[val.id]?.shape === 'struct') {
        badges.push({
          name: varName,
          targetId: val.id,
          frameName: frame.fnName,
          colorIndex: colorIdx++
        });
      }
    }
  }
  return badges;
}

function getStructEdges(obj: HeapObject, heap: Record<string, HeapObject>): Array<{ field: string; targetId: string | null }> {
  const out: Array<{ field: string; targetId: string | null }> = [];
  for (const [field, val] of Object.entries(obj.fields ?? {})) {
    if (val.kind === 'ref' && heap[val.id]) {
      out.push({ field, targetId: val.id });
    } else if (val.kind === 'null') {
      // Only show explicit NULL cap for pointer-looking fields
      const fl = field.toLowerCase();
      if (fl === 'next' || fl === 'prev' || fl === 'left' || fl === 'right' || fl === 'head' || fl === 'tail' || fl === 'parent' || fl === 'random') {
        out.push({ field, targetId: null });
      }
    }
  }
  return out;
}

export function layoutChainGraph(step: TraceStep): GraphLayoutResult {
  const structs = Object.values(step.heap).filter((o) => o.shape === 'struct');
  const pointers = collectPointerBadges(step);

  // Build adjacency via forward pointer ('next', or first ref field)
  const inDegree = new Map<string, number>();
  for (const s of structs) inDegree.set(s.id, 0);

  const forwardTarget = new Map<string, string | null>();
  for (const s of structs) {
    const fields = s.fields ?? {};
    const nextField = fields.next ?? fields.Next ?? fields.link;
    if (nextField?.kind === 'ref' && step.heap[nextField.id]) {
      forwardTarget.set(s.id, nextField.id);
      inDegree.set(nextField.id, (inDegree.get(nextField.id) ?? 0) + 1);
    } else {
      forwardTarget.set(s.id, null);
    }
  }

  // Order roots: prefer 'head'/'root'/'front' pointer first, then nodes with inDegree 0
  const priorityRoots: string[] = [];
  for (const p of pointers) {
    const pl = p.name.toLowerCase();
    if ((pl === 'head' || pl === 'front' || pl === 'root' || pl === 'list') && !priorityRoots.includes(p.targetId)) {
      priorityRoots.push(p.targetId);
    }
  }
  for (const s of structs) {
    if ((inDegree.get(s.id) ?? 0) === 0 && !priorityRoots.includes(s.id)) {
      priorityRoots.push(s.id);
    }
  }
  for (const s of structs) {
    if (!priorityRoots.includes(s.id)) priorityRoots.push(s.id);
  }

  const visited = new Set<string>();
  const chains: string[][] = [];

  for (const root of priorityRoots) {
    if (visited.has(root)) continue;
    const chain: string[] = [];
    let cur: string | null = root;
    while (cur && !visited.has(cur) && step.heap[cur]?.shape === 'struct') {
      visited.add(cur);
      chain.push(cur);
      cur = forwardTarget.get(cur) ?? null;
    }
    if (chain.length > 0) chains.push(chain);
  }

  // Separate main chain (longest or containing 'head') vs staged/newly allocated isolated nodes
  let mainChainIdx = 0;
  for (let i = 0; i < chains.length; i++) {
    const hasHead = chains[i].some((id) =>
      pointers.some((p) => p.targetId === id && p.name.toLowerCase() === 'head')
    );
    if (hasHead || chains[i].length > chains[mainChainIdx].length) {
      mainChainIdx = i;
      if (hasHead) break;
    }
  }

  const nodes: PositionedNode[] = [];
  const posMap = new Map<string, { x: number; y: number }>();

  const stagedChains = chains.filter((_, idx) => idx !== mainChainIdx);
  const mainChain = chains[mainChainIdx] ?? [];

  // Place staged singletons/auxiliary chains neatly in top staging row
  const startX = 64;
  const mainY = stagedChains.length > 0 ? 196 : 96;

  let stageX = startX;
  for (const sc of stagedChains) {
    for (const id of sc) {
      const p = { x: stageX, y: 56 };
      posMap.set(id, p);
      nodes.push({ id, x: p.x, y: p.y, width: NODE_W, height: NODE_H, isStaged: true });
      stageX += NODE_W + CHAIN_GAP_X;
    }
    stageX += 40;
  }

  // Place main chain horizontally
  mainChain.forEach((id, col) => {
    const p = { x: startX + col * (NODE_W + CHAIN_GAP_X), y: mainY };
    posMap.set(id, p);
    nodes.push({ id, x: p.x, y: p.y, width: NODE_W, height: NODE_H, isStaged: false });
  });

  // Collect all edges
  const edges: NodeEdge[] = [];
  for (const s of structs) {
    for (const e of getStructEdges(s, step.heap)) {
      const fromPos = posMap.get(s.id);
      const toPos = e.targetId ? posMap.get(e.targetId) : null;
      const isBackEdge = Boolean(
        fromPos &&
          toPos &&
          ((e.field.toLowerCase() === 'next' && toPos.x <= fromPos.x) ||
            e.field.toLowerCase() === 'prev' ||
            e.field.toLowerCase() === 'random')
      );
      edges.push({
        id: `${s.id}.${e.field}`,
        fromId: s.id,
        fromField: e.field,
        toId: e.targetId,
        isBackEdge,
        isDouble: e.field.toLowerCase() === 'prev'
      });
    }
  }

  const maxX = Math.max(640, ...nodes.map((n) => n.x + n.width + 120));
  const maxY = Math.max(340, ...nodes.map((n) => n.y + n.height + CHAIN_GAP_Y));

  return { nodes, edges, pointers, width: maxX, height: maxY };
}
