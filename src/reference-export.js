import { referenceNames } from './citations.js';

const trim = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const doi = meta => trim(meta.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\/|^doi:\s*/i, '');
const url = meta => doi(meta) ? 'https://doi.org/' + doi(meta) : trim(meta.url);

function passageNote(locator) {
  if (!locator?.value || locator.provisional) return '';
  return 'Cited passage in ' + (locator.section ? 'section ' : 'p. ') + trim(locator.value) + '.';
}

function risRecord({ meta, locator }) {
  const article = meta.kind === 'article';
  const chapter = meta.kind === 'chapter';
  const pages = trim(meta.publicationPages).split(/\s*[-–—]\s*/, 2);
  const fields = [
    ['TY', article ? 'JOUR' : chapter ? 'CHAP' : 'BOOK'], ['TI', meta.title],
    ...referenceNames(meta.authors).map(name => ['AU', name]),
    ...referenceNames(meta.editors).map(name => ['ED', name]),
    ...referenceNames(meta.translators).map(name => ['A4', name]),
    [article ? 'JO' : 'T2', meta.container], ['PY', meta.year], ['VL', meta.volume],
    ['IS', meta.issue], ['SP', pages[0]], ['EP', pages[1]], ['PB', meta.publisher],
    ['CY', meta.place], ['ET', meta.edition], ['DO', doi(meta)], ['UR', url(meta)],
    ['N1', passageNote(locator)],
  ];
  return fields.filter(([, value]) => trim(value)).map(([key, value]) => key + '  - ' + trim(value)).join('\r\n') + '\r\nER  - \r\n';
}

function bibValue(value) {
  const symbols = { '\\': '\\textbackslash{}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };
  return trim(value).replace(/[\\{}%&#_$~^]/g, character => symbols[character] || '\\' + character);
}

function keyPart(value) {
  return trim(value).normalize('NFKD').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
}

function bibRecord({ meta, locator }, keys) {
  const article = meta.kind === 'article';
  const chapter = meta.kind === 'chapter';
  const authors = referenceNames(meta.authors);
  const base = (keyPart(authors[0]?.split(',')[0]) || 'source') +
    (keyPart(meta.year) || '') + keyPart(meta.title).slice(0, 25);
  const count = (keys.get(base) || 0) + 1;
  keys.set(base, count);
  const key = base + (count === 1 ? '' : '-' + count);
  const fields = [
    ['author', authors.join(' and ')], ['title', meta.title],
    [article ? 'journal' : 'booktitle', meta.container],
    ['editor', referenceNames(meta.editors).join(' and ')],
    ['translator', referenceNames(meta.translators).join(' and ')],
    ['year', meta.year], ['volume', meta.volume], ['number', meta.issue],
    ['pages', trim(meta.publicationPages).replace(/\s*[-–—]+\s*/g, '--')],
    ['publisher', meta.publisher], ['address', meta.place], ['edition', meta.edition],
    ['doi', doi(meta)], ['url', url(meta)], ['note', passageNote(locator)],
  ];
  const lines = fields.filter(([, value]) => trim(value)).map(([field, value]) => '  ' + field + ' = {' + bibValue(value) + '}');
  return '@' + (article ? 'article' : chapter ? 'incollection' : 'book') + '{' + key + ',\n' + lines.join(',\n') + '\n}\n';
}

export function referenceExport(references, format) {
  if (format === 'ris') return references.map(risRecord).join('\r\n');
  const keys = new Map();
  return references.map(reference => bibRecord(reference, keys)).join('\n');
}
