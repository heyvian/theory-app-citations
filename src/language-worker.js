import { env, pipeline } from '@huggingface/transformers';

env.allowLocalModels = false;
env.backends.onnx.wasm.numThreads = 1;

let model;
const cache = new Map();
const courseIndexes = new Map();

async function courseIndex(path) {
  if (!path) return [];
  if (!courseIndexes.has(path)) {
    const pending = fetch(path).then(async response => {
      if (!response.ok) throw new Error('Could not open the prebuilt semantic index.');
      const data = await response.json();
      if (data.version !== 1 || !Array.isArray(data.index)) throw new Error('Invalid prebuilt semantic index.');
      return data.index.map(([readingId, page, start, end, encoded, scale]) => [
        readingId, page, start, end, Int8Array.from(atob(encoded), byte => byte.charCodeAt(0)), scale,
      ]);
    }).catch(error => {
      courseIndexes.delete(path);
      throw error;
    });
    courseIndexes.set(path, pending);
  }
  return courseIndexes.get(path);
}

async function embed(extractor, passages) {
  const result = await extractor(passages, { pooling: 'cls', normalize: true });
  return result.tolist();
}

self.onmessage = async ({ data: { queries, passages, indexURL } }) => {
  try {
    model ??= pipeline('feature-extraction', 'Xenova/bge-small-en-v1.5', { dtype: 'q8', device: 'wasm' });
    const [extractor, prebuiltIndex] = await Promise.all([model, courseIndex(indexURL)]);
    const queryVectors = await embed(extractor, queries.map(query =>
      'Represent this sentence for searching relevant passages: ' + query));
    const similarities = (vector, scale = 1) => queryVectors.map(queryVector =>
      vector.reduce((sum, value, index) => sum + value * queryVector[index], 0) * scale);
    const bestScore = values => values[0] * 0.46 + Math.max(...values) * 0.54;
    const remaining = passages.filter(passage => !cache.has(passage.key));
    for (let index = 0; index < remaining.length; index += 12) {
      const batch = remaining.slice(index, index + 12);
      const vectors = await embed(extractor, batch.map(passage => passage.text));
      for (const [position, passage] of batch.entries()) cache.set(passage.key, vectors[position]);
      self.postMessage({ progress: Math.min(index + batch.length, remaining.length), total: remaining.length });
    }
    const scores = passages.map(passage => [passage.key, similarities(cache.get(passage.key))]);
    const courseScores = prebuiltIndex.map(([readingId, page, start, end, vector, scale]) => ({
      readingId, page, start, end, similarities: similarities(vector, scale),
    }));
    const bestCourse = new Set(courseScores.toSorted((a, b) =>
      bestScore(b.similarities) - bestScore(a.similarities)).slice(0, 62));
    for (let index = 1; index < queryVectors.length; index++) {
      courseScores.toSorted((a, b) => b.similarities[index] - a.similarities[index])
        .slice(0, 22).forEach(item => bestCourse.add(item));
    }
    self.postMessage({ scores, courseScores: [...bestCourse] });
  } catch (error) {
    model = undefined;
    self.postMessage({ error: error.message });
  }
};
