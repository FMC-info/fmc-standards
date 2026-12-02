/**
 * Minuti in "h:mm" (es. 90 -> "1:30"), come nelle ore rendicontate.
 * I valori negativi tengono il segno davanti; i decimali si arrotondano al minuto.
 */
export function formatDuration(minutes: number): string {
  const total = Math.round(Math.abs(minutes));
  const sign = minutes < 0 && total > 0 ? '-' : '';
  const hours = Math.floor(total / 60);
  const rest = String(total % 60).padStart(2, '0');
  return `${sign}${hours}:${rest}`;
}
