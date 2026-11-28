import { execFile } from 'child_process';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { promisify } from 'util';
import type { ExecutionTrace, TraceRequest } from '../../src/shared/traceSchema';
import { resolveRunnerScript } from './scriptResolver';
import { buildAugmentedEnv, resolveCppToolchain } from './toolchainResolver';

const execFileAsync = promisify(execFile);

export async function runCppTrace(request: TraceRequest): Promise<ExecutionTrace> {
  const isC = request.language === 'c';
  const toolchain = await resolveCppToolchain(isC ? 'c' : 'cpp');
  const compiler = toolchain.compiler;
  if (!toolchain.debuggerReady) {
    return {
      schemaVersion: 1,
      language: request.language,
      steps: [],
      compileError:
        'CodeSpecs could not find a working C/C++ compiler and debugger. Windows release builds include these tools. On Linux, install GCC/G++ with GDB Python support (or Clang/LLDB); on macOS, install Xcode Command Line Tools. Then restart CodeSpecs.'
    };
  }
  const ext = isC ? 'c' : 'cpp';
  const workDir = await mkdtemp(join(tmpdir(), 'codespecs-cpp-'));

  const sourceFile = join(workDir, `main.${ext}`);
  const binaryFile = join(workDir, process.platform === 'win32' ? 'program.exe' : 'program');
  const stdinFile = join(workDir, 'stdin.txt');
  const stdoutFile = join(workDir, 'stdout.txt');

  try {
    await Promise.all([
      writeFile(sourceFile, request.code, 'utf-8'),
      writeFile(stdinFile, request.stdin ?? '', 'utf-8'),
      writeFile(stdoutFile, '', 'utf-8')
    ]);

    const compileArgs = isC
      ? ['-g', '-O0', '-fno-omit-frame-pointer', sourceFile, '-o', binaryFile]
      : ['-std=c++17', '-g', '-O0', '-fno-omit-frame-pointer', sourceFile, '-o', binaryFile];

    try {
      await execFileAsync(compiler, compileArgs, {
        timeout: request.timeoutMs ?? 6000,
        env: buildAugmentedEnv()
      });
    } catch (err: unknown) {
      const e = err as { stderr?: string; message?: string };
      return {
        schemaVersion: 1,
        language: request.language,
        steps: [],
        compileError: e.stderr?.trim() || e.message || `${compiler} compilation failed`
      };
    }

    const dbgConfig = JSON.stringify({
      sourceFile,
      stdinFile,
      stdoutFile,
      maxSteps: request.maxSteps ?? 1200
    });

    const isLldb = toolchain.debugger === 'lldb';
    const scriptName = isLldb ? 'codespecs_lldb.py' : 'codespecs_gdb.py';
    const dbgScript = await resolveRunnerScript(scriptName);
    const dbgBin = isLldb ? 'lldb' : 'gdb';
    const dbgArgs = isLldb
      ? [
          '--batch',
          '-o',
          `command script import "${dbgScript.replace(/\\/g, '/')}"`,
          '-o',
          'script codespecs_lldb.run_codespecs()',
          binaryFile
        ]
      : ['-batch', '-nx', '-x', dbgScript, binaryFile];

    try {
      const { stdout, stderr } = await execFileAsync(dbgBin, dbgArgs, {
        timeout: request.timeoutMs ?? 6000,
        maxBuffer: 32 * 1024 * 1024,
        env: {
          ...buildAugmentedEnv(),
          CODESPECS_GDB_CONFIG: dbgConfig,
          CODESPECS_LLDB_CONFIG: dbgConfig
        }
      });

      const marker = 'CODESPECS_TRACE:';
      const idx = stdout.lastIndexOf(marker);
      if (idx === -1) {
        return {
          schemaVersion: 1,
          language: request.language,
          steps: [],
          compileError: stderr?.trim() || `${dbgBin.toUpperCase()} tracer did not produce trace output.`
        };
      }

      const parsed = JSON.parse(stdout.slice(idx + marker.length).trim()) as Partial<ExecutionTrace>;
      return {
        schemaVersion: 1,
        language: request.language,
        steps: parsed.steps ?? [],
        truncatedReason: parsed.truncatedReason ?? null,
        compileError: parsed.compileError
      };
    } catch (err: unknown) {
      const e = err as { killed?: boolean; signal?: string; stdout?: string; stderr?: string; message?: string };
      if (e.killed || e.signal === 'SIGTERM') {
        return {
          schemaVersion: 1,
          language: request.language,
          steps: [],
          truncatedReason: 'timeout',
          compileError: 'Execution timed out (possible infinite loop or blocking input).'
        };
      }
      return {
        schemaVersion: 1,
        language: request.language,
        steps: [],
        compileError: e.stderr?.trim() || e.message || `${dbgBin.toUpperCase()} execution error`
      };
    }
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
