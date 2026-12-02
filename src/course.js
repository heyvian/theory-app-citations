import { fetchCourseAsset } from './course-assets.js';
import { courseEdition } from './source-editions.js';

const catalog = document.querySelector('meta[name="margin-course-library"]');

export const courseCatalogURL = catalog?.content;
const encrypted = catalog?.hasAttribute('data-encrypted');
const indexURL = courseCatalogURL
  ? new URL(encrypted ? 'semantic-index.enc' : 'semantic-index.json', new URL(courseCatalogURL, document.baseURI)).href
  : undefined;

const unlockStorage = 'margin-course-unlock-v1';
const metadataKey = 'margin-course-citations-v1';
const unlockPrefix = '#course-key=';
let linkKey;
let activeKey;
if (encrypted && location.hash.startsWith(unlockPrefix)) {
  linkKey = location.hash.slice(unlockPrefix.length);
  history.replaceState(history.state, '', location.pathname + location.search);
}

export class CourseUnlockError extends Error {}

async function unlockKey() {
  let token = linkKey;
  if (token === undefined) {
    try { token = localStorage.getItem(unlockStorage); } catch { /* This browser can still use the unlock link. */ }
  }
  if (!token) throw new CourseUnlockError('Open your private GitHub Pages unlock link to load the course readings.');
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new CourseUnlockError('This unlock link is incomplete. Open the full link to load the course readings.');
  }
  const raw = Uint8Array.from(atob(token.replace(/-/g, '+').replace(/_/g, '/') + '='), char => char.charCodeAt(0));
  return {
    token,
    key: await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']),
  };
}

export function courseIndexAccess() {
  return encrypted && !activeKey ? {} : { url: indexURL, key: activeKey };
}

function courseMetadata() {
  try {
    return JSON.parse(localStorage.getItem(metadataKey)) || {};
  } catch {
    return {};
  }
}

export async function loadCourseReadings() {
  if (!courseCatalogURL) return [];
  const access = encrypted ? await unlockKey() : undefined;
  let data;
  try {
    data = await fetchCourseAsset(courseCatalogURL, access?.key);
  } catch (error) {
    if (encrypted && error.name === 'OperationError') {
      throw new CourseUnlockError('Open the current private GitHub Pages unlock link to load this course library.');
    }
    throw error;
  }
  if (data.version !== 1 || !Array.isArray(data.readings)) throw new Error('The preloaded course library is unavailable.');
  if (access) {
    activeKey = access.key;
    try { localStorage.setItem(unlockStorage, access.token); } catch { /* The library stays open in this tab. */ }
  }
  const overrides = courseMetadata();
  return data.readings.map(reading => ({ ...reading, course: true, hasOverride: Boolean(overrides[reading.id]), meta: { ...reading.meta, ...courseEdition(reading.fileName), ...overrides[reading.id] } }));
}

export function saveCourseMetadata(reading) {
  localStorage.setItem(metadataKey, JSON.stringify({ ...courseMetadata(), [reading.id]: reading.meta }));
}
