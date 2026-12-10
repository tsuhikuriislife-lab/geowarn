import { useCallback, useEffect, useState } from 'react';
import { fetchVisits, isRejected, putVisit } from '../services/api';
import { mergeVisits, readQueue, writeQueue, type Visit } from './visits';

const REFRESH_MS = 30_000;

/** Visitas compartidas. Sin internet se guardan en el celular y se envían al volver. */
export function useVisits(enabled: boolean) {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [unsent, setUnsent] = useState(0);
  const [error, setError] = useState('');

  const sync = useCallback(async () => {
    for (const visit of readQueue()) {
      try {
        await putVisit(visit);
      } catch (reason) {
        if (!isRejected(reason)) break; // sin conexión: se intenta luego
        setError('El servidor no aceptó una visita. Revisa la fecha y regístrala otra vez.');
      }
      // Solo si no cambió mientras se enviaba
      writeQueue(readQueue().filter((v) => JSON.stringify(v) !== JSON.stringify(visit)));
    }
    const server = await fetchVisits().catch(() => null);
    const queue = readQueue();
    setUnsent(queue.length);
    setVisits((current) => mergeVisits(server ?? current, queue));
  }, []);

  useEffect(() => {
    if (!enabled) {
      setVisits([]);
      return;
    }
    const run = () => void sync();
    run();
    const timer = window.setInterval(run, REFRESH_MS);
    window.addEventListener('online', run);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', run);
    };
  }, [enabled, sync]);

  const save = useCallback(
    (visit: Visit) => {
      setError('');
      writeQueue([...readQueue().filter((v) => v.id !== visit.id), visit]);
      setVisits((current) => mergeVisits(current, [visit]));
      void sync();
    },
    [sync]
  );

  return { visits, unsent, error, save };
}
