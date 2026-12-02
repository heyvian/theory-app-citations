import { identifyEdition } from './source-editions.js';

const normalize = value => String(value ?? '').replace(/\s+/g, ' ').trim();

export function coverMetadata(pages) {
  const lines = pages[0]?.lines.slice()
    .sort((a, b) => a.top - b.top || a.left - b.left)
    .map(line => line.text) || [];
  const position = lines.findIndex(line => /^Author\(s\):/i.test(line));
  const header = lines.slice(0, 18).join(' ');
  if (position < 1 || !/\bSource:\s*\S/i.test(header)) return null;

  const authors = normalize(header.match(/Author\(s\):\s*(.+?)\s+Source:/i)?.[1]);
  const source = normalize(header.match(/\bSource:\s*(.+?)(?=\s+(?:Published by:|Stable URL:|Accessed:)|$)/i)?.[1]);
  const title = normalize(lines.slice(0, position).filter(line =>
    !/^(?:https?:\/\/|JSTOR\s*$)|collaborating with JSTOR/i.test(line),
  ).join(' '));
  if (!title || !authors || !source || title.length > 310) return null;

  const afterTitle = source.search(/,\s*(?=(?:vol\.|no\.|spring\b|summer\b|fall\b|winter\b|\d{4}\b|\())/i);
  const container = (afterTitle < 0 ? source : source.slice(0, afterTitle)).replace(/\s*\(\d{4}[-–]\d{4}\)$/, '').trim();
  const credited = authors.split(/\s*(?:,\s*(?:and\s+)?|\s+and\s+)\s*/i);
  const byline = pages[1]?.lines.slice(0, 14).map(line => line.text.toLowerCase()).join(' ') || '';
  const translators = credited.slice(1).filter(name => byline.includes('translated by ' + name.toLowerCase()));
  return {
    title,
    authors: credited.filter(name => !translators.includes(name)).join('; '),
    translators: translators.join('; '),
    kind: 'article',
    container,
    volume: source.match(/\bvol\.\s*([\dA-Za-z-]+)/i)?.[1] || '',
    issue: source.match(/\bno\.\s*([\dA-Za-z-]+)/i)?.[1] || '',
    year: [...source.matchAll(/\b(?:18|19|20)\d{2}\b/g)].at(-1)?.[0] || '',
    publicationPages: source.match(/\bpp?\.\s*([\d,–\-\s]+)/i)?.[1]?.replace(/[\s,]+$/, '') || '',
    url: header.match(/Stable URL:\s*(https?:\/\/[^\s]+)/i)?.[1]?.replace(/^http:\/\/(www\.jstor\.org)/, 'https://$1') || '',
    provenance: 'Suggested from the publisher cover page',
  };
}

export function initialMetadata(fileName, info, pages, supplied) {
  const fileTitle = fileName.replace(/\.pdf$/i, '').replace(/_+/g, ' ').trim();
  const pdfTitle = normalize(info?.Title);
  const hasTitle = pdfTitle && !/^(untitled|microsoft word|\.\.\.)|\.(pdf|qxd|tiff?|jpe?g|indd)$/i.test(pdfTitle);
  const pdfAuthor = normalize(info?.Author);
  const cover = coverMetadata(pages);
  if (cover) pages[0].frontMatter = true;
  return {
    title: hasTitle ? pdfTitle : fileTitle,
    authors: /^(author|unknown|admin|user)$/i.test(pdfAuthor) ? '' : pdfAuthor,
    kind: 'book',
    assigned: true,
    session: '',
    ...cover,
    ...identifyEdition(fileName, pages),
    ...supplied,
    confirmed: false,
  };
}
