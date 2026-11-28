import React from 'react';
import type { HeapObject, TraceStep } from '../../../shared/traceSchema';
import type { StepDiff } from '../../../engine/diffEngine';
import { formatValueShort } from '../../../engine/diffEngine';
import { is2DArray } from '../../../engine/lensRegistry';

interface Props {
  step: TraceStep;
  diff: StepDiff;
  styleMode: 'cells' | 'bars';
}

const INDEX_VAR_HINTS = new Set(['i', 'j', 'k', 'l', 'r', 'left', 'right', 'low', 'high', 'mid', 'pivot', 'pi', 'start', 'end', 'idx']);

export const SequenceLens: React.FC<Props> = ({ step, diff, styleMode }) => {
  const arrays = Object.values(step.heap).filter(
    (o) => o.shape === 'array' && !is2DArray(o, step.heap)
  );

  // Collect scalar integer locals that likely act as array index pointers
  const indexPointers: Array<{ name: string; value: number }> = [];
  const topFrame = step.stack[step.stack.length - 1];
  if (topFrame) {
    for (const [k, v] of Object.entries(topFrame.locals)) {
      if (v.kind === 'primitive' && v.type === 'int' && typeof v.value === 'number') {
        if (INDEX_VAR_HINTS.has(k.toLowerCase()) || k.length <= 2) {
          indexPointers.push({ name: k, value: v.value });
        }
      }
    }
  }

  if (arrays.length === 0) {
    return (
      <div
        style={{
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-secondary)'
        }}
      >
        No 1D arrays or sequences in active scope.
      </div>
    );
  }

  const renderArray = (arr: HeapObject) => {
    const els = arr.elements ?? [];
    const mutatedSet = new Set(
      diff.mutatedArrayIndices.filter((m) => m.objId === arr.id).map((m) => m.index)
    );
    const swap = diff.swaps.find((s) => s.objId === arr.id);
    const numericVals = els.map((e) =>
      e.kind === 'primitive' && typeof e.value === 'number' ? e.value : 0
    );
    const maxVal = Math.max(1, ...numericVals.map((v) => Math.abs(v)));

    // Find owner variable name(s)
    const owners: string[] = [];
    for (const frame of step.stack) {
      for (const [k, v] of Object.entries(frame.locals)) {
        if (v.kind === 'ref' && v.id === arr.id) owners.push(k);
      }
    }

    return (
      <div
        key={arr.id}
        style={{
          background: '#13161B',
          border: '1px solid var(--border-hairline)',
          borderRadius: 6,
          padding: 16,
          minWidth: 320
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 18
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="mono" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
              {owners.join(', ') || arr.id}
            </span>
            <span className="cs-badge">{arr.typeName}</span>
            <span className="cs-badge">len {els.length}</span>
          </div>
          {swap && (
            <span className="cs-badge" style={{ color: '#10B981', borderColor: '#10B981' }}>
              swap [{swap.indexA}] ↔ [{swap.indexB}]
            </span>
          )}
        </div>

        {styleMode === 'bars' ? (
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 180, paddingTop: 24 }}>
            {els.map((el, idx) => {
              const num = el.kind === 'primitive' && typeof el.value === 'number' ? el.value : 0;
              const hPct = Math.max(10, Math.round((Math.abs(num) / maxVal) * 130));
              const isSwapped = swap && (swap.indexA === idx || swap.indexB === idx);
              const isMut = mutatedSet.has(idx);
              const matchedPtrs = indexPointers.filter((p) => p.value === idx);

              return (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    width: 38
                  }}
                >
                  <span className="mono" style={{ fontSize: 11, marginBottom: 4, color: '#E6EDF3' }}>
                    {formatValueShort(el)}
                  </span>
                  <div
                    style={{
                      width: 28,
                      height: hPct,
                      borderRadius: '3px 3px 0 0',
                      background: isSwapped ? '#10B981' : isMut ? '#F59E0B' : '#2563EB',
                      transition: 'height 220ms ease, background 180ms ease',
                      border: '1px solid rgba(255,255,255,0.12)'
                    }}
                  />
                  <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 4 }}>
                    {idx}
                  </div>
                  <div style={{ minHeight: 18, display: 'flex', gap: 2, marginTop: 2 }}>
                    {matchedPtrs.map((p) => (
                      <span
                        key={p.name}
                        className="cs-badge"
                        style={{ padding: '0 4px', fontSize: 9.5, color: '#22D3EE', borderColor: '#22D3EE' }}
                      >
                        {p.name}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingTop: 6 }}>
            {els.map((el, idx) => {
              const isSwapped = swap && (swap.indexA === idx || swap.indexB === idx);
              const isMut = mutatedSet.has(idx);
              const matchedPtrs = indexPointers.filter((p) => p.value === idx);

              return (
                <div key={idx} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <div style={{ minHeight: 20, display: 'flex', gap: 2, marginBottom: 3 }}>
                    {matchedPtrs.map((p) => (
                      <span
                        key={p.name}
                        className="cs-badge"
                        style={{ padding: '0 4px', fontSize: 9.5, color: '#3B82F6', borderColor: '#3B82F6' }}
                      >
                        {p.name}
                      </span>
                    ))}
                  </div>
                  <div
                    className="mono"
                    style={{
                      minWidth: 48,
                      height: 44,
                      padding: '0 8px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: 4,
                      fontSize: 13,
                      fontWeight: 600,
                      background: isSwapped
                        ? 'rgba(16, 185, 129, 0.16)'
                        : isMut
                        ? 'rgba(245, 158, 11, 0.16)'
                        : '#191D24',
                      border: `1.5px solid ${
                        isSwapped ? '#10B981' : isMut ? '#F59E0B' : matchedPtrs.length > 0 ? '#3B82F6' : '#2B3240'
                      }`
                    }}
                  >
                    {formatValueShort(el)}
                  </div>
                  <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 4 }}>
                    [{idx}]
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
      {arrays.map(renderArray)}
    </div>
  );
};
