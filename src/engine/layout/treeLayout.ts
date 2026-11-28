import type { TraceStep } from '../../shared/traceSchema';
import { collectPointerBadges, type GraphLayoutResult, type NodeEdge, type PositionedNode } from './chainLayout';

const NODE_W = 112;
const NODE_H = 56;
const H_SPACING = 36;
const V_SPACING = 94;

export function layoutTreeGraph(step: TraceStep): GraphLayoutResult {
  const structs = Object.values(step.heap).filter((o) => o.shape === 'struct');
  const pointers = collectPointerBadges(step);

  const childrenMap = new Map<string, Array<{ field: string; id: string }>>();
  const nullFieldsMap = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const s of structs) {
    inDegree.set(s.id, 0);
    childrenMap.set(s.id, []);
    nullFieldsMap.set(s.id, []);
  }

  for (const s of structs) {
    const fields = s.fields ?? {};
    const orderedKeys = Object.keys(fields).sort((a, b) => {
      if (a.toLowerCase() === 'left') return -1;
      if (b.toLowerCase() === 'left') return 1;
      if (a.toLowerCase() === 'right') return -1;
      if (b.toLowerCase() === 'right') return 1;
      return a.localeCompare(b);
    });

    for (const k of orderedKeys) {
      if (k.toLowerCase() === 'parent') continue;
      const val = fields[k];
      if (val.kind === 'ref' && step.heap[val.id]) {
        const target = step.heap[val.id];
        if (target.shape === 'struct') {
          childrenMap.get(s.id)!.push({ field: k, id: val.id });
          inDegree.set(val.id, (inDegree.get(val.id) ?? 0) + 1);
        } else if (target.shape === 'array') {
          (target.elements ?? []).forEach((el, idx) => {
            if (el.kind === 'ref' && step.heap[el.id]?.shape === 'struct') {
              childrenMap.get(s.id)!.push({ field: `${k}[${idx}]`, id: el.id });
              inDegree.set(el.id, (inDegree.get(el.id) ?? 0) + 1);
            }
          });
        }
      } else if (val.kind === 'null' && (k.toLowerCase() === 'left' || k.toLowerCase() === 'right')) {
        nullFieldsMap.get(s.id)!.push(k);
      }
    }
  }

  // Find root(s)
  const roots: string[] = [];
  for (const p of pointers) {
    const pl = p.name.toLowerCase();
    if ((pl === 'root' || pl === 'tree' || pl === 'head') && !roots.includes(p.targetId)) {
      roots.push(p.targetId);
    }
  }
  for (const s of structs) {
    if ((inDegree.get(s.id) ?? 0) === 0 && !roots.includes(s.id)) {
      roots.push(s.id);
    }
  }
  if (roots.length === 0 && structs.length > 0) roots.push(structs[0].id);

  // Simple tidy subtree width layout
  const visited = new Set<string>();
  const nodes: PositionedNode[] = [];
  const edges: NodeEdge[] = [];

  function measureWidth(id: string, depth: number): number {
    if (visited.has(id) || depth > 20) return NODE_W;
    visited.add(id);
    const kids = childrenMap.get(id) ?? [];
    if (kids.length === 0) return NODE_W;
    const sum = kids.reduce((acc, k) => acc + measureWidth(k.id, depth + 1), 0);
    return Math.max(NODE_W, sum + H_SPACING * Math.max(0, kids.length - 1));
  }

  const placed = new Set<string>();
  function placeTree(id: string, xLeft: number, y: number, availW: number, depth: number): void {
    if (placed.has(id) || depth > 20) return;
    placed.add(id);
    const cx = xLeft + availW / 2 - NODE_W / 2;
    nodes.push({
      id,
      x: cx,
      y,
      width: NODE_W,
      height: NODE_H,
      isStaged: depth === 0 && (childrenMap.get(id)?.length ?? 0) === 0 && roots.length > 1
    });

    const kids = childrenMap.get(id) ?? [];
    for (const nf of nullFieldsMap.get(id) ?? []) {
      edges.push({ id: `${id}.${nf}`, fromId: id, fromField: nf, toId: null });
    }
    if (kids.length === 0) return;

    const kidWidths = kids.map((k) => {
      visited.clear();
      for (const p of placed) visited.add(p);
      return measureWidth(k.id, depth + 1);
    });
    const totalKidsW = kidWidths.reduce((a, b) => a + b, 0) + H_SPACING * (kids.length - 1);
    let cursor = xLeft + (availW - totalKidsW) / 2;
    kids.forEach((k, idx) => {
      edges.push({ id: `${id}.${k.field}->${k.id}`, fromId: id, fromField: k.field, toId: k.id });
      placeTree(k.id, cursor, y + NODE_H + V_SPACING, kidWidths[idx], depth + 1);
      cursor += kidWidths[idx] + H_SPACING;
    });
  }

  let cursorX = 56;
  for (const r of roots) {
    if (placed.has(r)) continue;
    visited.clear();
    for (const p of placed) visited.add(p);
    const w = measureWidth(r, 0);
    placeTree(r, cursorX, 64, w, 0);
    cursorX += w + 64;
  }

  const maxX = Math.max(640, ...nodes.map((n) => n.x + n.width + 80));
  const maxY = Math.max(360, ...nodes.map((n) => n.y + n.height + 80));

  return { nodes, edges, pointers, width: maxX, height: maxY };
}
