import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { checkToolchains, runTrace } from '../electron/runners/runnerManager';
import { resolveRunnerScript } from '../electron/runners/scriptResolver';
import { buildAugmentedEnv, resolveCppToolchain, resolvePythonCommand } from '../electron/runners/toolchainResolver';
import { computeStepDiff } from '../src/engine/diffEngine';
import { detectLenses } from '../src/engine/lensRegistry';

describe('Language Runners', () => {
  it('traces C++ Linked List insertion with real Node heap pointers and link diffs', async () => {
    const code = `#include <iostream>
using namespace std;

struct Node {
    int data;
    Node* next;
    Node(int v) : data(v), next(nullptr) {}
};

int main() {
    Node* head = new Node(10);
    head->next = new Node(20);
    head->next->next = new Node(40);
    Node* curr = head->next;
    Node* newNode = new Node(30);
    newNode->next = curr->next;
    curr->next = newNode;
    cout << curr->next->data << endl;
    return 0;
}`;

    const trace = await runTrace({ language: 'cpp', code });
    expect(trace.compileError).toBeUndefined();
    expect(trace.steps.length).toBeGreaterThan(5);

    const lastStep = trace.steps[trace.steps.length - 1];
    expect(lastStep.stdout).toContain('30');

    // Verify 4 Node structs exist in heap and link establishment diff is detected
    const structs = Object.values(lastStep.heap).filter((o) => o.shape === 'struct');
    expect(structs.length).toBeGreaterThanOrEqual(4);

    let linkEvents = 0;
    for (let i = 1; i < trace.steps.length; i++) {
      const diff = computeStepDiff(trace.steps[i - 1], trace.steps[i]);
      linkEvents += diff.mutatedFields.filter((m) => m.isLinkEstablished).length;
    }
    expect(linkEvents).toBeGreaterThanOrEqual(2);

    const lenses = detectLenses(lastStep, trace.steps);
    expect(lenses[0].id).toBe('pointer-graph');
  });

  it('captures C++ compile errors cleanly', async () => {
    const trace = await runTrace({
      language: 'cpp',
      code: 'int main() { undeclared_var = 5; return 0; }'
    });
    expect(trace.steps).toHaveLength(0);
    expect(trace.compileError).toBeTruthy();
  });

  it('captures C++ null pointer SIGSEGV without crashing the runner', async () => {
    const code = `struct Node { int v; Node* next; };
int main() {
    Node* p = nullptr;
    int x = p->v;
    return x;
}`;
    const trace = await runTrace({ language: 'cpp', code });
    expect(trace.steps.length).toBeGreaterThan(0);
    const hasErrorStep = trace.steps.some((s) => s.event === 'error' && s.error?.signal === 'SIGSEGV');
    expect(hasErrorStep).toBe(true);
  });

  it('traces Python Linked List & 2D DP matrix with stdin/stdout', async () => {
    const code = `n = int(input())
dp = [[0] * n for _ in range(n)]
for i in range(n):
    dp[i][i] = i + 1
print(dp[1][1])`;

    const trace = await runTrace({ language: 'python', code, stdin: '3\n' });
    expect(trace.compileError).toBeUndefined();
    expect(trace.steps.length).toBeGreaterThan(3);
    const last = trace.steps[trace.steps.length - 1];
    expect(last.stdout.trim()).toBe('2');

    const lenses = detectLenses(last, trace.steps);
    expect(lenses.some((l) => l.id === 'matrix')).toBe(true);
  });

  it('traces JavaScript Linked List & truncates infinite loops at step cap', async () => {
    const llCode = `class Node {
  constructor(v) { this.val = v; this.next = null; }
}
const head = new Node(10);
const n2 = new Node(20);
head.next = n2;
console.log(head.next.val);`;

    const llTrace = await runTrace({ language: 'javascript', code: llCode });
    expect(llTrace.compileError).toBeUndefined();
    const last = llTrace.steps[llTrace.steps.length - 1];
    expect(last.stdout.trim()).toBe('20');
    expect(Object.keys(last.heap).length).toBe(2);

    const infTrace = await runTrace({
      language: 'javascript',
      code: 'let x = 0; while (true) { x++; }',
      maxSteps: 40
    });
    expect(infTrace.truncatedReason).toBe('step_limit');
    expect(infTrace.steps.length).toBe(40);
  });

  it('resolves external runner scripts from packaged resourcesPath when present', async () => {
    const devPy = await resolveRunnerScript('codespecs_py_tracer.py');
    expect(devPy).toContain('codespecs_py_tracer.py');
    const devLldb = await resolveRunnerScript('codespecs_lldb.py');
    expect(devLldb).toContain('codespecs_lldb.py');

    const fakeResources = await mkdtemp(join(tmpdir(), 'codespecs-res-'));
    const scriptsDir = join(fakeResources, 'scripts');
    await mkdir(scriptsDir, { recursive: true });
    const fakeScript = join(scriptsDir, 'codespecs_py_tracer.py');
    await writeFile(fakeScript, '# packaged stub', 'utf-8');

    const proc = process as NodeJS.Process & { resourcesPath?: string };
    const prevResources = proc.resourcesPath;
    proc.resourcesPath = fakeResources;
    try {
      const resolved = await resolveRunnerScript('codespecs_py_tracer.py');
      expect(resolved).toBe(fakeScript);
    } finally {
      proc.resourcesPath = prevResources;
      await rm(fakeResources, { recursive: true, force: true });
    }
  });

  it('detects cross-platform toolchains and augmented env safely', async () => {
    const env = buildAugmentedEnv();
    expect(env.PATH || env.Path).toBeTruthy();

    const py = await resolvePythonCommand();
    expect(py).not.toBeNull();
    expect(py?.version).toMatch(/Python\s+3\./i);

    const cpp = await resolveCppToolchain('cpp');
    expect(['g++', 'clang++']).toContain(cpp.compiler);
    expect(['gdb', 'lldb']).toContain(cpp.debugger);

    const status = await checkToolchains();
    expect(status.python3).toBe(true);
    expect(status.node).toBe(true);
  });
});
