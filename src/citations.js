import { escapeHtml } from './html.js';

const trim = value => String(value || '').trim();
const join = (parts, delimiter = ', ') => parts.filter(Boolean).join(delimiter);
const quoted = text => [text, 'quote'];
const italic = text => [text, 'italic'];
const names = value => trim(value).split(/\s*;\s*/).filter(Boolean);
const yearOr = (meta, fallback) => trim(meta.year) || fallback;
const segments = (...items) => items.filter(Boolean).flatMap(item => typeof item === 'string' ? [{ text: item }] : [{ text: item[0], style: item[1] }]).filter(item => item.text);
const noun = value => trim(value).replace(/[.]+$/, '');
const period = value => value && (value.endsWith('.') ? value : value + '.');
const range = value => trim(value).replace(/(\d)\s*[-–]\s*(?=\d)/g, '$1–');

function person(name) {
  if (/^Le Corbusier$/i.test(name)) return { family: name, given: '' };
  if (name.includes(',')) {
    const [family, ...parts] = name.split(',');
    return { family: family.trim(), given: parts.join(',').trim() };
  }
  const parts = name.trim().split(/\s+/);
  const family = [parts.pop()];
  while (parts.length > 1 && /^(de|del|da|di|du|van|von|la|le|der|den|ter|ten|dos|bin|al)$/i.test(parts.at(-1))) {
    family.unshift(parts.pop());
  }
  return { family: family.join(' '), given: parts.join(' ') };
}

function spell(name, order = 'given') {
  const { family, given } = person(name);
  if (order === 'apa') {
    const initials = given.split(/\s+/).filter(Boolean).map(word =>
      word.split('-').map(part => part.replace(/\.$/, '').length === 1 ? part.replace(/\.$/, '') + '.' : Array.from(part)[0] + '.').join('-'),
    ).join(' ');
    return join([family, initials]);
  }
  return order === 'family' ? join([family, given]) : join([given, family], ' ');
}

function authorList(raw, style) {
  const authors = names(raw);
  if (style === 'short') return authors.length > 3 ? person(authors[0]).family + ' et al.' : combine(authors.map(name => person(name).family), 'and');
  if (style === 'note' && authors.length > 3) return spell(authors[0]) + ' et al.';
  if (style === 'mla' && authors.length > 2) return spell(authors[0], 'family') + ', et al.';
  if (style === 'bib' && authors.length > 10) return authors.slice(0, 7).map((name, index) => spell(name, index ? 'given' : 'family')).join(', ') + ', et al.';
  if (style === 'apa' && authors.length > 20) return authors.slice(0, 19).map(name => spell(name, 'apa')).join(', ') + ', … ' + spell(authors.at(-1), 'apa');
  return combine(authors.map((name, index) => spell(name, style === 'apa' ? 'apa' : index === 0 && ['bib', 'mla'].includes(style) ? 'family' : 'given')), style === 'apa' ? '&' : 'and', ['apa', 'bib', 'mla'].includes(style));
}

function combine(items, conjunction, commaForTwo = false) {
  if (items.length < 2) return items[0] || '';
  const comma = items.length > 2 || commaForTwo ? ',' : '';
  return items.slice(0, -1).join(', ') + comma + ' ' + conjunction + ' ' + items.at(-1);
}

function shortTitle(meta) {
  if (trim(meta.shortTitle)) return noun(meta.shortTitle);
  const main = noun(meta.title).split(/:\s/)[0];
  const words = main.split(/\s+/);
  return words.length > 6 ? words.slice(0, 5).join(' ').replace(/[,:;]+$/, '') : main;
}

function link(meta, doiPrefix = 'https://doi.org/') {
  const clean = trim(meta.doi);
  if (clean) return doiPrefix + clean.replace(/^https?:\/\/(?:dx\.)?doi\.org\/|^doi:\s*/i, '');
  return trim(meta.url);
}

export function missingFields(meta) {
  const required = [['authors', 'author'], ['title', 'title'], ['year', 'year']];
  if (meta.kind === 'article') required.push(['container', 'journal'], ['publicationPages', 'article pages']);
  if (meta.kind === 'chapter') required.push(['container', 'book title'], ['publicationPages', 'chapter pages']);
  if (meta.kind !== 'article') required.push(['publisher', 'publisher'], ['place', 'publication place']);
  return required.filter(([key]) => !trim(meta[key])).map(([, label]) => label);
}

export function citationFormats(meta, locator) {
  const author = authorList(meta.authors, 'note');
  const authorBib = authorList(meta.authors, 'bib');
  const authorShort = authorList(meta.authors, 'short');
  const authorApa = authorList(meta.authors, 'apa');
  const authorMla = authorList(meta.authors, 'mla');
  const isBook = meta.kind === 'book';
  const isArticle = meta.kind === 'article';
  const title = noun(meta.title) || '[Title needed]';
  const titleShort = shortTitle({ ...meta, title });
  const apaTitle = noun(meta.apaTitle) || title;
  const container = noun(meta.container);
  const editors = authorList(meta.editors, 'note');
  const editorsApa = combine(names(meta.editors).map(name => {
    const { family } = person(name);
    return spell(name, 'apa').split(', ').slice(1).concat(family).join(' ');
  }), '&');
  const editorTitle = names(meta.editors).length > 1 ? ' (Eds.), ' : ' (Ed.), ';
  const translators = authorList(meta.translators, 'note');
  const translatorNote = translators ? ' trans. ' + translators + ',' : '';
  const translatorBib = translators ? ' Translated by ' + translators + '.' : '';
  const mlaTranslator = translators ? 'translated by ' + translators : '';
  const edition = noun(meta.edition);
  const place = noun(meta.place);
  const publisher = noun(meta.publisher);
  const url = link(meta);
  const pages = range(meta.publicationPages);
  const page = locator?.provisional ? undefined : locator?.section ? 'sec. ' + locator.value : locator?.value;
  const volume = trim(meta.volume);
  const issue = trim(meta.issue);
  const volIssue = join([volume, issue && 'no. ' + issue]);
  const year = yearOr(meta, 'n.d.');
  const issueDate = noun(meta.issueDate) || year;
  const placePublisher = place && publisher ? place + ': ' + publisher : place || publisher;
  const publication = join([placePublisher, year]);
  const footTitle = isBook ? italic(title) : quoted(title + ',');
  const bibliographyTitle = isBook ? italic(title) : quoted(title + '.');
  const mediaTitle = isBook ? italic(title) : quoted(title + '.');
  let first;
  let bibliography;
  let apa;
  let mla;

  if (isArticle) {
    const journal = container ? italic(container) : null;
    const journalNote = (volIssue ? (volume ? ' ' : ', ') + volIssue : '') + ' (' + issueDate + ')';
    first = segments(author && author + ', ', footTitle, translatorNote, ' ', journal, journalNote, page && ': ' + page, url && ', ' + url, '.');
    bibliography = segments(authorBib && period(authorBib) + ' ', bibliographyTitle, translatorBib, ' ', journal, journalNote, pages && ': ' + pages, '.', url && ' ' + url + '.');
    apa = segments(authorApa && authorApa + ' ', '(' + year + '). ', apaTitle + '. ', journal, volume && ', ', italic(volume), issue && '(' + issue + ')', pages && ', ' + pages, '.', url && ' ' + url);
    mla = segments(authorMla && authorMla + '. ', mediaTitle, mlaTranslator && ' ' + mlaTranslator + '.', ' ', journal, join([volume && 'vol. ' + volume, issue && 'no. ' + issue, trim(meta.year), pages && 'pp. ' + pages, url], ', ').replace(/^./, ch => ', ' + ch), '.');
  } else if (!isBook) {
    first = segments(author && author + ', ', footTitle, translatorNote, ' in ', italic(container), editors && ', ed. ' + editors, edition && ', ' + edition, ' (' + publication + ')', page && ', ' + page, url && ', ' + url, '.');
    bibliography = segments(authorBib && period(authorBib) + ' ', bibliographyTitle, translatorBib, ' In ', italic(container), editors && ', edited by ' + editors, edition && ', ' + edition, pages && ', ' + pages, '. ', period(publication), url && ' ' + url + '.');
    apa = segments(authorApa && authorApa + ' ', '(' + year + '). ', apaTitle + '. In ', editorsApa && editorsApa + editorTitle, italic(container), (edition || pages) && ' (' + join([edition, pages && 'pp. ' + pages]) + ')', '.', publisher && ' ' + publisher + '.', url && ' ' + url);
    mla = segments(authorMla && authorMla + '. ', mediaTitle, ' ', italic(container), ', ' + join([editors && 'edited by ' + editors, mlaTranslator, edition, publisher, trim(meta.year), pages && 'pp. ' + pages, url]), '.');
  } else {
    first = segments(author && author + ', ', footTitle, translators && ', trans. ' + translators, edition && ', ' + edition, ' (' + publication + ')', page && ', ' + page, url && ', ' + url, '.');
    bibliography = segments(authorBib && period(authorBib) + ' ', bibliographyTitle, '.', translatorBib, ' ', edition && edition + '. ', period(publication), url && ' ' + url + '.');
    apa = segments(authorApa && authorApa + ' ', '(' + year + '). ', italic(apaTitle), edition && ' (' + edition + ')', '.', publisher && ' ' + publisher + '.', url && ' ' + url);
    mla = segments(authorMla && authorMla + '. ', italic(title), (edition || publisher || trim(meta.year) || url || mlaTranslator) && '. ' + join([mlaTranslator, edition, publisher, trim(meta.year), url]), '.');
  }

  return [
    { label: 'Chicago full note', group: 'Chicago 17', segments: first },
    { label: 'Chicago shortened note', group: 'Chicago 17', segments: segments(authorShort && authorShort + ', ', isBook ? italic(titleShort) : quoted(titleShort + (page ? ',' : '.')), isBook && page ? ', ' : page && ' ', page, (page || isBook) && '.') },
    { label: 'Chicago bibliography', group: 'Chicago 17', segments: bibliography },
    { label: 'APA reference', group: 'APA 7', segments: apa },
    { label: 'APA in-text', group: 'APA 7', segments: segments('(' + join([names(meta.authors).length > 2 ? person(names(meta.authors)[0]).family + ' et al.' : combine(names(meta.authors).map(name => person(name).family), '&') || titleShort, year, page && (locator.section ? 'Section ' + locator.value : 'p. ' + page)]) + ')') },
    { label: 'MLA works cited', group: 'MLA 9', segments: mla },
    { label: 'MLA in-text', group: 'MLA 9', segments: segments('(' + join([names(meta.authors).length > 2 ? person(names(meta.authors)[0]).family + ' et al.' : combine(names(meta.authors).map(name => person(name).family), 'and') || titleShort, page], ' ') + ')') },
  ];
}

export function citationText(format) {
  return format.segments.map(part => part.style === 'quote' ? '“' + part.text + '”' : part.text).join('');
}

export function referenceNames(value) {
  return names(value).map(name => spell(name, 'family'));
}

export function citationHtml(format) {
  return format.segments.map(part => {
    const text = escapeHtml(part.text);
    if (part.style === 'italic') return '<i>' + text + '</i>';
    return part.style === 'quote' ? '“' + text + '”' : text;
  }).join('');
}
