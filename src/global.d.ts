import type { CodeSpecsAPI } from './shared/traceSchema';

declare global {
  interface Window {
    codespecs?: CodeSpecsAPI;
  }
}
