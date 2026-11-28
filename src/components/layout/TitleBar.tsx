import React, { useState, useRef, useEffect } from 'react';
import {
  Play,
  Pause,
  StepForward,
  StepBack,
  RotateCcw,
  FolderOpen,
  Save,
  BookOpen,
  Loader2,
  Cpu
} from 'lucide-react';
import { useWorkbenchStore } from '../../store/workbenchStore';
import { SNIPPET_LIBRARY } from '../../templates/snippetLibrary';
import type { LanguageId } from '../../shared/traceSchema';

const SPEED_OPTIONS = [0.25, 0.5, 1, 2, 4];

export const TitleBar: React.FC = () => {
  const {
    language,
    fileName,
    code,
    trace,
    currentStepIdx,
    isRunning,
    isPlaying,
    playbackSpeed,
    toolchains,
    setLanguage,
    setCode,
    setFileName,
    loadTemplate,
    runCurrentCode,
    stepForward,
    stepBackward,
    togglePlay,
    setStepIdx,
    setPlaybackSpeed
  } = useWorkbenchStore();

  const [showTemplates, setShowTemplates] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setShowTemplates(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const totalSteps = trace?.steps.length ?? 0;

  const handleOpenFile = async () => {
    if (!window.codespecs) return;
    const res = await window.codespecs.openFile();
    if (!res.canceled && res.content !== undefined && res.filePath) {
      const ext = res.filePath.split('.').pop()?.toLowerCase();
      let lang: LanguageId = language;
      if (ext === 'c') lang = 'c';
      else if (ext === 'cpp' || ext === 'cc' || ext === 'cxx') lang = 'cpp';
      else if (ext === 'py') lang = 'python';
      else if (ext === 'js' || ext === 'mjs') lang = 'javascript';
      useWorkbenchStore.setState({
        language: lang,
        code: res.content,
        fileName: res.filePath.split(/[\\/]/).pop() || res.filePath,
        trace: null,
        currentStepIdx: 0,
        isPlaying: false
      });
    }
  };

  const handleSaveFile = async () => {
    if (!window.codespecs) return;
    const res = await window.codespecs.saveFile({ content: code, defaultName: fileName });
    if (!res.canceled && res.filePath) {
      setFileName(res.filePath.split(/[\\/]/).pop() || res.filePath);
    }
  };

  const toolchainReady = (() => {
    if (!toolchains) return true;
    if (language === 'c') {
      return (toolchains.gcc && toolchains.gdb) || (Boolean(toolchains.clang) && Boolean(toolchains.lldb));
    }
    if (language === 'cpp') {
      return (toolchains.gpp && toolchains.gdb) || (Boolean(toolchains.clangpp) && Boolean(toolchains.lldb));
    }
    if (language === 'python') return toolchains.python3;
    return toolchains.node;
  })();

  const categories = ['Data Structures', 'Algorithms', 'Memory & Pointers'] as const;

  return (
    <header className="cs-titlebar">
      {/* Left: Brand & Source File */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div className="cs-brand" title="CodeSpecs — Live Program & Memory Visualizer">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <rect x="2.5" y="2.5" width="19" height="19" rx="4" stroke="#3B82F6" strokeWidth="1.8" />
            <circle cx="8" cy="12" r="2.2" fill="#E6EDF3" />
            <circle cx="16" cy="8" r="2.2" fill="#10B981" />
            <circle cx="16" cy="16" r="2.2" fill="#3B82F6" />
            <path d="M10.2 11.2L13.8 8.8M10.2 12.8L13.8 15.2" stroke="#8B949E" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <span>CodeSpecs</span>
        </div>

        <div className="cs-divider-v" />

        <select
          className="cs-select"
          value={language}
          onChange={(e) => setLanguage(e.target.value as LanguageId)}
          aria-label="Language"
        >
          <option value="cpp">C++ 17</option>
          <option value="c">C</option>
          <option value="python">Python 3</option>
          <option value="javascript">JavaScript</option>
        </select>

        <span className="mono" style={{ color: 'var(--text-secondary)', fontSize: 11.5 }}>
          {fileName}
        </span>

        {!toolchainReady && (
          <span
            className="cs-badge"
            style={{ color: 'var(--accent-red)', borderColor: 'rgba(239,68,68,0.4)' }}
            title="Required compiler/debugger binary not detected on PATH"
          >
            Toolchain missing
          </span>
        )}
      </div>

      {/* Center: Execution Transport */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <button
          className="cs-btn cs-btn-primary"
          onClick={() => void runCurrentCode()}
          disabled={isRunning}
          title="Trace Execution (F5 / Ctrl+Enter)"
        >
          {isRunning ? <Loader2 size={13} className="spin" /> : <Cpu size={13} />}
          <span>{isRunning ? 'Tracing…' : 'Trace Code'}</span>
        </button>

        <div className="cs-divider-v" />

        <button
          className="cs-btn cs-btn-icon"
          onClick={() => setStepIdx(0)}
          disabled={totalSteps === 0 || currentStepIdx === 0}
          title="Reset to Step 0"
        >
          <RotateCcw size={13} />
        </button>

        <button
          className="cs-btn cs-btn-icon"
          onClick={stepBackward}
          disabled={totalSteps === 0 || currentStepIdx === 0}
          title="Step Back (←)"
        >
          <StepBack size={13} />
        </button>

        <button
          className={`cs-btn ${isPlaying ? 'cs-btn-active' : ''}`}
          onClick={togglePlay}
          disabled={totalSteps === 0}
          title="Play / Pause (Space)"
        >
          {isPlaying ? <Pause size={13} /> : <Play size={13} />}
          <span>{isPlaying ? 'Pause' : 'Play'}</span>
        </button>

        <button
          className="cs-btn cs-btn-icon"
          onClick={stepForward}
          disabled={totalSteps === 0 || currentStepIdx >= totalSteps - 1}
          title="Step Forward (→)"
        >
          <StepForward size={13} />
        </button>

        <select
          className="cs-select mono"
          value={playbackSpeed}
          onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
          title="Playback Speed"
        >
          {SPEED_OPTIONS.map((sp) => (
            <option key={sp} value={sp}>
              {sp}x
            </option>
          ))}
        </select>

        <div
          className="cs-badge mono"
          style={{ minWidth: 86, justifyContent: 'center', color: 'var(--text-primary)' }}
        >
          {totalSteps > 0 ? `Step ${currentStepIdx + 1}/${totalSteps}` : 'Idle'}
        </div>
      </div>

      {/* Right: File & Library */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, position: 'relative' }} ref={popRef}>
        <button className="cs-btn" onClick={() => setShowTemplates((v) => !v)} title="Load Starter Snippet">
          <BookOpen size={13} />
          <span>Snippets</span>
        </button>
        <button className="cs-btn cs-btn-icon" onClick={() => void handleOpenFile()} title="Open File">
          <FolderOpen size={13} />
        </button>
        <button className="cs-btn cs-btn-icon" onClick={() => void handleSaveFile()} title="Save File">
          <Save size={13} />
        </button>

        {showTemplates && (
          <div className="cs-popover">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '4px 6px 8px',
                borderBottom: '1px solid var(--border-hairline)',
                marginBottom: 6
              }}
            >
              <span style={{ fontWeight: 600, fontSize: 12 }}>Snippet Library</span>
              <span style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>Write or edit any code</span>
            </div>
            {categories.map((cat) => (
              <div key={cat} style={{ marginBottom: 10 }}>
                <div
                  style={{
                    fontSize: 10,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    color: 'var(--text-muted)',
                    padding: '4px 6px'
                  }}
                >
                  {cat}
                </div>
                {SNIPPET_LIBRARY.filter((t) => t.category === cat).map((tpl) => (
                  <button
                    key={tpl.id}
                    onClick={() => {
                      loadTemplate(tpl.id);
                      setShowTemplates(false);
                    }}
                    style={{
                      display: 'block',
                      width: '100%',
                      textAlign: 'left',
                      padding: '6px 8px',
                      borderRadius: 4,
                      border: '1px solid transparent',
                      background: 'transparent',
                      color: 'var(--text-primary)',
                      cursor: 'pointer'
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'var(--bg-hover)';
                      e.currentTarget.style.borderColor = 'var(--border-hairline)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent';
                      e.currentTarget.style.borderColor = 'transparent';
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontWeight: 500, fontSize: 12 }}>{tpl.title}</span>
                      <span className="cs-badge" style={{ fontSize: 9.5 }}>
                        {tpl.language.toUpperCase()}
                      </span>
                    </div>
                    <div style={{ color: 'var(--text-secondary)', fontSize: 11, marginTop: 2 }}>
                      {tpl.description}
                    </div>
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </header>
  );
};
