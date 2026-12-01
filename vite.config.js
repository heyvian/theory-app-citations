import { defineConfig } from 'vite';
import { createReadStream, existsSync } from 'node:fs';
import { cp, mkdir } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';

const staticAssets = new Map([
  ['/pdfjs/cmaps/', 'node_modules/pdfjs-dist/cmaps'],
  ['/pdfjs/standard_fonts/', 'node_modules/pdfjs-dist/standard_fonts'],
  ['/pdfjs/wasm/', 'node_modules/pdfjs-dist/wasm'],
  ['/ocr/eng.traineddata.gz', 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
  ['/ocr/tesseract-core-lstm.wasm.js', 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js'],
]);
const types = { '.js': 'text/javascript', '.wasm': 'application/wasm', '.gz': 'application/octet-stream' };

let outputDirectory;

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  plugins: [{
    name: 'pdf-and-ocr-assets',
    configResolved(config) {
      outputDirectory = config.build.outDir;
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = new URL(request.url, 'http://localhost').pathname;
        for (const [prefix, source] of staticAssets) {
          if (!path.startsWith(prefix)) continue;
          const file = prefix.endsWith('/') ? join(source, basename(path)) : source;
          if (!extname(file) || !existsSync(file)) return next();
          response.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
          return createReadStream(file).pipe(response);
        }
        next();
      });
    },
    async closeBundle() {
      for (const [path, source] of staticAssets) {
        const destination = join(outputDirectory, path.slice(1));
        await mkdir(join(destination, '..'), { recursive: true });
        await cp(source, destination, { recursive: true });
      }
    },
  }],
});
