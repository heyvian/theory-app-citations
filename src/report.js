import { citationFormats, citationHtml, missingFields } from './citations.js';
import { escapeHtml as escape } from './html.js';
import { outlineCoverage } from './outline.js';
import { renderEvidence } from './pdf.js';
import { evidenceLocator, passageBounds } from './page-locator.js';
import styles from './report.css?raw';
import serifFont from '@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2?inline';
import sansFont from '@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2?inline';

function imageURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function linkEvidence(text, labels) {
  return escape(text).replace(/\[(S\d+P\d+)\]/g, (match, label) =>
    labels.has(label) ? '<a href="#' + label + '">' + match + '</a>' : match);
}

function evidenceMarkup(item, labels) {
  const pageInfo = 'PDF page ' + item.page
    + (item.locator.provisional ? '' : (item.locator.section ? ' · section ' : ' · citation page ') + item.locator.value);
  const source = item.driveId
    ? '<a class="source-link" href="https://drive.google.com/file/d/' + encodeURIComponent(item.driveId) +
      '/view" target="_blank" rel="noopener noreferrer">' + (item.reading.sourcePath ? 'Open source image' : 'Open source PDF') + '</a>'
    : '';
  const proof = item.image
    ? '<figure class="proof"><img src="' + escape(item.image) + '" alt="Highlighted excerpt from PDF page ' + item.page + '"><figcaption>Highlighted passage · ' + escape(pageInfo) + '</figcaption></figure>'
    : '<p class="unavailable">Screenshot unavailable. The transcript and page reference are included.</p>';
  const alternates = item.formats.filter(format => format.label !== item.note.label)
    .map(format => '<dt>' + escape(format.label) + '</dt><dd>' + citationHtml(format) + '</dd>').join('');
  return `<article class="evidence" id="${item.label}">
    <div class="evidence-head"><span class="evidence-id">${item.label}</span><div><h3>${escape(item.title)}</h3>
      <p class="source-meta">${escape([item.author, item.session, pageInfo].filter(Boolean).join(' · '))}</p></div></div>
    ${item.use ? '<p class="suggested-use"><strong>' + (item.reviewed ? 'How it connects' : 'Connection to test') + '</strong>' + linkEvidence(item.use, labels) + '</p>' : ''}
    ${proof}
    <blockquote class="transcript">${escape(item.text)}</blockquote>
    <p class="muted">${escape(item.fileName)} · ${escape(item.locator.basis)}${item.ocr ? ' · OCR transcript' : ''}${source}</p>
    <p class="note"><span class="note-number">${item.number}.</span>${citationHtml(item.note)}</p>
    ${item.warning ? '<p class="note-warning">' + escape(item.warning) + '</p>' : ''}
    <details class="formats"><summary>Other citation formats</summary><dl>${alternates}</dl></details>
  </article>`;
}

function reportHTML(outline, sections, bibliography, coverage) {
  const thesis = outline.thesisDraft;
  const thesisParts = outline.thesisParts || [];
  const labels = new Set(sections.flatMap(section => section.evidence.map(item => item.label)));
  const contents = sections.map((section, index) => '<li><a href="#section-' + (index + 1) + '">' + escape(section.title) + '</a></li>').join('');
  const bibliographyBlock = bibliography.length
    ? `<section class="bibliography panel" id="bibliography"><h2>Chicago bibliography</h2><ol>${bibliography.map(entry => '<li>' + citationHtml(entry) + '</li>').join('')}</ol></section>`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Margin by Dr. Fixboi · ARCH 602 Essay Outline</title>
<style>
@font-face { font-family: 'Instrument Serif'; src: url('${serifFont}') format('woff2'); font-display: swap; }
@font-face { font-family: 'DM Sans'; src: url('${sansFont}') format('woff2'); font-weight: 100 1000; font-display: swap; }
${styles}
</style>
</head>
<body>
<main class="report">
  <div class="masthead"><span class="brand"><span class="brand-mark" aria-hidden="true">M</span><span>Margin.<small>by Dr. Fixboi</small></span></span>
    <button class="print-button" id="print-report" type="button">Print / Save PDF</button></div>
  <header class="hero">
    <p class="kicker">ARCH 602 · DESIGN THEORY ESSAY</p>
    <h1>Essay outline</h1>
    <div class="focus">
      <div><h2>Research focus</h2><p>${escape(outline.query)}</p></div>
      ${thesis ? '<div class="thesis"><h2>Your thesis</h2><p>' + linkEvidence(thesis, labels) + '</p></div>' : ''}
    </div>
  </header>
  <section aria-label="Assignment coverage">
    <div class="coverage">
      <div class="metric"><strong>${coverage.assigned} / 8</strong><span>Assigned readings cited</span></div>
      <div class="metric"><strong>${coverage.sessions.length} / 3</strong><span>Course sessions represented</span></div>
      <div class="metric"><strong>Chicago 17</strong><span>Notes and bibliography</span></div>
    </div>
    ${coverage.sessions.length ? '<p class="sessions">' + escape(coverage.sessions.join(' · ')) + '</p>' : ''}
  </section>
  ${outline.sourceNotes ? '<section class="outline-section panel"><div class="section-plan"><h2>Your reading notes and citations</h2><p>' + escape(outline.sourceNotes).replace(/\n/g, '<br>') + '</p></div></section>' : ''}
  <nav class="contents panel" aria-label="Outline contents"><h2>Outline contents</h2><ul>${thesisParts.length ? '<li><a href="#thesis-builder">Thesis builder</a></li>' : ''}${contents}${bibliographyBlock ? '<li><a href="#bibliography">Bibliography</a></li>' : ''}</ul></nav>
  ${thesisParts.length ? `<section class="outline-section panel thesis-builder" id="thesis-builder"><h2>Thesis builder</h2>
    <dl>${thesisParts.map(({ label, text }) => `<div class="thesis-part"><dt>${escape(label)}</dt>
      <dd${text ? '' : ' class="muted"'}>${text ? linkEvidence(text, labels) : 'To develop'}</dd></div>`).join('')}</dl>
  </section>` : ''}
  ${sections.map((section, index) => `<section class="outline-section panel" id="section-${index + 1}">
    <div class="section-plan">
      <header class="section-heading"><span class="section-number">${String(index + 1).padStart(2, '0')}</span><div><h2>${escape(section.title)}</h2><small>${escape(section.range)}</small></div></header>
      ${section.answer ? '<p class="writing-move"><strong>' + escape(section.answer.label) + '</strong><br>' + escape(section.answer.text).replace(/\n/g, '<br>') + '</p>'
        : '<p>' + escape(section.question || section.prompt) + '</p>'}
      ${section.move ? '<p class="writing-move">' + linkEvidence(section.move, labels) + '</p>' : ''}
    </div>
    ${section.evidence.length ? section.evidence.map(item => evidenceMarkup(item, labels)).join('') :
      index > 0 && index < 4 ? '<p class="muted">Look for a passage that supports this writing move.</p>' : ''}
  </section>`).join('')}
  ${bibliographyBlock}
</main>
<script>document.getElementById('print-report').addEventListener('click', async () => {
  await document.fonts.ready;
  window.print();
});</script>
</body>
</html>`;
}

export async function prepareOutlineReport(outline, readings, progress, signal) {
  const sources = new Map(readings.map(reading => [reading.id, reading]));
  const bibliography = new Map();
  let number = 0;
  const sections = outline.sections.map((section, sectionIndex) => ({
    ...section,
    question: outline.questions?.find(question => question.section === sectionIndex)?.question,
    move: section.task,
    evidence: section.evidence.flatMap((passage, index) => {
      const reading = sources.get(passage.readingId);
      const page = reading?.pages.find(sourcePage => sourcePage.number === passage.page);
      if (!page) return [];
      const lines = page.lines.slice(passage.start, passage.end + 1);
      const bounds = lines.length ? passageBounds(page, passage.start, passage.end) : undefined;
      const locator = evidenceLocator(reading, page, bounds, passage);
      const formats = citationFormats(reading.meta, locator);
      const workKey = reading.meta.courseReadingKey || reading.id;
      const note = bibliography.has(workKey) ? formats[1] : formats[0];
      bibliography.set(workKey, formats[2]);
      const label = 'S' + (sectionIndex + 1) + 'P' + (index + 1);
      const missing = missingFields(reading.meta);
      const warning = [
        missing.length ? 'Check publication details. Missing ' + missing.join(', ') + '.' : '',
        locator.provisional ? 'Confirm the printed page number for this citation.' : '',
        !missing.length && !reading.meta.confirmed && !locator.provisional ? 'Check publication details against the original PDF.' : '',
      ].filter(Boolean).join(' ');
      return [{
        label, number: ++number, reading, locator, formats, note, bounds, lines, warning,
        page: page.number, ocr: page.ocr, fileName: reading.fileName, driveId: reading.driveId,
        title: reading.meta.readingLabel || reading.meta.title || reading.fileName,
        author: reading.meta.authors, session: reading.meta.session,
        text: passage.text, use: outline.synthesis?.uses?.[label] || passage.use,
        reviewed: Boolean(passage.anchor || outline.synthesis?.uses?.[label]),
      }];
    }),
  }));
  const evidence = sections.flatMap(section => section.evidence);
  let screenshots = 0;
  for (const [index, item] of evidence.entries()) {
    signal.throwIfAborted();
    progress(index, evidence.length, item.title);
    if (item.bounds) {
      try {
        item.image = await imageURL(await renderEvidence(item.reading, item.page, item.bounds, item.lines));
        screenshots++;
      } catch {
        // The transcript and citation can still be exported if the original file cannot render.
      }
    }
  }
  signal.throwIfAborted();
  progress(evidence.length, evidence.length);
  const entries = [...bibliography.values()].sort((a, b) =>
    a.segments.map(part => part.text).join('').localeCompare(b.segments.map(part => part.text).join('')));
  return { html: reportHTML(outline, sections, entries, outlineCoverage(outline, readings)), screenshots, total: evidence.length };
}
