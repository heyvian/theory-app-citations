export const courseCatalogURL = document.querySelector('meta[name="margin-course-library"]')?.content;
export const courseIndexURL = courseCatalogURL
  ? new URL('semantic-index.json', new URL(courseCatalogURL, document.baseURI)).href
  : undefined;

const metadataKey = 'margin-course-citations-v1';

function courseMetadata() {
  try {
    return JSON.parse(localStorage.getItem(metadataKey)) || {};
  } catch {
    return {};
  }
}

export async function loadCourseReadings() {
  if (!courseCatalogURL) return [];
  const response = await fetch(courseCatalogURL);
  if (!response.ok) throw new Error('The preloaded course library returned HTTP ' + response.status + '.');
  const data = await response.json();
  if (data.version !== 1 || !Array.isArray(data.readings)) throw new Error('The preloaded course library is unavailable.');
  const overrides = courseMetadata();
  return data.readings.map(reading => ({ ...reading, course: true, hasOverride: Boolean(overrides[reading.id]), meta: { ...reading.meta, ...overrides[reading.id] } }));
}

export function saveCourseMetadata(reading) {
  localStorage.setItem(metadataKey, JSON.stringify({ ...courseMetadata(), [reading.id]: reading.meta }));
}
