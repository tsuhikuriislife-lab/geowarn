/** Fechas `AAAA-MM-DD` o `AAAA-MM-DD HH:MM`, en español. */
export function formatDate(value: string): string {
  const [day, time] = value.split(' ');
  const date = new Date(`${day}T${time ?? '00:00'}`);
  if (Number.isNaN(date.getTime())) return value;
  const text = date.toLocaleDateString('es-CO', { weekday: time ? 'short' : undefined, day: 'numeric', month: 'short', year: 'numeric' });
  return time ? `${text}, ${date.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })}` : text;
}

/** Ahora, como `AAAA-MM-DD HH:MM`. */
export const localNow = (): string => new Date().toLocaleString('sv-SE').slice(0, 16);
