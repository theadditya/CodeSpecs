import { spawn } from 'child_process';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import type { ExecutionTrace, TraceRequest } from '../../src/shared/traceSchema';
import { resolveRunnerScript } from './scriptResolver';
import { buildAugmentedEnv, resolvePythonCommand } from './toolchainResolver';

export async function runPythonTrace(request: TraceRequest): Promise<ExecutionTrace> {
  const pyCmd = await resolvePythonCommand();
  if (!pyCmd) {
    return {
      schemaVersion: 1,
      language: 'python',
      steps: [],
      compileError: 'CodeSpecs could not start Python 3. Try the official bundled release again, or install Python 3 and restart the app.'
    };
  }

  const workDir = await mkdtemp(join(tmpdir(), 'codespecs-py-'));
  const sourceFile = join(workDir, 'main.py');

  try {
    await writeFile(sourceFile, request.code, 'utf-8');
    const tracerScript = await resolveRunnerScript('codespecs_py_tracer.py');
    const maxSteps = request.maxSteps ?? 1200;
    const timeoutMs = request.timeoutMs ?? 6000;

    return await new Promise<ExecutionTrace>((resolvePromise) => {
      const proc = spawn(pyCmd.bin, [...pyCmd.prefixArgs, tracerScript, sourceFile, String(maxSteps)], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: buildAugmentedEnv()
      });

      let stdout = '';
      let stderr = '';
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        proc.kill('SIGTERM');
      }, timeoutMs);

      proc.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf-8');
      });
      proc.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf-8');
      });

      if (request.stdin) {
        proc.stdin.write(request.stdin);
      }
      proc.stdin.end();

      proc.on('close', () => {
        clearTimeout(timer);
        const marker = 'CODESPECS_TRACE:';
        const idx = stdout.lastIndexOf(marker);
        if (idx !== -1) {
          try {
            const parsed = JSON.parse(stdout.slice(idx + marker.length).trim()) as Partial<ExecutionTrace>;
            resolvePromise({
              schemaVersion: 1,
              language: 'python',
              steps: parsed.steps ?? [],
              truncatedReason: timedOut ? 'timeout' : (parsed.truncatedReason ?? null),
              compileError: parsed.compileError
            });
            return;
          } catch {
            // fall through
          }
        }

        if (timedOut) {
          resolvePromise({
            schemaVersion: 1,
            language: 'python',
            steps: [],
            truncatedReason: 'timeout',
            compileError: 'Python execution timed out.'
          });
          return;
        }

        resolvePromise({
          schemaVersion: 1,
          language: 'python',
          steps: [],
          compileError: stderr.trim() || 'Python tracer failed to produce output.'
        });
      });

      proc.on('error', (err) => {
        clearTimeout(timer);
        resolvePromise({
          schemaVersion: 1,
          language: 'python',
          steps: [],
          compileError: err.message
        });
      });
    });
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
