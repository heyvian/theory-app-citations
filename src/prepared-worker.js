import { fetchCourseAsset } from './course-assets.js';
import { createCourseMatcher } from './course-retrieval.js';

let matcher;
self.onmessage = async ({ data: { queries, passages, indexURL } }) => {
  try {
    matcher ??= fetchCourseAsset(indexURL).then(createCourseMatcher);
    const match = await matcher;
    const result = match(queries, passages, (progress, completed, total) =>
      self.postMessage({ progress, completed, total, unit: 'passages' }));
    self.postMessage({ result });
  } catch (error) {
    matcher = undefined;
    self.postMessage({ error: error.message });
  }
};
