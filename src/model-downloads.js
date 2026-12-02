export function remainingDownload(fraction, elapsedSeconds) {
  if (!Number.isFinite(fraction) || fraction < 0.01 || fraction >= 1 ||
      !Number.isFinite(elapsedSeconds) || elapsedSeconds < 2) return '';
  const seconds = elapsedSeconds * (1 - fraction) / fraction;
  if (seconds < 60) return 'About ' + Math.max(5, Math.round(seconds / 5) * 5) + ' seconds left';
  const minutes = Math.round(seconds / 60);
  return 'About ' + minutes + (minutes === 1 ? ' minute left' : ' minutes left');
}
