import type { ExecutionTrace, LanguageId, TraceRequest } from '../../src/shared/traceSchema';

export interface LanguageRunner {
  readonly languages: readonly LanguageId[];
  run(request: TraceRequest): Promise<ExecutionTrace>;
}
