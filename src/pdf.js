import * as pdfjs from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import ocrWorker from 'tesseract.js/dist/worker.min.js?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

const normalize = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const readable = text => (text.match(/[\p{L}\p{N}]/gu) || []).length;
const numberedPage = /^(?:page\s+)?[\[\(—–-]?\s*(\d{1,4})\s*[\]\)—–-]?$/i;

function bounds(items) {
  return {
    left: Math.min(...items.map(item => item.left)),
    top: Math.min(...items.map(item => item.top)),
    right: Math.max(...items.map(item => item.right)),
    bottom: Math.max(...items.map(item => item.bottom)),
  };
}

function getLines(content, viewport) {
  const items = content.items.flatMap(item => {
    const value = normalize(item.str);
    if (!value) return [];
    const transform = pdfjs.Util.transform(viewport.transform, item.transform);
    const style = content.styles[item.fontName] || {};
    const height = Math.hypot(transform[2], transform[3]) || item.height || 10;
    const [x, baseline] = transform.slice(4);
    return [{
      text: value,
      leadingSpace: /^\s/.test(item.str),
      trailingSpace: /\s$/.test(item.str),
      left: x / viewport.width,
      right: (x + item.width * viewport.scale) / viewport.width,
      top: (baseline - height * (style.ascent || 0.85)) / viewport.height,
      bottom: (baseline + height * Math.abs(style.descent || -0.2)) / viewport.height,
      baseline: baseline / viewport.height,
      height: height / viewport.height,
    }];
  });
  items.sort((a, b) => a.baseline - b.baseline || a.left - b.left);

  const rows = [];
  for (const item of items) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0].baseline - item.baseline) < Math.max(0.0027, item.height * 0.30)) {
      row.push(item);
    } else {
      rows.push([item]);
    }
  }

  const lines = rows.flatMap(row => {
    const fragments = [];
    for (const item of row.sort((a, b) => a.left - b.left)) {
      const fragment = fragments.at(-1);
      if (fragment && item.left - fragment.at(-1).right < 0.038) fragment.push(item);
      else fragments.push([item]);
    }
    return fragments.map(fragment => {
      const text = fragment.map((item, index) => {
        const previous = fragment[index - 1];
        return previous && (previous.trailingSpace || item.leadingSpace || item.left - previous.right > 0.0013) ? ' ' + item.text : item.text;
      }).join('');
      return { text, ...bounds(fragment) };
    });
  });

  const mid = lines.filter(line => line.top > 0.10 && line.bottom < 0.90 && readable(line.text) > 12);
  const crossing = mid.filter(line => line.left < 0.47 && line.right > 0.53);
  const left = mid.filter(line => line.right <= 0.55);
  const right = mid.filter(line => line.left >= 0.45);
  if (left.length >= 5 && right.length >= 5 && crossing.length <= mid.length * 0.12) {
    return [
      ...lines.filter(line => line.right <= 0.55),
      ...lines.filter(line => line.left >= 0.45 && line.right > 0.55),
      ...lines.filter(line => line.left < 0.45 && line.right > 0.55),
    ];
  }
  return lines;
}

function extractPageNumber(lines) {
  const candidates = lines.map(line => {
    const zone = line.bottom < 0.14 ? 1 - line.bottom : line.top > 0.85 ? line.top : 0;
    return { zone, value: line.text.match(numberedPage)?.[1] };
  }).filter(candidate => candidate.zone && candidate.value);
  return candidates.sort((a, b) => b.zone - a.zone)[0]?.value;
}

function detectedNumbering(pages) {
  const offsets = new Map();
  for (const page of pages) {
    if (!page.printCandidate) continue;
    const offset = Number(page.printCandidate) - page.number;
    offsets.set(offset, (offsets.get(offset) || 0) + 1);
  }
  const [offset, count] = [...offsets].sort((a, b) => b[1] - a[1])[0] || [];
  return count >= 2 ? offset : null;
}

function documentOptions(blob) {
  return blob.arrayBuffer().then(buffer => ({
    data: new Uint8Array(buffer),
    cMapUrl: new URL('./pdfjs/cmaps/', document.baseURI).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('./pdfjs/standard_fonts/', document.baseURI).href,
    wasmUrl: new URL('./pdfjs/wasm/', document.baseURI).href,
    enableXfa: false,
  }));
}

async function withDocument(blob, callback) {
  const task = pdfjs.getDocument(await documentOptions(blob));
  try {
    return await callback(await task.promise);
  } finally {
    await task.destroy();
  }
}

export async function indexPdf(file, progress) {
  return withDocument(file, async pdf => {
    const [{ info }, pageLabels] = await Promise.all([
      pdf.getMetadata().catch(() => ({ info: {} })),
      pdf.getPageLabels().catch(() => null),
    ]);
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const lines = getLines(await page.getTextContent(), viewport);
      const characterCount = lines.reduce((sum, line) => sum + readable(line.text), 0);
      pages.push({
        number, lines, characterCount,
        label: pageLabels?.[number - 1] || '',
        printCandidate: extractPageNumber(lines),
      });
      page.cleanup();
      progress(number, pdf.numPages);
    }
    const title = normalize(info?.Title);
    const filenameTitle = file.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim();
    const hasTitle = Boolean(title && !/^(untitled|microsoft word|\.\.\.)/i.test(title));
    const authors = normalize(info?.Author);

    return {
      pages,
      fileName: file.name,
      blob: file,
      detectedOffset: detectedNumbering(pages),
      meta: {
        title: hasTitle ? title : filenameTitle,
        authors: /^(author|unknown|admin|user)$/i.test(authors) ? '' : authors,
        kind: 'book',
        assigned: true,
        session: '',
        confirmed: false,
      },
    };
  });
}

export const needsOcr = page => page.characterCount < 36 && !page.ocr;

export async function ocrPdf(reading, progress) {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    workerPath: ocrWorker,
    corePath: new URL('./ocr/tesseract-core-lstm.wasm.js', document.baseURI).href,
    langPath: new URL('./ocr', document.baseURI).href,
    workerBlobURL: false,
    cacheMethod: 'none',
  });
  try {
    return await withDocument(reading.blob, async pdf => {
      const targets = reading.pages.filter(needsOcr);
      const updates = new Map();
      for (const [index, target] of targets.entries()) {
        progress(index + 1, targets.length);
        const nativePage = await pdf.getPage(target.number);
        const viewport = nativePage.getViewport({ scale: 1700 / nativePage.getViewport({ scale: 1 }).width });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await nativePage.render({ canvas, viewport }).promise;
        const { data } = await worker.recognize(canvas, {}, { blocks: true });
        const lines = (data.blocks || []).flatMap(block => block.paragraphs.flatMap(paragraph =>
          paragraph.lines.map(line => ({
            text: normalize(line.text),
            left: line.bbox.x0 / viewport.width,
            right: line.bbox.x1 / viewport.width,
            top: line.bbox.y0 / viewport.height,
            bottom: line.bbox.y1 / viewport.height,
          })),
        )).filter(line => line.text);
        updates.set(target.number, {
          ...target, lines, ocr: true, printCandidate: extractPageNumber(lines),
          characterCount: lines.reduce((sum, line) => sum + readable(line.text), 0),
        });
        canvas.width = canvas.height = 0;
        nativePage.cleanup();
      }
      const pages = reading.pages.map(page => updates.get(page.number) || page);
      return { ...reading, pages, detectedOffset: detectedNumbering(pages) };
    });
  } finally {
    await worker.terminate();
  }
}

export function pageLocator(reading, page) {
  const { firstPdfPage, firstPrintPage } = reading.meta;
  if (firstPdfPage && firstPrintPage && page.number >= Number(firstPdfPage)) {
    return { value: String(Number(firstPrintPage) + page.number - Number(firstPdfPage)), basis: 'Your page mapping' };
  }
  if (page.label && page.label !== String(page.number)) {
    return { value: page.label, basis: 'Embedded PDF page label' };
  }
  if (reading.detectedOffset !== null && reading.detectedOffset !== undefined) {
    const predicted = page.number + reading.detectedOffset;
    if (predicted > 0 && (!page.printCandidate || Number(page.printCandidate) === predicted)) {
      return { value: String(predicted), basis: 'Detected printed page number' };
    }
  }
  if (page.printCandidate) return { value: page.printCandidate, basis: 'Detected printed page number' };
  return { value: String(page.number), basis: 'PDF page position · check the printed number', provisional: true };
}

export function passageBounds(page, start, end) {
  return bounds(page.lines.slice(start, end + 1));
}

export async function renderEvidence(reading, pageNumber, region) {
  return withDocument(reading.blob, async pdf => {
    const page = await pdf.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(3, 2200 / Math.max(base.width, base.height)) });
    const canvas = document.createElement('canvas');
    const left = region ? Math.max(0, Math.floor((region.left - 0.038) * viewport.width)) : 0;
    const top = region ? Math.max(0, Math.floor((region.top - 0.024) * viewport.height)) : 0;
    const right = region ? Math.min(viewport.width, Math.ceil((region.right + 0.038) * viewport.width)) : viewport.width;
    const bottom = region ? Math.min(viewport.height, Math.ceil((region.bottom + 0.024) * viewport.height)) : viewport.height;
    canvas.width = Math.ceil(right - left);
    canvas.height = Math.ceil(bottom - top);
    await page.render({ canvas, viewport, transform: [1, 0, 0, 1, -left, -top], background: '#fff' }).promise;
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      canvas.width = canvas.height = 0;
      if (blob) resolve(blob);
      else reject(new Error('The browser could not create the screenshot.'));
    }, 'image/png'));
  });
}
