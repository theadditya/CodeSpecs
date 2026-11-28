import React from 'react';
import type { HeapObject, TraceStep } from '../../../shared/traceSchema';
import type { StepDiff } from '../../../engine/diffEngine';
import { formatValueShort } from '../../../engine/diffEngine';
import { is2DArray } from '../../../engine/lensRegistry';

interface Props {
  step: TraceStep;
  diff: StepDiff;
}

export const ContainerLens: React.FC<Props> = ({ step, diff }) => {
  const arrays = Object.values(step.heap).filter(
    (o) => o.shape === 'array' && !is2DArray(o, step.heap)
  );

  if (arrays.length === 0) {
    return (
      <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
        No Stack, Queue, Deque, or Heap arrays active at this step.
      </div>
    );
  }

  const findOwnerName = (id: string) => {
    for (const f of step.stack) {
      for (const [k, v] of Object.entries(f.locals)) {
        if (v.kind === 'ref' && v.id === id) return k;
      }
    }
    return id;
  };

  const renderContainer = (obj: HeapObject) => {
    const els = obj.elements ?? [];
    const name = findOwnerName(obj.id);
    const tl = `${obj.typeName} ${name}`.toLowerCase();
    const isStack = tl.includes('stack') || tl.includes('st');
    const isHeap = tl.includes('heap') || tl.includes('pq') || tl.includes('priority');
    const mutSet = new Set(diff.mutatedArrayIndices.filter((m) => m.objId === obj.id).map((m) => m.index));

    if (isHeap) {
      // Binary Heap Tree SVG
      const levels = Math.max(1, Math.ceil(Math.log2(els.length + 1)));
      const width = Math.max(480, Math.pow(2, levels - 1) * 76);
      const height = levels * 72 + 40;

      const coords = els.map((_, idx) => {
        const lvl = Math.floor(Math.log2(idx + 1));
        const posInLvl = idx - (Math.pow(2, lvl) - 1);
        const countInLvl = Math.pow(2, lvl);
        const spacing = width / (countInLvl + 1);
        return { x: spacing * (posInLvl + 1), y: 36 + lvl * 68 };
      });

      return (
        <div key={obj.id} style={{ background: '#13161B', border: '1px solid var(--border-hairline)', borderRadius: 6, padding: 16 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
            <span className="mono" style={{ fontWeight: 600 }}>{name}</span>
            <span className="cs-badge">Binary Heap Tree</span>
          </div>
          <svg width={width} height={height}>
            {els.map((_, idx) => {
              if (idx === 0) return null;
              const parent = Math.floor((idx - 1) / 2);
              return (
                <line
                  key={`e-${idx}`}
                  x1={coords[parent].x}
                  y1={coords[parent].y}
                  x2={coords[idx].x}
                  y2={coords[idx].y}
                  stroke="#384152"
                  strokeWidth="1.5"
                />
              );
            })}
            {els.map((el, idx) => {
              const isMut = mutSet.has(idx);
              return (
                <g key={`n-${idx}`} transform={`translate(${coords[idx].x}, ${coords[idx].y})`}>
                  <circle
                    r={18}
                    fill="#191D24"
                    stroke={isMut ? '#10B981' : '#3B82F6'}
                    strokeWidth={isMut ? 2 : 1.3}
                  />
                  <text y={4} textAnchor="middle" fill="#E6EDF3" fontSize="12" fontFamily="var(--font-mono)">
                    {formatValueShort(el)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      );
    }

    if (isStack) {
      const reversed = [...els].map((el, idx) => ({ el, idx })).reverse();
      return (
        <div
          key={obj.id}
          style={{
            background: '#13161B',
            border: '1px solid var(--border-hairline)',
            borderRadius: 6,
            padding: 16,
            width: 240
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
            <span className="mono" style={{ fontWeight: 600 }}>{name}</span>
            <span className="cs-badge">STACK (LIFO)</span>
          </div>
          <div
            style={{
              borderLeft: '2px solid #323946',
              borderRight: '2px solid #323946',
              borderBottom: '2px solid #323946',
              borderRadius: '0 0 6px 6px',
              padding: 8,
              minHeight: 160,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-end',
              gap: 6
            }}
          >
            {reversed.length === 0 ? (
              <div className="mono" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 16 }}>
                EMPTY
              </div>
            ) : (
              reversed.map(({ el, idx }, visualPos) => (
                <div
                  key={idx}
                  className="mono"
                  style={{
                    padding: '6px 10px',
                    borderRadius: 4,
                    background: visualPos === 0 ? 'rgba(59,130,246,0.16)' : '#191D24',
                    border: `1px solid ${mutSet.has(idx) ? '#10B981' : visualPos === 0 ? '#3B82F6' : '#2B3240'}`,
                    display: 'flex',
                    justifyContent: 'space-between'
                  }}
                >
                  <span style={{ fontWeight: 600 }}>{formatValueShort(el)}</span>
                  {visualPos === 0 && <span style={{ fontSize: 10, color: '#93C5FD' }}>TOP</span>}
                </div>
              ))
            )}
          </div>
        </div>
      );
    }

    // Queue / Deque horizontal channel
    return (
      <div key={obj.id} style={{ background: '#13161B', border: '1px solid var(--border-hairline)', borderRadius: 6, padding: 16 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
          <span className="mono" style={{ fontWeight: 600 }}>{name}</span>
          <span className="cs-badge">QUEUE / DEQUE (FIFO)</span>
        </div>
        <div
          style={{
            borderTop: '2px solid #323946',
            borderBottom: '2px solid #323946',
            padding: '10px 8px',
            display: 'flex',
            gap: 8,
            minHeight: 58,
            alignItems: 'center'
          }}
        >
          {els.length === 0 ? (
            <span className="mono" style={{ color: 'var(--text-muted)' }}>EMPTY</span>
          ) : (
            els.map((el, idx) => (
              <div
                key={idx}
                className="mono"
                style={{
                  minWidth: 48,
                  padding: '6px 10px',
                  borderRadius: 4,
                  textAlign: 'center',
                  background: '#191D24',
                  border: `1px solid ${mutSet.has(idx) ? '#10B981' : '#2B3240'}`
                }}
              >
                <div style={{ fontWeight: 600 }}>{formatValueShort(el)}</div>
                <div style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
                  {idx === 0 ? 'FRONT' : idx === els.length - 1 ? 'REAR' : `[${idx}]`}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  };

  return (
    <div style={{ padding: 24, display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'flex-start' }}>
      {arrays.map(renderContainer)}
    </div>
  );
};
