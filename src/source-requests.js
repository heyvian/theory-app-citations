import { passageBounds, printedPageLocator, sectionLocator } from './page-locator.js';

const locatorPattern = /\b(pdf\s+)?(?:pp?\.?|pages?)\s*(\d{1,4})(?:\s*[-–—]\s*(\d{1,4}))?(?![\p{L}\d])|(?:\b(?:sec\.?|sections?)\s+|§\s*)(?:"([^"\n]+)"|“([^”\n]+)”|(\d{1,4}(?:\.\d{1,4}){0,4}|[ivxlcdm]{1,8})(?![\p{L}\d]))/giu;
const prose = text => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function aliasesFor(reading) {
  const { title, shortTitle, readingLabel, doi, url, authors } = reading.meta;
  const titles = [title, shortTitle, readingLabel, doi, url].filter(Boolean).map(prose)
    .filter(text => text.length >= 5 && !/^(?:introduction|preface|foreword|afterword)$/.test(text));
  const people = (authors || '').split(';').map(name => name.trim()).filter(Boolean).map(name => {
    const family = name.includes(',') ? name.split(',')[0] : name.split(/\s+/).at(-1);
    return prose(family);
  }).filter(name => name.length >= 3);
  return { reading, titles, people };
}

function identify(fragment, library) {
  const text = ' ' + prose(fragment) + ' ';
  const last = names => Math.max(-1, ...names.map(name => text.lastIndexOf(' ' + name + ' ')));
  const hits = library.flatMap(({ reading, titles, people }) => {
    const titleIndex = last(titles);
    const authorIndex = last(people);
    return titleIndex >= 0 || authorIndex >= 0 ? [{ reading, titleIndex, authorIndex }] : [];
  });
  const lastTitle = Math.max(-1, ...hits.map(hit => hit.titleIndex));
  const lastAuthor = Math.max(-1, ...hits.map(hit => hit.authorIndex));
  if (lastTitle >= 0 && (lastTitle >= lastAuthor || hits.some(hit => hit.titleIndex === lastTitle && hit.authorIndex === lastAuthor))) {
    return hits.filter(hit => hit.titleIndex === lastTitle).map(hit => hit.reading);
  }
  return lastAuthor < 0 ? [] : hits.filter(hit => hit.authorIndex === lastAuthor).map(hit => hit.reading);
}

function requestFrom(match) {
  const [, pdf, start, end, straight, curly, number] = match;
  if (start) {
    const fullEnd = end && start.length > end.length && Number(end) < Number(start)
      ? Number(start.slice(0, start.length - end.length) + end) : Number(end || start);
    const label = (pdf ? 'PDF ' : '') + (end ? 'pages ' : 'page ') + start + (end ? '–' + fullEnd : '');
    return { kind: pdf ? 'pdf' : 'print', label, start: Number(start), end: fullEnd };
  }
  const name = straight || curly || number.toUpperCase();
  return { kind: 'section', label: 'section ' + name, name, named: Boolean(straight || curly) };
}

export function sourceRequests(fields, readings) {
  const library = readings.map(aliasesFor);
  const requests = new Map();
  for (const { field, text } of fields.filter(item => item.text)) {
    let preceding = [];
    for (const line of text.split(/\r?\n|;/)) {
      let previousEnd = 0;
      let lastSources = [];
      for (const match of line.matchAll(locatorPattern)) {
        const prefix = line.slice(previousEnd, match.index);
        const after = line.slice(match.index + match[0].length);
        const following = after.match(/^\s*(?:of|in|from)\s+([^.!?;]{1,220})/i)?.[1];
        const before = identify(prefix, library);
        const carry = /^[\s,*–—-]*(?:(?:and|also|then|or)\s+)?$/i.test(prefix);
        const sources = before.length ? before : following ? identify(following, library)
          : carry ? (lastSources.length ? lastSources : preceding) : [];
        const entries = new Map(sources.map(reading => [reading.meta.courseReadingKey || reading.id, reading]));
        const reading = entries.size === 1 ? entries.values().next().value : undefined;
        const locator = requestFrom(match);
        const key = (reading?.id || prose(prefix || following || line)) + ':' + locator.label;
        requests.set(key, {
          ...locator, field, key, readingId: reading?.id, title: reading?.meta.title,
          issue: reading ? '' : entries.size > 1 ? 'More than one reading matches this name. Add the title.'
            : 'Add the author and title of a reading in your library.',
          terms: after.split(/(?:;|\b(?:pp?|pages?|sec(?:tion)?s?)\.?\s+\d)/i, 1)[0].slice(0, 420),
        });
        previousEnd = match.index + match[0].length;
        lastSources = sources;
      }
      preceding = lastSources.length ? lastSources : identify(line, library);
    }
  }
  return [...requests.values()];
}

function numberOfSection(value) {
  if (/^\d+(?:\.\d+)+$/.test(value)) return value.split('.').map(Number).join('.');
  if (/^\d+$/.test(value)) return Number(value);
  const roman = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  const values = [...value.toUpperCase()].map(char => roman[char]);
  return values.every(Boolean) ? values.reduce((sum, value, index) => sum + (value < values[index + 1] ? -value : value), 0) : null;
}

export function requestedSectionRanges(reading, request) {
  if (request.kind !== 'section') return [];
  const headings = reading.pages.flatMap(page => page.lines.flatMap((line, index) => {
    const text = line.text.trim();
    const explicit = text.match(/^(?:section\s+|§\s*)(\d{1,4}(?:\.\d{1,4}){0,4}|[IVXLCDM]{1,8})(?:[.):\s]|$)/i)?.[1];
    const dotted = text.match(/^(\d{1,4}(?:\.\d{1,4}){1,4})(?:[.):\s]|$)/)?.[1];
    const bare = reading.meta.numberedSections && /^(?:[IVXLCDM]{1,8}|PREFACE|EPILOGUE)$/.test(text) ? text : undefined;
    const named = request.named && prose(text) === prose(request.name) ? request.name : undefined;
    const value = named || explicit || dotted || bare;
    return value ? [{ page: page.number, line: index, value, named }] : [];
  }));
  return headings.flatMap((heading, index) => {
    const matches = request.named ? heading.named : numberOfSection(heading.value) === numberOfSection(request.name);
    return matches ? [{ ...heading, end: headings[index + 1] }] : [];
  });
}

export function matchRequestedLocator(reading, page, window, request, sections) {
  if (request.kind === 'section') {
    const heading = sections.find(range =>
      (page.number > range.page || (page.number === range.page && window.start > range.line)) &&
      (!range.named || page.number === range.page || range.end) &&
      (!range.end || page.number < range.end.page || (page.number === range.end.page && window.end < range.end.line)));
    return heading && sectionLocator(heading.value);
  }
  if (request.kind === 'pdf') {
    return page.number >= request.start && page.number <= request.end ? {} : undefined;
  }
  const first = printedPageLocator(reading, page, passageBounds(page, window.start, window.start));
  const last = printedPageLocator(reading, page, passageBounds(page, window.end, window.end));
  const number = Number(first?.value);
  return number >= request.start && number <= request.end && last?.value === first.value ? first : undefined;
}
