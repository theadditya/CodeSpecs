import React from 'react';
import type { TraceStep } from '../../../shared/traceSchema';
import type { StepDiff } from '../../../engine/diffEngine';
import { formatValueShort } from '../../../engine/diffEngine';
import { classifyStructShape, type GraphSubMode } from '../../../engine/lensRegistry';
import { layoutChainGraph, type GraphLayoutResult } from '../../../engine/layout/chainLayout';
import { layoutTreeGraph } from '../../../engine/layout/treeLayout';
import { layoutGeneralGraph } from '../../../engine/layout/graphLayout';

const POINTER_COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#A78BFA', '#22D3EE', '#F472B6'];

interface Props {
  step: TraceStep;
  diff: StepDiff;
  modeOverride: GraphSubMode | 'auto';
  svgRef?: React.RefObject<SVGSVGElement>;
}

export const PointerGraphLens: React.FC<Props> = ({ step, diff, modeOverride, svgRef }) => {
  const mode: GraphSubMode = modeOverride === 'auto' ? classifyStructShape(step.heap) : modeOverride;

  let layout: GraphLayoutResult;
  if (mode === 'chain') layout = layoutChainGraph(step);
  else if (mode === 'tree') layout = layoutTreeGraph(step);
  else layout = layoutGeneralGraph(step);

  const nodePosMap = new Map(layout.nodes.map((n) => [n.id, n]));
  const badgesByTarget = new Map<string, typeof layout.pointers>();
  for (const p of layout.pointers) {
    const arr = badgesByTarget.get(p.targetId) ?? [];
    arr.push(p);
    badgesByTarget.set(p.targetId, arr);
  }

  const movedPtrSet = new Set(diff.movedPointers.map((m) => `${m.varName}:${m.newId}`));
  const newlyLinkedMap = new Map(
    diff.mutatedFields
      .filter((m) => m.isLinkEstablished)
      .map((m) => [`${m.objId}.${m.field}`, m])
  );

  if (layout.nodes.length === 0) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-secondary)',
          gap: 6
        }}
      >
        <div style={{ fontWeight: 500 }}>No heap nodes or pointer structures at this step</div>
        <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          Step forward until objects or pointers are allocated, or switch lens above.
        </div>
      </div>
    );
  }

  return (
    <svg
      ref={svgRef}
      width={layout.width}
      height={layout.height}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      style={{ display: 'block', overflow: 'visible' }}
    >
      <defs>
        <marker id="cs-arrow-default" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
          <path d="M0,1 L7,4 L0,7 Z" fill="#64748B" />
        </marker>
        <marker id="cs-arrow-new" markerWidth="9" markerHeight="9" refX="7.5" refY="4" orient="auto">
          <path d="M0,1 L7.5,4 L0,7 Z" fill="#10B981" />
        </marker>
        <marker id="cs-arrow-ptr" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
          <path d="M0,0.8 L6,3.5 L0,6.2 Z" fill="#3B82F6" />
        </marker>
      </defs>

      {/* Staging lane header when staged nodes exist */}
      {layout.nodes.some((n) => n.isStaged) && (
        <g>
          <text
            x={64}
            y={32}
            fill="#10B981"
            fontSize="10"
            fontFamily="var(--font-mono)"
            letterSpacing="0.06em"
          >
            STAGED / UNLINKED ALLOCATION
          </text>
          <line
            x1={64}
            y1={146}
            x2={layout.width - 40}
            y2={146}
            stroke="#1F242D"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
        </g>
      )}

      {/* Edges */}
      {layout.edges.map((edge) => {
        const from = nodePosMap.get(edge.fromId);
        if (!from) return null;

        const isNewLink = newlyLinkedMap.has(`${edge.fromId}.${edge.fromField}`);
        const stroke = isNewLink ? '#10B981' : '#64748B';
        const markerEnd = isNewLink ? 'url(#cs-arrow-new)' : 'url(#cs-arrow-default)';

        if (edge.toId === null) {
          // Explicit NULL cap stub
          const isLeft = edge.fromField.toLowerCase() === 'left';
          const isPrev = edge.fromField.toLowerCase() === 'prev';
          const startX = isPrev ? from.x : mode === 'tree' ? from.x + (isLeft ? from.width * 0.28 : from.width * 0.72) : from.x + from.width;
          const startY = mode === 'tree' ? from.y + from.height : from.y + from.height * 0.56;
          const endX = isPrev ? startX - 24 : mode === 'tree' ? startX + (isLeft ? -14 : 14) : startX + 26;
          const endY = mode === 'tree' ? startY + 22 : startY;

          return (
            <g key={edge.id}>
              <line
                x1={startX}
                y1={startY}
                x2={endX}
                y2={endY}
                stroke="#384152"
                strokeWidth="1.3"
                strokeDasharray="3 3"
              />
              <rect
                x={endX - (isPrev ? 22 : 0) - (mode === 'tree' ? 14 : 0)}
                y={endY - 9}
                width={28}
                height={18}
                rx={3}
                fill="#13161B"
                stroke="#323946"
                strokeWidth="1"
              />
              <text
                x={endX - (isPrev ? 8 : -14) - (mode === 'tree' ? 14 : 0)}
                y={endY + 3.5}
                textAnchor="middle"
                fill="#8B949E"
                fontSize="9.5"
                fontFamily="var(--font-mono)"
              >
                NULL
              </text>
            </g>
          );
        }

        const to = nodePosMap.get(edge.toId);
        if (!to) return null;

        let pathD = '';
        let labelX = 0;
        let labelY = 0;

        if (mode === 'tree') {
          const sx = from.x + from.width / 2;
          const sy = from.y + from.height;
          const tx = to.x + to.width / 2;
          const ty = to.y;
          const midY = (sy + ty) / 2;
          pathD = `M ${sx} ${sy} C ${sx} ${midY}, ${tx} ${midY}, ${tx} ${ty - 2}`;
          labelX = (sx + tx) / 2;
          labelY = midY - 4;
        } else if (edge.isBackEdge) {
          // Curved arc underneath or above for prev / cycle / back-links
          const isPrev = edge.fromField.toLowerCase() === 'prev';
          const sx = from.x + from.width * (isPrev ? 0.25 : 0.75);
          const sy = from.y + from.height;
          const tx = to.x + to.width * (isPrev ? 0.75 : 0.25);
          const ty = to.y + to.height;
          const curveDrop = isPrev ? 34 : 52;
          const cy = Math.max(sy, ty) + curveDrop;
          pathD = `M ${sx} ${sy} C ${sx} ${cy}, ${tx} ${cy}, ${tx} ${ty + 2}`;
          labelX = (sx + tx) / 2;
          labelY = cy - 6;
        } else {
          // Forward or staged link
          const sx = from.x + from.width;
          const sy = from.y + from.height * 0.54;
          const tx = to.x;
          const ty = to.y + to.height * 0.54;
          const dx = Math.abs(tx - sx);
          const cOffset = Math.max(36, dx * 0.45);
          pathD = `M ${sx} ${sy} C ${sx + cOffset} ${sy}, ${tx - cOffset} ${ty}, ${tx - 2} ${ty}`;
          labelX = (sx + tx) / 2;
          labelY = (sy + ty) / 2 - 7;
        }

        return (
          <g key={edge.id}>
            <path
              className="cs-edge-path"
              d={pathD}
              fill="none"
              stroke={stroke}
              strokeWidth={isNewLink ? 2.2 : 1.5}
              strokeDasharray={isNewLink ? '6 3' : undefined}
              markerEnd={markerEnd}
            />
            {(edge.fromField || isNewLink) && (
              <g transform={`translate(${labelX}, ${labelY})`}>
                <rect
                  x={-22}
                  y={-9}
                  width={44}
                  height={15}
                  rx={3}
                  fill="#0D0F12"
                  stroke={isNewLink ? '#10B981' : '#232832'}
                  strokeWidth="1"
                />
                <text
                  x={0}
                  y={2}
                  textAnchor="middle"
                  fill={isNewLink ? '#10B981' : '#8B949E'}
                  fontSize="9"
                  fontFamily="var(--font-mono)"
                >
                  {isNewLink ? `${edge.fromField} ✓` : edge.fromField}
                </text>
              </g>
            )}
          </g>
        );
      })}

      {/* Nodes */}
      {layout.nodes.map((n) => {
        const obj = step.heap[n.id];
        const isSyntheticVertex = n.id.startsWith('v:');
        const vertexLabel = isSyntheticVertex ? n.id.slice(2) : '';
        const isNew = diff.createdObjectIds.has(n.id);
        const hasFieldMutation = diff.mutatedFields.some((m) => m.objId === n.id);
        const badges = badgesByTarget.get(n.id) ?? [];

        const scalarFields = obj
          ? Object.entries(obj.fields ?? {}).filter(([, v]) => v.kind !== 'ref' && v.kind !== 'null')
          : [];
        const ptrFields = obj
          ? Object.entries(obj.fields ?? {}).filter(([, v]) => v.kind === 'ref' || v.kind === 'null')
          : [];

        const borderColor = isNew ? '#10B981' : hasFieldMutation ? '#3B82F6' : '#2D3442';

        return (
          <g key={n.id} className="cs-node-group" transform={`translate(${n.x}, ${n.y})`}>
            {/* Pointer variable badges floating above node */}
            {badges.map((b, bIdx) => {
              const col = POINTER_COLORS[b.colorIndex % POINTER_COLORS.length];
              const bx = bIdx * 62;
              const moved = movedPtrSet.has(`${b.name}:${n.id}`);
              return (
                <g key={`${b.frameName}.${b.name}`} transform={`translate(${bx}, -28)`}>
                  <rect
                    x={0}
                    y={0}
                    width={Math.max(46, b.name.length * 7.2 + 14)}
                    height={19}
                    rx={3}
                    fill="#13161B"
                    stroke={col}
                    strokeWidth={moved ? 1.8 : 1.1}
                  />
                  <text
                    x={Math.max(46, b.name.length * 7.2 + 14) / 2}
                    y={13}
                    textAnchor="middle"
                    fill={col}
                    fontSize="10.5"
                    fontWeight="600"
                    fontFamily="var(--font-mono)"
                  >
                    {b.name}
                  </text>
                  <line
                    x1={18}
                    y1={19}
                    x2={18}
                    y2={27}
                    stroke={col}
                    strokeWidth="1.4"
                    markerEnd="url(#cs-arrow-ptr)"
                  />
                </g>
              );
            })}

            {/* Node card */}
            <rect
              className={isNew ? 'cs-alloc-ring' : undefined}
              x={0}
              y={0}
              width={n.width}
              height={n.height}
              rx={5}
              fill="#13161B"
              stroke={borderColor}
              strokeWidth={isNew || hasFieldMutation ? 1.8 : 1.2}
            />

            {isSyntheticVertex ? (
              <text
                x={n.width / 2}
                y={n.height / 2 + 5}
                textAnchor="middle"
                fill="#E6EDF3"
                fontSize="14"
                fontWeight="600"
                fontFamily="var(--font-mono)"
              >
                {vertexLabel}
              </text>
            ) : (
              <>
                {/* Header bar */}
                <rect x={0} y={0} width={n.width} height={21} rx={5} fill="#191D24" />
                <rect x={0} y={16} width={n.width} height={5} fill="#191D24" />
                <line x1={0} y1={21} x2={n.width} y2={21} stroke="#232832" strokeWidth="1" />

                <text
                  x={8}
                  y={14}
                  fill="#8B949E"
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                >
                  {obj?.typeName ?? 'Node'}
                </text>

                <text
                  x={n.width - 7}
                  y={14}
                  textAnchor="end"
                  fill={isNew ? '#10B981' : '#57606A'}
                  fontSize="9.5"
                  fontFamily="var(--font-mono)"
                >
                  {isNew ? 'NEW' : obj?.address ? obj.address.slice(-6) : n.id}
                </text>

                {/* Body compartments: scalar value(s) on left, pointer ports on right */}
                {scalarFields.length > 0 ? (
                  <g>
                    {scalarFields.slice(0, 2).map(([k, v], idx) => (
                      <text
                        key={k}
                        x={9}
                        y={38 + idx * 14}
                        fill="#E6EDF3"
                        fontSize="11.5"
                        fontFamily="var(--font-mono)"
                      >
                        <tspan fill="#8B949E">{k}: </tspan>
                        <tspan fontWeight="600">{formatValueShort(v)}</tspan>
                      </text>
                    ))}
                  </g>
                ) : (
                  <text x={9} y={42} fill="#57606A" fontSize="10.5" fontFamily="var(--font-mono)">
                    (struct)
                  </text>
                )}

                {ptrFields.length > 0 && (
                  <g>
                    <line
                      x1={n.width - 42}
                      y1={21}
                      x2={n.width - 42}
                      y2={n.height}
                      stroke="#232832"
                      strokeWidth="1"
                    />
                    {ptrFields.slice(0, 2).map(([k, v], idx) => (
                      <g key={k} transform={`translate(${n.width - 36}, ${34 + idx * 15})`}>
                        <circle
                          cx={22}
                          cy={-3}
                          r={3.2}
                          fill={v.kind === 'null' ? '#384152' : '#3B82F6'}
                        />
                        <text x={0} y={0} fill="#8B949E" fontSize="9.5" fontFamily="var(--font-mono)">
                          {k.slice(0, 4)}
                        </text>
                      </g>
                    ))}
                  </g>
                )}
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
};
