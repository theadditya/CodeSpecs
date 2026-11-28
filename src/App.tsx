import React, { useEffect, useRef, useState } from 'react';
import { useWorkbenchStore } from './store/workbenchStore';
import { TitleBar } from './components/layout/TitleBar';
import { TimelineBar } from './components/layout/TimelineBar';
import { CodeEditor } from './components/editor/CodeEditor';
import { SpecCanvas } from './components/canvas/SpecCanvas';
import { InspectorDock } from './components/inspector/InspectorDock';

export const App: React.FC = () => {
  const {
    isPlaying,
    playbackSpeed,
    stepForward,
    stepBackward,
    togglePlay,
    runCurrentCode,
    setToolchains
  } = useWorkbenchStore();

  const [leftPct, setLeftPct] = useState(33);
  const [rightPct, setRightPct] = useState(23);
  const workspaceRef = useRef<HTMLDivElement>(null);

  // Probe local toolchains on launch
  useEffect(() => {
    if (window.codespecs) {
      void window.codespecs.checkToolchains().then(setToolchains);
    }
  }, [setToolchains]);

  // Playback loop
  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = Math.max(90, Math.round(520 / playbackSpeed));
    const timer = setInterval(() => {
      stepForward();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [isPlaying, playbackSpeed, stepForward]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'INPUT' ||
        Boolean(target?.closest('.cm-editor, select, button, [contenteditable="true"]'));

      if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
        e.preventDefault();
        void runCurrentCode();
        return;
      }

      if (inEditable) return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepForward();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepBackward();
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [runCurrentCode, stepForward, stepBackward, togglePlay]);

  const startDrag = (side: 'left' | 'right') => (e: React.MouseEvent) => {
    e.preventDefault();
    const onMove = (ev: MouseEvent) => {
      if (!workspaceRef.current) return;
      const rect = workspaceRef.current.getBoundingClientRect();
      const relPct = ((ev.clientX - rect.left) / rect.width) * 100;
      if (side === 'left') {
        setLeftPct(Math.max(24, Math.min(52, Math.min(100 - rightPct - 25, relPct))));
      } else {
        const fromRight = 100 - relPct;
        setRightPct(Math.max(18, Math.min(34, Math.min(100 - leftPct - 25, fromRight))));
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const centerPct = 100 - leftPct - rightPct;

  return (
    <div className="cs-shell">
      <TitleBar />

      <div
        ref={workspaceRef}
        className="cs-workspace"
        style={{
          gridTemplateColumns: `minmax(300px, ${leftPct}fr) 6px minmax(380px, ${centerPct}fr) 6px minmax(270px, ${rightPct}fr)`
        }}
      >
        <section className="cs-pane">
          <CodeEditor />
        </section>

        <div className="cs-resizer" onMouseDown={startDrag('left')} />

        <section className="cs-pane">
          <SpecCanvas />
        </section>

        <div className="cs-resizer" onMouseDown={startDrag('right')} />

        <section className="cs-pane">
          <InspectorDock />
        </section>
      </div>

      <TimelineBar />
    </div>
  );
};

export default App;
