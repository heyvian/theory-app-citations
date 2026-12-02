import { escapeHtml as escape } from './html.js';

const operations = new Map();

function measurement({ completed, total, unit }) {
  if (!Number.isFinite(completed) || !Number.isFinite(total) || total <= 0) return {};
  const safeCompleted = Math.max(0, Math.min(completed, total));
  const percent = Math.floor(safeCompleted / total * 100);
  return { percent, value: unit ? safeCompleted + ' / ' + total + ' ' + unit : percent + '%' };
}

export function progressMarkup(key, className = '') {
  const task = operations.get(key);
  const { percent, value } = task ? measurement(task) : {};
  const known = percent !== undefined;
  return `<div class="operation-progress ${className}" data-operation="${key}" ${task ? '' : 'hidden'}>
    <div class="operation-heading">
      <strong data-operation-label role="status">${escape(task?.label || '')}</strong>
      <span class="operation-value" data-operation-value ${known ? '' : 'hidden'}>${escape(value || '')}</span>
    </div>
    <div class="operation-track" role="progressbar" aria-label="${escape(task?.label || 'In progress')}" aria-valuemin="0" aria-valuemax="100"
      ${known ? `aria-valuenow="${percent}" aria-valuetext="${escape(value)}" style="--completion:${percent}%"` : ''}>
      <span class="operation-fill"></span>
    </div>
    <p class="operation-detail" data-operation-detail ${task?.detail ? '' : 'hidden'}>${escape(task?.detail || '')}</p>
  </div>`;
}

export function setProgress(key, label, detail = '', counts = {}) {
  if (label) operations.set(key, { ...counts, label, detail });
  else operations.delete(key);
  const { percent, value } = measurement(counts);
  for (const card of document.querySelectorAll('[data-operation="' + key + '"]')) {
    card.hidden = !label;
    if (!label) continue;
    const heading = card.querySelector('[data-operation-label]');
    const counter = card.querySelector('[data-operation-value]');
    const description = card.querySelector('[data-operation-detail]');
    const track = card.querySelector('[role="progressbar"]');
    if (heading.textContent !== label) heading.textContent = label;
    if (description.textContent !== detail) description.textContent = detail;
    description.hidden = !detail;
    counter.textContent = value ?? '';
    counter.hidden = percent === undefined;
    track.setAttribute('aria-label', label);
    if (percent === undefined) {
      track.removeAttribute('aria-valuenow');
      track.removeAttribute('aria-valuetext');
      track.style.removeProperty('--completion');
    } else {
      track.setAttribute('aria-valuenow', percent);
      track.setAttribute('aria-valuetext', value);
      track.style.setProperty('--completion', percent + '%');
    }
  }
}
