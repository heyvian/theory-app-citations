import { CreateMLCEngine } from '@mlc-ai/web-llm';
import { remainingDownload } from './model-downloads.js';

let engine;
self.onmessage = async ({ data: { instructions, input } }) => {
  try {
    engine ??= await CreateMLCEngine('Qwen2.5-3B-Instruct-q4f16_1-MLC', {
      initProgressCallback(report) {
        const downloading = /fetching param cache/i.test(report.text);
        self.postMessage({
          progress: downloading ? 'Downloading the desktop connection model…' : 'Loading the desktop connection model…',
          detail: downloading ? remainingDownload(report.progress, report.timeElapsed) : '',
          completed: report.progress, total: 1,
        });
      },
    });
    self.postMessage({ progress: 'Connecting your ideas to the readings…' });
    const response = await engine.chat.completions.create({
      messages: [{ role: 'system', content: instructions }, { role: 'user', content: input }],
      temperature: 0.3,
      max_tokens: 1050,
      response_format: { type: 'json_object' },
    });
    self.postMessage({ result: response.choices[0]?.message.content || '' });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
