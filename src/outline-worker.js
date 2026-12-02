import { generateOutline, searchPassages } from './outline.js';

let readings;
let guide;
self.onmessage = ({ data }) => {
  try {
    readings = data.readings ?? readings;
    guide = data.guide ?? guide;
    const result = data.search
      ? searchPassages(data.query, readings, (progress, total) => self.postMessage({ progress, total }))
      : generateOutline(data.query, readings, data.semantic, data.answers, guide);
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
