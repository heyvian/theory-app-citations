import { generateOutline, searchPassages } from './outline.js';

let readings;
self.onmessage = ({ data }) => {
  try {
    readings = data.readings ?? readings;
    const result = data.search
      ? searchPassages(data.query, readings, (progress, total) => self.postMessage({ progress, total }))
      : generateOutline(data.query, readings, data.semantic, data.answers);
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
