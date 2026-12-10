import { loadMask } from './globe';

// Pinta el mapamundi fuera del hilo principal, para no congelar la pantalla
loadMask()
  .then((mask) => (self as unknown as Worker).postMessage(mask, [mask]))
  .catch(() => self.postMessage(null));
