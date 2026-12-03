export function bounds(items) {
  return {
    left: Math.min(...items.map(item => item.left)),
    top: Math.min(...items.map(item => item.top)),
    right: Math.max(...items.map(item => item.right)),
    bottom: Math.max(...items.map(item => item.bottom)),
  };
}

export function printedPageLocator(reading, page, region) {
  const { firstPdfPage, firstPrintPage, pagesPerSheet } = reading.meta;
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
}

export function pageLocator(reading, page, region) {
  const printed = printedPageLocator(reading, page, region);
  if (printed) return printed;
  if (reading.meta.numberedSections && region) {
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
    if (heading && /^[IVX]+$/.test(heading)) return sectionLocator(heading);
  }
  return { value: String(page.number), basis: 'PDF page position · check the printed number', provisional: true };
}

export function sectionLocator(value) {
  return { value, basis: 'Section heading in the supplied text', section: true };
}

export function evidenceLocator(reading, page, region, item) {
  return item.requestedLocator?.section ? item.requestedLocator : pageLocator(reading, page, region);
}

export function passageBounds(page, start, end) {
  return bounds(page.lines.slice(start, end + 1));
}
