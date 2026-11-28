import React, { useEffect, useRef } from 'react';
import { EditorState, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  GutterMarker,
  WidgetType,
  gutter,
  keymap
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { lineNumbers, highlightActiveLineGutter } from '@codemirror/view';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { oneDark } from '@codemirror/theme-one-dark';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { useWorkbenchStore } from '../../store/workbenchStore';
import { formatValueShort } from '../../engine/diffEngine';
import type { LanguageId, TraceStep } from '../../shared/traceSchema';

const setDebugStateEffect = StateEffect.define<{
  activeLine: number | null;
  isError: boolean;
  inlineText: string;
  breakpoints: Set<number>;
}>();

class BreakpointMarker extends GutterMarker {
  constructor(private readonly active: boolean) {
    super();
  }
  toDOM() {
    const el = document.createElement('div');
    el.style.width = '10px';
    el.style.height = '10px';
    el.style.borderRadius = '50%';
    el.style.margin = '4px 2px';
    el.style.background = this.active ? '#EF4444' : 'transparent';
    return el;
  }
}

class InlineGhostWidget extends WidgetType {
  constructor(private readonly text: string) {
    super();
  }
  eq(other: InlineGhostWidget) {
    return other.text === this.text;
  }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-inline-ghost';
    span.textContent = this.text;
    return span;
  }
}

const debugField = StateField.define<{
  deco: DecorationSet;
  breakpoints: Set<number>;
}>({
  create() {
    return { deco: Decoration.none, breakpoints: new Set() };
  },
  update(value, tr) {
    for (const eff of tr.effects) {
      if (eff.is(setDebugStateEffect)) {
        const { activeLine, isError, inlineText, breakpoints } = eff.value;
        const builder = new RangeSetBuilder<Decoration>();
        if (activeLine && activeLine >= 1 && activeLine <= tr.state.doc.lines) {
          const lineObj = tr.state.doc.line(activeLine);
          builder.add(
            lineObj.from,
            lineObj.from,
            Decoration.line({
              class: isError ? 'cm-error-debug-line' : 'cm-active-debug-line'
            })
          );
          if (inlineText) {
            builder.add(
              lineObj.to,
              lineObj.to,
              Decoration.widget({
                widget: new InlineGhostWidget(inlineText),
                side: 1
              })
            );
          }
        }
        return { deco: builder.finish(), breakpoints };
      }
    }
    return {
      deco: value.deco.map(tr.changes),
      breakpoints: value.breakpoints
    };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco)
});

function buildInlineSummary(step: TraceStep | undefined): string {
  if (!step || step.stack.length === 0) return '';
  const top = step.stack[step.stack.length - 1];
  const entries = Object.entries(top.locals).slice(0, 4);
  if (entries.length === 0) return '';
  return entries
    .map(([k, v]) => {
      if (v.kind === 'ref' && step.heap[v.id]) {
        const obj = step.heap[v.id];
        if (obj.shape === 'struct') {
          const scalar = Object.entries(obj.fields ?? {}).find(([, fv]) => fv.kind !== 'ref');
          return `${k}=${obj.typeName}(${scalar ? formatValueShort(scalar[1]) : obj.id})`;
        }
        if (obj.shape === 'array') {
          return `${k}=[len ${obj.elements?.length ?? 0}]`;
        }
      }
      return `${k}=${formatValueShort(v)}`;
    })
    .join('  ');
}

function getLangExt(lang: LanguageId) {
  if (lang === 'python') return python();
  return cpp();
}

export const CodeEditor: React.FC = () => {
  const { language, fileName, code, trace, currentStepIdx, breakpoints, setCode, setLanguage, toggleBreakpoint } =
    useWorkbenchStore();

  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const suppressChangeRef = useRef(false);

  useEffect(() => {
    if (!hostRef.current) return;

    const bpGutter = gutter({
      class: 'cm-bp-gutter',
      lineMarker: (view, line) => {
        const lineNum = view.state.doc.lineAt(line.from).number;
        const bps = view.state.field(debugField).breakpoints;
        return bps.has(lineNum) ? new BreakpointMarker(true) : null;
      },
      domEventHandlers: {
        mousedown: (view, line) => {
          const lineNum = view.state.doc.lineAt(line.from).number;
          toggleBreakpoint(lineNum);
          return true;
        }
      }
    });

    const state = EditorState.create({
      doc: code,
      extensions: [
        bpGutter,
        lineNumbers(),
        highlightActiveLineGutter(),
        history(),
        indentOnInput(),
        bracketMatching(),
        oneDark,
        getLangExt(language),
        debugField,
        keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !suppressChangeRef.current) {
            setCode(update.state.doc.toString());
          }
        })
      ]
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Recreate editor cleanly on language switch
  }, [language]);

  // Sync code externally (e.g. template load / open file)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentDoc = view.state.doc.toString();
    if (currentDoc !== code) {
      suppressChangeRef.current = true;
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: code }
      });
      suppressChangeRef.current = false;
    }
  }, [code]);

  // Sync active execution line, inline values, and breakpoints
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const activeStep = trace?.steps[currentStepIdx];
    const activeLine = activeStep?.line ?? null;
    const isError = activeStep?.event === 'error';
    const inlineText = buildInlineSummary(activeStep);

    view.dispatch({
      effects: setDebugStateEffect.of({
        activeLine,
        isError,
        inlineText,
        breakpoints
      })
    });

    if (activeLine && activeLine >= 1 && activeLine <= view.state.doc.lines) {
      const linePos = view.state.doc.line(activeLine).from;
      view.dispatch({
        effects: EditorView.scrollIntoView(linePos, { y: 'nearest' })
      });
    }
  }, [trace, currentStepIdx, breakpoints]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="cs-pane-header">
        <div className="cs-editor-file-meta">
          <select
            className="cs-select cs-language-select"
            value={language}
            onChange={(e) => setLanguage(e.target.value as LanguageId)}
            aria-label="Programming language"
          >
            <option value="cpp">C++ 17</option>
            <option value="c">C</option>
            <option value="python">Python 3</option>
          </select>
          <span className="cs-editor-filename mono" title={fileName}>{fileName}</span>
        </div>
        <span className="cs-editor-hint">Click line number to add a breakpoint</span>
      </div>
      <div ref={hostRef} style={{ flex: 1, minHeight: 0, overflow: 'hidden' }} />
    </div>
  );
};
