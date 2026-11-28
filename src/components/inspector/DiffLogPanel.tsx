import React from 'react';
import { formatValueShort, type StepDiff } from '../../engine/diffEngine';

interface Props {
  diff: StepDiff;
  stepIdx: number;
}

export const DiffLogPanel: React.FC<Props> = ({ diff, stepIdx }) => {
  const items: Array<{ tag: string; color: string; text: string }> = [];

  for (const id of diff.createdObjectIds) {
    items.push({ tag: 'ALLOC', color: '#10B981', text: `Allocated object ${id}` });
  }
  for (const m of diff.mutatedFields) {
    items.push({
      tag: m.isLinkEstablished ? 'LINK' : m.isLinkBroken ? 'DETACH' : 'WRITE',
      color: m.isLinkEstablished ? '#10B981' : m.isLinkBroken ? '#EF4444' : '#3B82F6',
      text: `${m.objId}.${m.field}: ${formatValueShort(m.oldVal)} → ${formatValueShort(m.newVal)}`
    });
  }
  for (const sw of diff.swaps) {
    items.push({
      tag: 'SWAP',
      color: '#10B981',
      text: `${sw.objId}[${sw.indexA}] ↔ ${sw.objId}[${sw.indexB}]`
    });
  }
  for (const arrM of diff.mutatedArrayIndices) {
    items.push({
      tag: 'SET',
      color: '#F59E0B',
      text: `${arrM.objId}[${arrM.index}]: ${formatValueShort(arrM.oldVal)} → ${formatValueShort(arrM.newVal)}`
    });
  }
  for (const ptr of diff.movedPointers) {
    items.push({
      tag: 'PTR',
      color: '#A78BFA',
      text: `${ptr.varName}: ${ptr.oldId ?? 'null'} → ${ptr.newId ?? 'null'}`
    });
  }
  for (const id of diff.removedObjectIds) {
    items.push({ tag: 'FREE', color: '#EF4444', text: `Released/unreachable ${id}` });
  }

  return (
    <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 4 }}>
        Step {stepIdx + 1} state mutations
      </div>

      {items.length === 0 ? (
        <div style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>
          No heap or pointer mutations at this step.
        </div>
      ) : (
        items.map((it, i) => (
          <div
            key={i}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '6px 8px',
              borderRadius: 4,
              background: '#13161B',
              border: '1px solid var(--border-hairline)'
            }}
          >
            <span
              className="cs-badge"
              style={{ color: it.color, borderColor: it.color, fontSize: 9.5, minWidth: 46, justifyContent: 'center' }}
            >
              {it.tag}
            </span>
            <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-primary)' }}>
              {it.text}
            </span>
          </div>
        ))
      )}
    </div>
  );
};
