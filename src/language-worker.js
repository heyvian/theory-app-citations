import { env, pipeline } from '@huggingface/transformers';

env.allowLocalModels = false;
env.backends.onnx.wasm.numThreads = 1;

let model;
const cache = new Map();

async function embed(extractor, passages) {
  const result = await extractor(passages, { pooling: 'mean', normalize: true });
  return result.tolist();
}

self.onmessage = async ({ data: { query, passages } }) => {
  try {
    model ??= pipeline('feature-extraction', 'Xenova/bge-small-en-v1.5', { dtype: 'q8', device: 'wasm' });
    const extractor = await model;
    const [queryVector] = await embed(extractor, ['Represent this sentence for searching relevant passages: ' + query]);
    const remaining = passages.filter(passage => !cache.has(passage.key));
    for (let index = 0; index < remaining.length; index += 12) {
      const batch = remaining.slice(index, index + 12);
      const vectors = await embed(extractor, batch.map(passage => passage.text));
      for (const [position, passage] of batch.entries()) cache.set(passage.key, vectors[position]);
      self.postMessage({ progress: Math.min(index + batch.length, remaining.length), total: remaining.length });
    }
    const scores = passages.map(passage => {
      const vector = cache.get(passage.key);
      const score = vector.reduce((sum, value, index) => sum + value * queryVector[index], 0);
      return [passage.key, score];
    });
    self.postMessage({ scores });
  } catch (error) {
    model = undefined;
    self.postMessage({ error: error.message });
  }
};
