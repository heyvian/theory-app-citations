import { readFile } from 'node:fs/promises';
import { env, pipeline } from '@huggingface/transformers';

if (process.env.MARGIN_MODEL_DIR) {
  env.localModelPath = process.env.MARGIN_MODEL_DIR;
  env.allowRemoteModels = false;
}
const topics = JSON.parse(await readFile(new URL('./research-topics.json', import.meta.url), 'utf8'));
const model = await pipeline('feature-extraction', 'Xenova/bge-small-en-v1.5', { dtype: 'q8', device: 'cpu' });
const vectors = await model(topics.map(([, , description]) =>
  'Represent this sentence for searching relevant passages: ' + description), { pooling: 'cls', normalize: true });
console.log(JSON.stringify(vectors.tolist()));
await model.dispose();
