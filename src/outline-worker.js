import { generateOutline } from './outline.js';

let readings;
self.onmessage = ({ data }) => {
  try {
    readings = data.readings ?? readings;
    const result = generateOutline(data.query, readings, data.semantic, data.answers);
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
