import { useState } from 'react';
import { MapPin, UserPlus } from 'lucide-react';
import { addFamily } from '../services/api';
import type { FamilyAccess } from '../types/community';

interface AddFamilyProps {
  point: { lat: number; lng: number } | null;
  picking: boolean;
  onPick: () => void;
  onAdded: (access: FamilyAccess) => void;
}

/** Crea el acceso de una familia: su código de casa y su clave. */
export function AddFamily({ point, picking, onPick, onAdded }: AddFamilyProps) {
  const [isNew, setIsNew] = useState(false);
  const [house, setHouse] = useState('');
  const [barrio, setBarrio] = useState('');
  const [access, setAccess] = useState<FamilyAccess | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = isNew ? point !== null && barrio.trim().length >= 3 : house.trim() !== '';

  return (
    <details className="plan-zone add-family">
      <summary><UserPlus size={17} aria-hidden="true" /><span className="zone-text"><strong>Agregar familia</strong><small>Crea su código y su clave para entrar</small></span></summary>
      <form
        className="report-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready || busy) return;
          setBusy(true);
          const result = await addFamily(
            isNew && point ? { nueva: { barrio: barrio.trim(), latitud: point.lat, longitud: point.lng } } : { id_inmueble: house.trim() }
          );
          setBusy(false);
          if ('error' in result) {
            setAccess(null);
            setError(result.error);
            return;
          }
          setError('');
          setAccess(result);
          setHouse('');
          setBarrio('');
          onAdded(result);
        }}
      >
        <div className="order-switch" role="group" aria-label="Tipo de casa">
          <button type="button" aria-pressed={!isNew} onClick={() => setIsNew(false)}>Ya está en el mapa</button>
          <button type="button" aria-pressed={isNew} onClick={() => setIsNew(true)}>Casa nueva</button>
        </div>
        {isNew ? (
          <>
            <button type="button" className={`btn-sm ${picking ? 'btn-active' : ''}`} onClick={onPick}>
              <MapPin size={14} /> {picking ? 'Pulsa el lugar en el mapa…' : point ? 'Punto marcado · cambiar' : 'Marcar en el mapa'}
            </button>
            <label className="form-field">
              <span>Barrio</span>
              <input value={barrio} maxLength={60} onChange={(e) => setBarrio(e.target.value)} />
            </label>
          </>
        ) : (
          <label className="form-field">
            <span>Código de la casa</span>
            <input placeholder="Ej.: 483" value={house} onChange={(e) => setHouse(e.target.value)} />
          </label>
        )}
        <button type="submit" className="btn-sm btn-primary" disabled={!ready || busy}><UserPlus size={14} /> {busy ? 'Creando…' : 'Crear acceso'}</button>
        {error && <p className="form-message" role="alert">{error}</p>}
        {access && (
          <div className="family-access" role="status">
            <span>Código <b>{access.id_inmueble}</b></span>
            <span>Clave <b>{access.clave}</b></span>
            <small>Entrégalos solo a esa familia. Entra con «Soy familia».</small>
          </div>
        )}
      </form>
    </details>
  );
}
