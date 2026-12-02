import { fetchCourseAsset } from './course-assets.js';
import { courseEdition } from './source-editions.js';

const catalog = document.querySelector('meta[name="margin-course-library"]');
export const courseCatalogURL = catalog?.content;
export const courseIndexURL = courseCatalogURL
  ? new URL('semantic-index.json', new URL(courseCatalogURL, document.baseURI)).href
  : undefined;

const metadataKey = 'margin-course-citations-v1';
if (location.hash.startsWith('#course-key=')) {
  history.replaceState(history.state, '', location.pathname + location.search);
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
  const data = await fetchCourseAsset(courseCatalogURL);
  if (data.version !== 1 || !Array.isArray(data.readings)) throw new Error('The preloaded course library is unavailable.');
  const overrides = courseMetadata();
  return data.readings.map(reading => {
    const override = overrides[reading.id];
    return {
      ...reading,
      course: true,
      hasOverride: Boolean(override),
      meta: {
        ...reading.meta, ...courseEdition(reading.fileName), ...override,
        session: override?.session?.trim() || reading.meta.session,
      },
    };
  });
}

export function saveCourseMetadata(reading) {
  localStorage.setItem(metadataKey, JSON.stringify({ ...courseMetadata(), [reading.id]: reading.meta }));
}
