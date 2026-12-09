import type { AppConfig } from '../config.js';
import type { QvacPsyProvider } from '../types/qvac.js';
import { LocalQvacPsyProvider } from './localQvacProvider.js';
import { StubQvacPsyProvider } from './stubProvider.js';

export function createQvacPsyProvider(config: AppConfig['qvac']): QvacPsyProvider {
  if (config.runtimeMode === 'local') {
    return new LocalQvacPsyProvider(config);
  }
  return new StubQvacPsyProvider(config);
}
