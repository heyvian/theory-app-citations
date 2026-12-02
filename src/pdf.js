import * as pdfjs from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import ocrWorker from 'tesseract.js/dist/worker.min.js?url';
import { initialMetadata } from './metadata.js';
import { downloadDrivePdf } from './drive.js';
import { needsOcr } from './reading-pages.js';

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

function extractPageNumbers(lines) {
  return lines.map(line => {
    const zone = line.bottom < 0.14 ? 1 - line.bottom : line.top > 0.85 ? line.top : 0;
    return { zone, value: line.text.match(numberedPage)?.[1], x: (line.left + line.right) / 2 };
  }).filter(candidate => candidate.zone && candidate.value).sort((a, b) => b.zone - a.zone);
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

export async function indexPdf(file, progress, supplied) {
  return withDocument(file, async pdf => {
    const [{ info }, pageLabels] = await Promise.all([
      pdf.getMetadata().catch(() => ({ info: {} })),
      pdf.getPageLabels().catch(() => null),
    ]);
    const pages = [];
    progress(0, pdf.numPages);
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const lines = getLines(await page.getTextContent(), viewport);
      const characterCount = lines.reduce((sum, line) => sum + readable(line.text), 0);
      const printCandidates = extractPageNumbers(lines);
      pages.push({
        number, lines, characterCount,
        label: pageLabels?.[number - 1] || '',
        printCandidate: printCandidates[0]?.value, printCandidates,
      });
      page.cleanup();
      progress(number, pdf.numPages);
    }
    return {
      pages,
      fileName: file.name,
      blob: file,
      detectedOffset: detectedNumbering(pages),
      meta: initialMetadata(file.name, info, pages, supplied),
    };
  });
}

export async function withOcr(callback) {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    workerPath: ocrWorker,
    corePath: new URL('./ocr/tesseract-core-lstm.wasm.js', document.baseURI).href,
    langPath: new URL('./ocr', document.baseURI).href,
    workerBlobURL: false,
    cacheMethod: 'none',
  });
  try {
    return await callback((reading, progress) => recognizePdf(worker, reading, progress));
  } finally {
    await worker.terminate();
  }
}

async function recognizePdf(worker, reading, progress) {
  return withDocument(reading.blob, async pdf => {
    const targets = reading.pages.filter(needsOcr);
    const updates = new Map();
    progress(0, targets.length);
    for (const [index, target] of targets.entries()) {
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
      const printCandidates = extractPageNumbers(lines);
      updates.set(target.number, {
        ...target, lines, ocr: true, printCandidate: printCandidates[0]?.value, printCandidates,
        characterCount: lines.reduce((sum, line) => sum + readable(line.text), 0),
      });
      canvas.width = canvas.height = 0;
      nativePage.cleanup();
      progress(index + 1, targets.length);
    }
    const pages = reading.pages.map(page => updates.get(page.number) || page);
    return { ...reading, pages, detectedOffset: detectedNumbering(pages) };
  });
}

export function pageLocator(reading, page, region) {
  const { firstPdfPage, firstPrintPage, pagesPerSheet, numberedSections } = reading.meta;
  const center = region ? (region.left + region.right) / 2 : 0.5;
  if (firstPdfPage && firstPrintPage && page.number >= Number(firstPdfPage)) {
    const stride = Number(pagesPerSheet) === 2 ? 2 : 1;
    const side = stride === 2 && center > 0.5 ? 1 : 0;
    return { value: String(Number(firstPrintPage) + (page.number - Number(firstPdfPage)) * stride + side), basis: 'Your page mapping' };
  }
  const printCandidates = page.printCandidates || [];
  if (printCandidates.some(candidate => candidate.x < 0.45) && printCandidates.some(candidate => candidate.x > 0.55)) {
    const numbers = printCandidates.filter(candidate => (candidate.x > 0.5) === (center > 0.5));
    if (numbers.length) return { value: numbers[0].value, basis: 'Detected printed page number · check the scanned spread' };
  }
  if (page.label && page.label !== String(page.number)) {
    const value = page.label.replace(/^p(?:age)?\.?\s+(?=\d|[ivxlcdm]+$)/i, '').replace(/^\[(\d+)\]$/, '$1');
    return { value, basis: 'Embedded PDF page label' };
  }
  if (reading.detectedOffset !== null && reading.detectedOffset !== undefined) {
    const predicted = page.number + reading.detectedOffset;
    if (predicted > 0 && (!page.printCandidate || Number(page.printCandidate) === predicted)) {
      return { value: String(predicted), basis: 'Detected printed page number' };
    }
  }
  if (page.printCandidate) return { value: page.printCandidate, basis: 'Detected printed page number' };
  if (numberedSections && region) {
    let heading;
    for (const source of reading.pages) {
      if (source.number > page.number) break;
      for (const line of source.lines) {
        const text = line.text.trim();
        if (!/^(?:[IVX]{1,4}|PREFACE|EPILOGUE)$/.test(text)) continue;
        if (source.number < page.number || line.top <= region.top) heading = text;
        else if (line.top < region.bottom) heading = undefined;
      }
    }
    if (heading && /^[IVX]+$/.test(heading)) return { value: heading, basis: 'Section heading in the supplied text', section: true };
  }
  return { value: String(page.number), basis: 'PDF page position · check the printed number', provisional: true };
}

export function passageBounds(page, start, end) {
  return bounds(page.lines.slice(start, end + 1));
}

const originalPdfCache = new Map();

async function originalPdf(reading) {
  if (reading.blob) return reading.blob;
  if (!reading.driveId && !reading.sourcePath) throw new Error('The original PDF is unavailable.');
  if (!originalPdfCache.has(reading.id)) {
    const source = reading.sourcePath ? fetch(new URL(reading.sourcePath, document.baseURI), { signal: AbortSignal.timeout(30000) }).then(response => {
      if (!response.ok) throw new Error('The course scan could not be opened.');
      return response.blob();
    }) : downloadDrivePdf({ id: reading.driveId, name: reading.fileName });
    const file = source.then(async blob => {
      const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
      const id = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      if (id !== reading.id) throw new Error('The PDF changed in Drive after indexing. Its screenshot needs an updated reading index.');
      return blob;
    }).catch(error => {
      originalPdfCache.delete(reading.id);
      throw error;
    });
    if (originalPdfCache.size >= 4) originalPdfCache.delete(originalPdfCache.keys().next().value);
    originalPdfCache.set(reading.id, file);
  }
  return originalPdfCache.get(reading.id);
}

export async function renderEvidence(reading, pageNumber, region, highlightLines = [], progress) {
  progress?.('Opening the original PDF…');
  const original = await originalPdf(reading);
  progress?.('Rendering the PDF page…');
  return withDocument(original, async pdf => {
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
    if (highlightLines.length) {
      const context = canvas.getContext('2d');
      context.save();
      context.globalCompositeOperation = 'multiply';
      context.fillStyle = 'rgba(255, 220, 80, 0.48)';
      for (const line of highlightLines) {
        const x = line.left * viewport.width - left;
        const y = line.top * viewport.height - top;
        const width = (line.right - line.left) * viewport.width;
        const height = (line.bottom - line.top) * viewport.height;
        if (width > 0 && height > 0) context.fillRect(x - 2, y, width + 4, height);
      }
      context.restore();
    }
    progress?.('Preparing the screenshot…');
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      canvas.width = canvas.height = 0;
      if (blob) resolve(blob);
      else reject(new Error('The browser could not create the screenshot.'));
    }, 'image/png'));
  });
}
