import type { TraceStep } from '../../shared/traceSchema';
import { collectPointerBadges, type GraphLayoutResult, type NodeEdge, type PositionedNode } from './chainLayout';

const NODE_W = 128;
const NODE_H = 60;

export function layoutGeneralGraph(step: TraceStep): GraphLayoutResult {
  const structs = Object.values(step.heap).filter((o) => o.shape === 'struct');
  const pointers = collectPointerBadges(step);
  const edges: NodeEdge[] = [];

  // Also detect adjacency list arrays/maps if no structs exist (e.g. adj = [[1, 2], [0], [0]])
  const nodes: PositionedNode[] = [];
  if (structs.length > 0) {
    const cols = Math.max(1, Math.ceil(Math.sqrt(structs.length)));
    structs.forEach((s, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      nodes.push({
        id: s.id,
        x: 72 + col * (NODE_W + 78),
        y: 72 + row * (NODE_H + 84),
        width: NODE_W,
        height: NODE_H,
        isStaged: false
      });

      for (const [k, v] of Object.entries(s.fields ?? {})) {
        if (v.kind === 'ref' && step.heap[v.id]?.shape === 'struct') {
          edges.push({ id: `${s.id}.${k}->${v.id}`, fromId: s.id, fromField: k, toId: v.id });
        } else if (v.kind === 'ref' && step.heap[v.id]?.shape === 'array') {
          (step.heap[v.id].elements ?? []).forEach((el, eIdx) => {
            if (el.kind === 'ref' && step.heap[el.id]?.shape === 'struct') {
              edges.push({ id: `${s.id}.${k}[${eIdx}]->${el.id}`, fromId: s.id, fromField: `${k}[${eIdx}]`, toId: el.id });
            }
          });
        }
      }
    });
  } else {
    // Render adjacency list arrays as synthetic vertex nodes
    const adjObj = Object.values(step.heap).find(
      (o) =>
        (o.shape === 'array' && (o.elements ?? []).every((e) => e.kind === 'ref' && step.heap[e.id]?.shape === 'array')) ||
        (o.shape === 'map' && (o.entries ?? []).some((e) => e.value.kind === 'ref' && step.heap[e.value.id]?.shape === 'array'))
    );

    if (adjObj) {
      const vertexIds: string[] = [];
      const rawEdges: Array<{ from: string; to: string }> = [];

      if (adjObj.shape === 'array') {
        const n = adjObj.elements?.length ?? 0;
        for (let i = 0; i < n; i++) vertexIds.push(String(i));
        (adjObj.elements ?? []).forEach((el, u) => {
          if (el.kind === 'ref') {
            for (const target of step.heap[el.id]?.elements ?? []) {
              if (target.kind === 'primitive') {
                rawEdges.push({ from: String(u), to: String(target.value) });
              } else if (target.kind === 'ref') {
                const pair = step.heap[target.id]?.elements;
                if (pair && pair.length >= 1 && pair[0].kind === 'primitive') {
                  rawEdges.push({ from: String(u), to: String(pair[0].value) });
                }
              }
            }
          }
        });
      } else if (adjObj.shape === 'map') {
        for (const entry of adjObj.entries ?? []) {
          if (entry.key.kind === 'primitive') {
            const u = String(entry.key.value);
            if (!vertexIds.includes(u)) vertexIds.push(u);
            if (entry.value.kind === 'ref') {
              for (const target of step.heap[entry.value.id]?.elements ?? []) {
                if (target.kind === 'primitive') {
                  const v = String(target.value);
                  if (!vertexIds.includes(v)) vertexIds.push(v);
                  rawEdges.push({ from: u, to: v });
                }
              }
            }
          }
        }
      }

      // Circular deterministic layout for adjacency list graphs
      const count = Math.max(1, vertexIds.length);
      const radius = Math.max(120, count * 28);
      const cx = radius + 120;
      const cy = radius + 80;
      vertexIds.forEach((vid, i) => {
        const angle = (2 * Math.PI * i) / count - Math.PI / 2;
        nodes.push({
          id: `v:${vid}`,
          x: cx + radius * Math.cos(angle) - 36,
          y: cy + radius * Math.sin(angle) - 24,
          width: 72,
          height: 48,
          isStaged: false
        });
      });

      rawEdges.forEach((re, i) => {
        edges.push({
          id: `adj:${re.from}->${re.to}:${i}`,
          fromId: `v:${re.from}`,
          fromField: '',
          toId: `v:${re.to}`
        });
      });
    }
  }

  const maxX = Math.max(640, ...nodes.map((n) => n.x + n.width + 100));
  const maxY = Math.max(360, ...nodes.map((n) => n.y + n.height + 100));
  return { nodes, edges, pointers, width: maxX, height: maxY };
}
