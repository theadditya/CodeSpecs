import React from 'react';
import type { TraceStep } from '../../../shared/traceSchema';
import type { StepDiff } from '../../../engine/diffEngine';
import { formatValueShort } from '../../../engine/diffEngine';
import { is2DArray } from '../../../engine/lensRegistry';

interface Props {
  step: TraceStep;
  diff: StepDiff;
}

export const MatrixLens: React.FC<Props> = ({ step, diff }) => {
  const matrices = Object.values(step.heap).filter((o) => is2DArray(o, step.heap));

  if (matrices.length === 0) {
    return (
      <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
        No 2D matrix or DP table found at this step.
      </div>
    );
  }

  const findName = (id: string) => {
    for (const f of step.stack) {
      for (const [k, v] of Object.entries(f.locals)) {
        if (v.kind === 'ref' && v.id === id) return k;
      }
    }
    return id;
  };

  const mutatedRowIds = new Map<string, Set<number>>();
  for (const m of diff.mutatedArrayIndices) {
    const s = mutatedRowIds.get(m.objId) ?? new Set<number>();
    s.add(m.index);
    mutatedRowIds.set(m.objId, s);
  }

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
      {matrices.map((mat) => {
        const rows = mat.elements ?? [];
        const firstRowEls =
          rows[0]?.kind === 'ref' ? step.heap[rows[0].id]?.elements ?? [] : [];
        const colCount = firstRowEls.length;

        return (
          <div
            key={mat.id}
            style={{
              background: '#13161B',
              border: '1px solid var(--border-hairline)',
              borderRadius: 6,
              padding: 16,
              alignSelf: 'flex-start'
            }}
          >
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
              <span className="mono" style={{ fontWeight: 600 }}>{findName(mat.id)}</span>
              <span className="cs-badge">{rows.length} × {colCount}</span>
            </div>

            <table style={{ borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={{ width: 28 }} />
                  {Array.from({ length: colCount }, (_, c) => (
                    <th
                      key={c}
                      className="mono"
                      style={{ fontSize: 10, color: 'var(--text-muted)', padding: '2px 6px', fontWeight: 500 }}
                    >
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((rowRef, rIdx) => {
                  const rowObj = rowRef.kind === 'ref' ? step.heap[rowRef.id] : undefined;
                  const cells = rowObj?.elements ?? [];
                  const rowMutCols = rowObj ? mutatedRowIds.get(rowObj.id) : undefined;
                  return (
                    <tr key={rIdx}>
                      <td className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', paddingRight: 8 }}>
                        {rIdx}
                      </td>
                      {cells.map((cell, cIdx) => {
                        const isMut = rowMutCols?.has(cIdx);
                        const txt = formatValueShort(cell);
                        const isZero = txt === '0' || txt === 'false';
                        return (
                          <td
                            key={cIdx}
                            className="mono"
                            style={{
                              minWidth: 38,
                              height: 34,
                              textAlign: 'center',
                              padding: '0 6px',
                              border: `1px solid ${isMut ? '#10B981' : '#252B36'}`,
                              background: isMut
                                ? 'rgba(16, 185, 129, 0.2)'
                                : isZero
                                ? '#111419'
                                : 'rgba(59, 130, 246, 0.12)',
                              color: isZero ? 'var(--text-muted)' : 'var(--text-primary)',
                              fontWeight: isMut ? 700 : 500
                            }}
                          >
                            {txt}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
};
