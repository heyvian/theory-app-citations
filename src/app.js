import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import '@fontsource-variable/dm-sans';
import './style.css';
import {
  createIcons, LayoutPanelTop, LibraryBig, Quote, Search, FileText,
  CircleHelp, Plus, Sparkles, Check, BookOpen, Upload, X, Image, Copy,
  Download, CalendarDays, LockKeyhole, Layers3, Pencil, ScanText, CheckCircle2, PanelTop,
  ChevronDown, ChevronRight, TriangleAlert, Menu, Trash2, FolderOpen,
} from 'lucide';
import { allReadings, saveReading, removeReading, loadDraft, saveDraft } from './store.js';
import { citationFormats, citationHtml, citationText, missingFields } from './citations.js';
import { escapeHtml as escape } from './html.js';
import { readDriveList, downloadDrivePdf } from './drive.js';
import { courseCatalogURL, loadCourseReadings, loadPreparedGuide, saveCourseMetadata } from './course.js';
import { cleanQuery, candidateKey, outlineCoverage, searchHighlights } from './outline.js';
import { rankByMeaning, addSynthesis, isMobileBrowser } from './language.js';
import { requestWorker, withTimeout } from './workers.js';
import { identifyEdition } from './source-editions.js';
import { progressMarkup, setProgress } from './progress.js';
import { argumentGuidance } from './argument.js';
import { thesisFeedback, thesisSteps } from './thesis.js';
import { courseSessionLabel, courseSessions } from './sessions.js';
import { needsOcr } from './reading-pages.js';
import { referenceExport } from './reference-export.js';
import { evidenceLocator, passageBounds } from './page-locator.js';
import { outlineForExport } from './outline-export.js';

const icons = { LayoutPanelTop, LibraryBig, Quote, Search, FileText,
  CircleHelp, Plus, Sparkles, Check, BookOpen, Upload, X, Image, Copy,
  Download, CalendarDays, LockKeyhole, Layers3, Pencil, ScanText, CheckCircle2, PanelTop,
  ChevronDown, ChevronRight, TriangleAlert, Menu, Trash2, FolderOpen };
const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const notices = document.querySelector('#notices');
const initial = loadDraft();
const savedOutline = initial.outline;
if (savedOutline?.query) {
  savedOutline.questions = argumentGuidance(savedOutline.query).questions;
  if (!initial.followUp || initial.followUp.query === savedOutline.query) {
    const answers = Object.fromEntries(savedOutline.questions.flatMap(({ id, section }) => {
      const text = id === 'draft' ? savedOutline.thesisDraft : id === 'sources' ? savedOutline.sourceNotes
        : savedOutline.sections?.[section]?.answer?.text;
      return text ? [[id, text]] : [];
    }));
    initial.followUp = { ...initial.followUp, query: savedOutline.query, answers: { ...answers, ...initial.followUp?.answers } };
  }
}
const urlView = location.hash.slice(1);
const views = [
  ['workspace', 'Essay workspace', 'layout-panel-top'],
  ['library', 'Reading library', 'library-big'],
  ['search', 'Passage search', 'search'],
  ['citations', 'Citation desk', 'quote'],
];
const state = {
  view: views.some(([id]) => id === urlView) ? urlView : 'workspace',
  readings: [], prompt: initial.prompt || '', outline: initial.outline || null,
  followUp: initial.followUp || null, answerPanelOpen: Boolean(initial.outline),
  language: initial.fullModelOptIn && initial.language === 'synthesis' ? 'synthesis'
    : initial.fullModelOptIn && initial.language === 'semantic' ? 'semantic'
    : ['prepared', 'semantic'].includes(initial.language) || initial.connectionModelOptIn ? 'prepared' : 'keywords',
  citationStyle: initial.citationStyle || 'Chicago 17',
  loaded: false, courseError: '', menu: false, search: '', searchInput: '', results: [], searching: false,
  working: false, refining: false, updatingAnswers: false, uploading: false,
};
const example = 'How should architects balance the reuse of existing buildings with the need for new public access? I want to test whether keeping a building’s existing structure can guide the design of a civic library.';
const svg = name => '<i data-lucide="' + name + '" aria-hidden="true"></i>';
const getPdf = () => import('./pdf.js');
const getReading = id => state.readings.find(reading => reading.id === id);
const validEvidence = () => state.outline?.sections.flatMap(section => section.evidence).filter(item => getReading(item.readingId)) || [];
const readingTitle = reading => reading.meta.readingLabel || reading.meta.title || reading.fileName;
const courseReadings = () => state.readings.filter(reading => reading.course);
const formatNumber = value => String(value).padStart(2, '0');
let captureURL;
let modalFormats = [];
let modalState;
let outlineController;
let outlineJob;
let searchController;
let exportController;
let reportURL;

function persist() {
  const ok = saveDraft({ prompt: state.prompt, outline: state.outline, followUp: state.followUp, language: state.language,
    fullModelOptIn: ['semantic', 'synthesis'].includes(state.language), citationStyle: state.citationStyle });
  if (!ok) notify('Browser storage is full or unavailable. The draft is open for this session.');
}

let noticeTimer;
function notify(message) {
  notices.textContent = message;
  notices.classList.add('visible');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notices.classList.remove('visible'), 5200);
}

function iconize(root) {
  createIcons({ icons, root });
}

function button(label, icon, action, style = 'secondary', attributes = '') {
  return '<button type="button" class="button ' + style + '" data-action="' + action + '" ' + attributes + '>' +
    (icon ? svg(icon) : '') + '<span>' + label + '</span></button>';
}

function route(view) {
  state.view = view;
  state.menu = false;
  if (location.hash !== '#' + view) history.pushState(null, '', '#' + view);
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
  document.querySelector('#main')?.focus({ preventScroll: true });
}

function render() {
  const previousInput = document.activeElement?.id;
  const selection = previousInput === 'research-prompt' || previousInput === 'passage-query' || previousInput?.startsWith('outline-answer-')
    ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
  state.answerPanelOpen = document.getElementById('outline-questions')?.open ?? state.answerPanelOpen;
  const current = views.find(([view]) => view === state.view);
  app.innerHTML = `
    <div class="shell">
      <aside class="sidebar ${state.menu ? 'sidebar-open' : ''}" aria-label="Workspace navigation">
        <a class="brand" href="#workspace" data-nav="workspace" aria-label="Margin by Dr. Fixboi, essay workspace">
          <img src="./margin.svg" alt="" width="40" height="40"><span class="brand-name">Margin<span class="brand-period">.</span><small>by Dr. Fixboi</small></span>
        </a>
        <div class="course-mark">ARCH 602 <span></span> FALL 2026</div>
        <nav class="nav">${views.map(([id, label, name]) => `
          <a class="nav-link ${id === state.view ? 'selected' : ''}" href="#${id}" data-nav="${id}" ${id === state.view ? 'aria-current="page"' : ''}>
            ${svg(name)}<span>${label}</span>${id === 'library' && state.readings.length ? '<small>' + state.readings.length + '</small>' : ''}
          </a>`).join('')}</nav>
        <div class="sidebar-bottom">
          <button type="button" class="brief-tile" data-action="brief">
            <span class="brief-tile-icon">${svg('file-text')}</span>
            <span><strong>Assignment brief</strong><small>Requirements &amp; format</small></span>
            ${svg('chevron-right')}
          </button>
          <div class="privacy">${svg('lock-keyhole')} Saved on this device</div>
        </div>
      </aside>
      <div class="main-shell">
        <header class="topbar">
          <div class="breadcrumb"><button type="button" class="icon-button menu-button" data-action="menu" aria-expanded="${state.menu}" aria-label="Toggle navigation">${svg('menu')}</button>
            <span>Workspace</span>${svg('chevron-right')}<strong>${current[1]}</strong>
          </div>
          <div class="top-actions">
            <span class="mobile-brand">Dr. Fixboi</span>
            <span class="date">${svg('calendar-days')} Due Dec 9, 2026</span>
            <button type="button" class="icon-button top-help" data-action="brief" aria-label="Open assignment brief" title="Assignment brief">${svg('circle-help')}</button>
          </div>
        </header>
        <main id="main" tabindex="-1" class="content">
          <div class="background-work">
            ${progressMarkup('startup')}
            ${state.view !== 'workspace' ? progressMarkup('outline') : ''}
            ${state.view !== 'library' ? progressMarkup('library') : ''}
            ${state.view !== 'search' ? progressMarkup('search') : ''}
          </div>
          ${({ workspace, library, search, citations })[state.view]()}
        </main>
      </div>
    </div>`;
  iconize(app);
  if (selection || previousInput?.startsWith('question-tab-')) {
    const input = document.getElementById(previousInput);
    input?.focus({ preventScroll: true });
    if (selection) input?.setSelectionRange(...selection);
  }
}

function workspace() {
  const assignment = outlineCoverage(state.outline, state.readings);
  const showCoverage = state.loaded && Boolean(state.outline);
  const sessionCount = assignment.sessions.length;
  const pendingOcr = state.readings.filter(reading => !reading.course && reading.pages.some(needsOcr)).length;
  return `
    <section class="hero">
      <div class="hero-copy">
        <p class="kicker"><span></span> DESIGN THEORY ESSAY</p>
        <h1>An argument built<br>from <em>evidence.</em></h1>
        <p>Define your own thesis, organize your ideas, and connect them to course readings. Margin guides your research and planning. You write the essay.</p>
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="draft-grid"></div><div class="art-axis y"></div><div class="art-axis x"></div>
        <div class="arch arch-back"></div><div class="arch arch-mid"></div><div class="arch arch-front"></div>
        <div class="art-dot dot-one"></div><div class="art-dot dot-two"></div>
      </div>
    </section>
    <div class="workspace-grid">
      <section class="panel compose">
        <header class="panel-header"><div class="section-icon olive">${svg('pencil')}</div><div><h2>Shape your argument</h2><p>Start with a question or working idea. The thesis builder helps you develop it in your own words.</p></div></header>
        <form id="research-form">
          <div class="label-row"><label for="research-prompt">Your research prompt</label><button type="button" class="text-button" data-action="example">Use an example</button></div>
          <textarea id="research-prompt" rows="5" maxlength="5000" placeholder="What are you trying to argue, and what design decision might it change?">${escape(state.prompt)}</textarea>
          ${matchingControls()}
          <div class="compose-controls">
            ${state.working ? button('Stop', 'x', 'stop') : '<button type="submit" class="button primary generate">' + svg('sparkles') + '<span>Generate outline</span></button>'}
          </div>
          ${!state.refining && !state.updatingAnswers ? progressMarkup('outline', 'compose-progress') : ''}
        </form>
        ${pendingOcr ? '<p class="workspace-scan">' + svg('scan-text') + ' ' + pendingOcr + (pendingOcr === 1 ? ' upload has scanned pages' : ' uploads have scanned pages') +
          ' that need OCR before their text can be used. <button type="button" class="text-button" data-action="library-view">Review scans</button></p>' : ''}
      </section>
      <section class="panel readiness">
        <header class="panel-header"><div class="section-icon violet">${svg('layers-3')}</div><div><h2>${state.outline ? 'Outline coverage' : 'Assignment targets'}</h2><p>ARCH 602 requirements</p></div></header>
        <div class="targets">
          <div class="target">${svg(showCoverage && assignment.assigned >= 8 ? 'check-circle-2' : 'book-open')}<div><strong>Assigned readings</strong><span>${showCoverage ? 'Cited in this outline' : 'Minimum to cite in your outline'}</span></div><b>${showCoverage ? assignment.assigned + ' / 8' : '8 min.'}</b></div>
          <div class="target">${svg(showCoverage && sessionCount === 3 ? 'check-circle-2' : 'layers-3')}<div><strong>Course sessions</strong><span>${showCoverage ? 'Distinct sessions among assigned citations' : 'Distinct sessions to cite from'}</span></div><b>${showCoverage ? sessionCount + ' / 3' : '3 required'}</b></div>
          ${showCoverage && sessionCount ? '<ul class="coverage-sessions">' + assignment.sessions.map(session => '<li>' + escape(session) + '</li>').join('') + '</ul>' : ''}
          <div class="target">${svg('quote')}<div><strong>Citation style</strong><span>Notes and Bibliography</span></div><b>Chicago 17</b></div>
        </div>
        ${courseCatalogURL ? button('Browse readings', 'book-open', 'library-view', 'light') : button('Add readings', 'plus', 'upload-library', 'light')}
      </section>
    </div>
    <section id="outline-area" class="outline-area" aria-labelledby="outline-title">
        <header class="section-heading"><div><h2 id="outline-title">Essay outline</h2><p>Organize your ideas and the readings you want to use.</p></div>
        ${state.outline ? button('Export outline', 'download', 'export') : ''}
      </header>
      ${state.refining ? '<div class="refinement-controls">' + progressMarkup('outline') + button('Stop refining', 'x', 'stop') + '</div>' : ''}
      ${state.outline ? outlineMarkup() : empty('file-text', 'Your outline will appear here', courseCatalogURL ? 'Enter a research prompt to build a plan with evidence from the course readings.' : 'Add course readings and a research prompt to generate a section-by-section plan with linked evidence.')}
    </section>`;
}

function empty(icon, title, copy, action = '') {
  return `<div class="empty"><div class="empty-icon">${svg(icon)}</div><h3>${title}</h3><p>${copy}</p>${action}</div>`;
}

function outlineMarkup() {
  const outline = state.outline;
  const coverage = outlineCoverage(outline, state.readings);
  const thesis = outline.thesisDraft;
  const changed = outline.readingIds.length !== state.readings.length || outline.readingIds.some(id => !getReading(id));
  const sectionLinks = ['Question', 'Position', 'Criteria', 'Design decision', 'Reflection'];
  return `
    <div class="outline-focus panel">
      <div class="section-icon olive">${svg('sparkles')}</div>
      <div class="outline-focus-text"><h3>${thesis ? 'Your thesis' : 'Research focus'}</h3><p>${escape(thesis || outline.query)}</p></div>
      ${outline.questions?.length ? `<div class="outline-next">
        <p>${thesis ? 'Refine your thesis or add a citation you want to use.' : 'Develop your claim or bring in a passage you already want to use.'}</p>
        <div class="outline-next-actions">
          ${button('Thesis builder', 'pencil', 'thesis-guide', 'primary', 'aria-controls="outline-questions"')}
          ${button('Reading notes', 'book-open', 'outline-reading-notes', 'secondary', 'aria-controls="outline-questions"')}
        </div>
      </div>` : ''}
    </div>
    <nav class="outline-jump" aria-label="Outline sections">
      ${sectionLinks.map((label, index) => button(label, null, 'outline-jump', 'secondary', 'data-id="' + index + '"')).join('')}
    </nav>
    ${outline.citationIssues?.length ? `<section class="callout coverage-help citation-issues">
      ${svg('triangle-alert')}<div><strong>Check the citations you entered</strong>
      <ul>${outline.citationIssues.map(issue => `<li><strong>${escape(issue.location)}</strong><p>${escape(issue.message)}</p>
        ${button(issue.field === 'prompt' ? 'Edit research prompt' : issue.field === 'sources' || !issue.field ? 'Edit reading notes' : 'Edit your answer',
          null, 'outline-reading-notes', 'secondary', 'data-id="' + escape(issue.field || 'sources') + '"')}
      </li>`).join('')}</ul></div>
    </section>` : ''}
    ${changed ? '<p class="callout">' + svg('triangle-alert') + ' Your library has changed. Generate the outline again to include new or removed readings.</p>' : ''}
    ${state.loaded && (coverage.assigned < 8 || coverage.sessions.length !== 3) ? `<div class="callout coverage-help">${svg('triangle-alert')}
      <div><p>The assignment asks for at least eight assigned readings from three course sessions. This outline cites ${coverage.assigned} assigned ${coverage.assigned === 1 ? 'reading' : 'readings'} from ${coverage.sessions.length} tagged ${coverage.sessions.length === 1 ? 'session' : 'sessions'}.</p>
      ${!coverage.untagged ? '<p>Develop your claim or add a reading you already know to improve coverage.</p>' : ''}
      ${coverage.untagged ? '<p>To count the remaining untagged readings, choose their course sessions under Edit details in the Reading library.</p>' : ''}
      </div>${coverage.untagged ? button('Review reading tags', 'book-open', 'library-view') : ''}</div>` : ''}
    ${outline.questions?.length ? followUpMarkup(outline) : ''}
    ${outline.sourceNotes ? '<details class="panel outline-source-notes"><summary>Your reading notes and citations</summary><p>' + escape(outline.sourceNotes) + '</p></details>' : ''}
    ${outline.sections.map((section, index) => {
      const evidence = section.evidence.filter(item => getReading(item.readingId));
      return `<article class="panel outline-section" id="outline-section-${index}" tabindex="-1" aria-labelledby="outline-section-title-${index}">
        <header><span class="outline-index">${formatNumber(index + 1)}</span><div><h3 id="outline-section-title-${index}">${section.title}</h3><p>${section.range}</p></div></header>
        ${section.answer ? '<div class="outline-answer"><strong>' + escape(section.answer.label) + '</strong><p>' + escape(section.answer.text) + '</p></div>'
          : '<p>' + escape(section.prompt) + '</p>'}
        ${section.task ? '<p class="writing-move">' + escape(section.task) + '</p>' : ''}
        ${evidence.length ? '<div class="section-evidence">' + evidence.map(item => evidenceCard(item, 'outline', 'S' + (index + 1) + 'P' + (section.evidence.indexOf(item) + 1))).join('') + '</div>' :
          index > 0 && index < 4 ? '<div class="outline-evidence-empty"><p>Try adding a more specific idea or a reading you want this section to use.</p>' +
            button('Search readings', 'search', 'search-view') + '</div>' : ''}
      </article>`;
    }).join('')}`;
}

function followUpMarkup(outline) {
  const followUp = state.followUp?.query === outline.query ? state.followUp : {};
  const answers = followUp.answers || {};
  const { questions } = outline;
  const active = questions.find(question => question.id === followUp.step)?.id || questions[0].id;
  const parts = questions.filter(question => question.thesisPart);
  const draftSteps = questions.filter(question => question.thesisPart || question.id === 'draft');
  const notes = questions.filter(question => !draftSteps.includes(question));
  return `<details class="panel follow-up" id="outline-questions" ${state.answerPanelOpen ? 'open' : ''}>
    <summary class="follow-up-heading">
      <span class="follow-up-icon">${svg('pencil')}</span>
      <span class="follow-up-title">Develop your outline</span>
      <span class="follow-up-meta"><span id="question-count">${thesisPartCount(parts, answers)}</span>${svg('chevron-down')}</span>
    </summary>
    <form id="follow-up-form">
      <div class="follow-up-tabs" role="tablist" aria-label="Thesis builder and outline notes">
        ${questionTabs('Thesis builder', draftSteps, active, answers)}
        ${questionTabs('Outline notes', notes, active, answers)}
      </div>
      <div class="follow-up-editor">
        ${questions.map(({ id, question, thesisPart }, index) => {
          const step = thesisSteps[id];
          const feedback = thesisFeedback(id, answers);
          return `<section id="question-panel-${id}" role="tabpanel" aria-labelledby="question-tab-${id}" ${id === active ? '' : 'hidden'}>
            <header class="thesis-step">
              <p class="thesis-step-number">${thesisPart || id === 'draft' ? 'Step ' + (index + 1) + ' of ' + draftSteps.length : 'Outline notes'}</p>
              <h3>${escape(step.title)}</h3>
              <p id="thesis-guidance-${id}">${escape(step.guidance)}</p>
            </header>
            ${id === 'draft' ? `<div class="thesis-assembly">
              <h4>Your thesis parts</h4>
              <dl id="thesis-parts" class="thesis-parts">${thesisPartsMarkup(parts, answers)}</dl>
              <ol>
                <li>State your claim and place it within the scope you named.</li>
                <li>Connect the claim to your reason so the reader can see why it follows.</li>
                <li>Say what changes in the design. Use a second sentence if the first is crowded.</li>
              </ol>
            </div>` : ''}
            <label for="outline-answer-${id}">${escape(question)}</label>
            ${id === 'sources' ? '<p class="reading-location-help" id="reading-location-help">Name a reading and a location, such as “Benjamin, section XV” or “Benjamin, PDF page 14.” Use “PDF page” for the page shown by your viewer.</p>' : ''}
            <textarea id="outline-answer-${id}" name="${id}" rows="4" maxlength="1800" placeholder="${escape(step.placeholder)}"
              aria-describedby="thesis-guidance-${id}${id === 'sources' ? ' reading-location-help' : ''}">${escape(answers[id] || '')}</textarea>
            <div id="thesis-feedback-${id}" class="thesis-feedback" aria-live="polite">${feedbackMarkup(feedback)}</div>
            ${id === 'draft' ? `<details class="thesis-check thesis-example">
              <summary>See a weak and a strong thesis</summary>
              <div class="thesis-example-pair">
                <p><strong>Weak</strong>“School lunches are important.” This names a topic and leaves the reader guessing what the writer wants to change.</p>
                <p><strong>Stronger</strong>“A high school should give all students the same amount of time to eat after they collect lunch, because long serving lines can leave some students with less time to eat.”</p>
              </div>
              <p>The stronger thesis proposes a change, limits it to lunch at a high school, and gives a reason the writer can test by timing the serving lines and how long students have to eat.</p>
            </details>` : ''}
          </section>`;
        }).join('')}
      </div>
      <div class="follow-up-actions">
        <div class="thesis-controls">
          ${button('Previous step', null, 'thesis-previous', 'secondary', active === questions[0].id ? 'hidden' : '')}
          ${button('Next step', null, 'thesis-next', 'secondary', active === questions.at(-1).id ? 'hidden' : '')}
        </div>
        <div class="thesis-submit">
          <p>Update the outline to use your notes and thesis draft.</p>
          ${state.updatingAnswers && !state.refining ? button('Stop', 'x', 'stop') :
            '<button class="button primary" type="submit">' + svg('sparkles') + '<span>Update outline</span></button>'}
        </div>
        ${state.updatingAnswers && !state.refining ? progressMarkup('outline') : ''}
      </div>
    </form>
  </details>`;
}

function questionTabs(title, questions, active, answers) {
  return `<p class="thesis-tab-group" aria-hidden="true">${title}</p>${questions.map(({ id, label }) => `
    <button type="button" id="question-tab-${id}" class="question-tab" role="tab" aria-selected="${id === active}"
      aria-controls="question-panel-${id}" tabindex="${id === active ? 0 : -1}" data-action="question" data-id="${id}">
      <span>${escape(label)}</span><span class="question-check" data-question-check="${id}" ${answers[id]?.trim() ? '' : 'hidden'}>${svg('check')}</span>
    </button>`).join('')}`;
}

function thesisPartCount(parts, answers) {
  return parts.filter(({ id }) => answers[id]?.trim()).length + ' of ' + parts.length + ' parts filled';
}

function thesisPartsMarkup(parts, answers) {
  return parts.map(({ id, label }) => {
    const text = answers[id]?.trim();
    const action = text ? 'Edit' : 'Add';
    return `<div class="thesis-part">
      <dt>${escape(label)}</dt>
      <dd ${text ? '' : 'class="thesis-part-empty"'}>${text ? escape(text) : 'Still to add'}</dd>
      <button type="button" class="text-button" data-action="thesis-edit" data-id="${id}" aria-label="${action} ${escape(label.toLowerCase())}">${action}</button>
    </div>`;
  }).join('');
}

function feedbackMarkup({ strength = '', next = '' }) {
  return `<p class="thesis-strength" ${strength ? '' : 'hidden'}><strong>Working well</strong><span>${escape(strength)}</span></p>
    <p class="thesis-nudge" ${next ? '' : 'hidden'}><strong>Try next</strong><span>${escape(next)}</span></p>`;
}

function updateThesisFeedback(id, answers) {
  const panel = document.getElementById('thesis-feedback-' + id);
  const { strength = '', next = '' } = thesisFeedback(id, answers);
  for (const [selector, text] of [['.thesis-strength', strength], ['.thesis-nudge', next]]) {
    const row = panel.querySelector(selector);
    const content = row.querySelector('span');
    if (content.textContent !== text) content.textContent = text;
    row.hidden = !text;
  }
}

function selectQuestion(tab, focus = false) {
  const form = tab.closest('form');
  const tabs = [...form.querySelectorAll('[role="tab"]')];
  const { query, questions } = state.outline;
  if (state.followUp?.query !== query) state.followUp = { query, answers: {} };
  state.followUp.step = tab.dataset.id;
  saveDraft({ ...loadDraft(), followUp: state.followUp });
  for (const option of tabs) {
    option.setAttribute('aria-selected', option === tab);
    option.tabIndex = option === tab ? 0 : -1;
    document.getElementById(option.getAttribute('aria-controls')).hidden = option !== tab;
  }
  form.querySelector('[data-action="thesis-next"]').hidden = tab === tabs.at(-1);
  form.querySelector('[data-action="thesis-previous"]').hidden = tab === tabs[0];
  if (tab.dataset.id === 'draft') {
    form.querySelector('#thesis-parts').innerHTML = thesisPartsMarkup(questions.filter(question => question.thesisPart), state.followUp.answers);
  }
  updateThesisFeedback(tab.dataset.id, state.followUp.answers);
  if (focus) tab.focus();
}

function markedText(text, query) {
  let start = 0;
  let html = '';
  for (const [from, to] of searchHighlights(text, query)) {
    html += escape(text.slice(start, from)) + '<mark>' + escape(text.slice(from, to)) + '</mark>';
    start = to;
  }
  return html + escape(text.slice(start));
}

function citationUse(item, label = '') {
  const outline = state.outline;
  if (!label && outline?.synthesis?.uses) {
    for (const [sectionIndex, section] of outline.sections.entries()) {
      const index = section.evidence.indexOf(item);
      if (index >= 0) {
        label = 'S' + (sectionIndex + 1) + 'P' + (index + 1);
        break;
      }
    }
  }
  return (label && outline?.synthesis?.uses?.[label]) || item.use || '';
}

function evidenceCard(item, collection, label = '') {
  const reading = getReading(item.readingId);
  if (!reading) return '';
  const use = collection === 'outline' ? citationUse(item, label) : '';
  const sourceDetails = [reading.meta.authors, courseSessionLabel(reading.meta.session)].filter(Boolean).join(' · ');
  const useLabel = item.anchor || (use && use !== item.use) ? 'How it connects' : 'Connection to test';
  const location = item.requestedLocator?.section ? 'Section ' + item.requestedLocator.value : 'PDF page ' + item.page;
  return `<button type="button" class="evidence-card${collection === 'search' ? ' search-result' : ''}" data-action="evidence" data-collection="${collection}" data-key="${escape(candidateKey(item))}">
    <span class="evidence-heading">
      <span class="evidence-icon">${svg('file-text')}</span>
      <span class="evidence-source"><strong>${label ? '<small>' + label + '</small> ' : ''}${escape(readingTitle(reading))}</strong>
        ${sourceDetails ? '<span class="evidence-location">' + escape(sourceDetails) + '</span>' : ''}
        ${item.requested ? '<span class="evidence-request">From your notes · ' + escape(item.requested) + '</span>' : ''}
      </span>${svg('chevron-right')}
    </span>
    <span class="evidence-passage">
      <span class="evidence-label">${svg('quote')} Quoted passage <span class="evidence-location">${escape(location)}</span></span>
      <span class="excerpt">${markedText(item.text, collection === 'search' ? state.search : '')}</span>
    </span>
    ${use ? '<span class="evidence-guidance"><span class="evidence-label">' + svg('pencil') + ' ' + useLabel + '</span><span class="evidence-use">' + escape(use) + '</span></span>' : ''}
  </button>`;
}

function intro(kicker, title, copy, action = '') {
  return `<header class="page-intro"><div><p class="kicker"><span></span> ${kicker}</p><h1>${title}</h1><p>${copy}</p></div>${action}</header>`;
}

function library() {
  const builtIn = courseReadings();
  const uploads = state.readings.filter(reading => !reading.course);
  const scanned = uploads.filter(reading => reading.pages.some(needsOcr));
  const scanPages = scanned.reduce((total, reading) => total + reading.pages.filter(needsOcr).length, 0);
  const courseGroups = Map.groupBy(builtIn, reading => courseSessionLabel(reading.meta.session) || 'Additional readings from the final lecture (December 02)');
  const introCopy = courseCatalogURL
    ? 'Search the course readings and collect evidence for your own argument. Bring in additional PDFs to search them alongside the course library.'
    : 'Add your assigned readings, confirm their publication details, and organize them by course session.';
  return `
    ${intro('SOURCE MATERIAL', 'Reading library', introCopy)}
    ${courseCatalogURL ? `<section class="course-library">
      <div class="section-heading"><div><h2>Course readings</h2><p>${state.courseError ? 'Course library unavailable' : !state.loaded ? 'Opening the preloaded course library…' : builtIn.length + ' preloaded readings · indexed with OCR where needed'}</p></div>
        <a class="button secondary" href="https://drive.google.com/file/d/1PKwmNZWwsG7s0ZGrAvRFZVSg_2pufq-N/view" target="_blank" rel="noopener noreferrer">Course reading list</a></div>
      ${state.courseError ? '<p class="callout">' + escape(state.courseError) + ' Try reloading this page.</p>' :
        [...courseGroups.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([session, readings]) => `<details class="course-session panel">
          <summary><span>${escape(session)}</span><span class="session-count">${readings.length} ${readings.length === 1 ? 'reading' : 'readings'}</span></summary>
          <div class="reading-rows">${readings.map(readingRow).join('')}</div>
        </details>`).join('')}
    </section>` : ''}
    <section class="library-list"><div class="section-heading"><div><h2>${courseCatalogURL ? 'Additional readings' : 'Your readings'}</h2>
      <p>${uploads.length} ${uploads.length === 1 ? 'upload' : 'uploads'} in this browser</p></div>
      </div>
      ${scanned.length ? `<div class="callout ocr-notice">${svg('scan-text')}<div><strong>Scanned pages need OCR</strong>
        <p>${scanPages} ${scanPages === 1 ? 'page needs' : 'pages need'} text recognition before Margin can search, interpret, or cite text from ${scanPages === 1 ? 'it' : 'them'}. The readable pages are already available.</p>
      </div>${button('Run OCR on scans', 'scan-text', 'ocr-all', 'secondary', state.uploading ? 'disabled' : '')}</div>` : ''}
      <div id="dropzone" class="dropzone">
        <div class="empty-icon">${svg('upload')}</div>
        <strong>${courseCatalogURL ? 'Add another source' : 'Drop your course PDFs here'}</strong><p>Text PDFs are indexed immediately. Image-only pages can be processed with OCR.</p>
        <div class="upload-actions">${button('Choose PDFs', 'plus', 'upload', 'primary', state.uploading ? 'disabled' : '')}
        ${button('Choose a folder', 'folder-open', 'folder', 'secondary', state.uploading ? 'disabled' : '')}
        ${!courseCatalogURL ? button('Import Drive list', 'download', 'drive-import', 'secondary', state.uploading ? 'disabled' : '') : ''}</div>
        <input id="drive-input" type="file" accept="application/json,.json" hidden>
        <input id="pdf-input" type="file" accept="application/pdf,.pdf" multiple hidden>
        <input id="folder-input" type="file" webkitdirectory multiple hidden>
        ${progressMarkup('library', 'library-progress')}
      </div>
      ${uploads.length ? '<div class="panel reading-rows uploaded-readings">' + uploads.map(readingRow).join('') + '</div>' : ''}
    </section>`;
}

function readingRow(reading) {
  const scan = reading.course ? 0 : reading.pages.filter(needsOcr).length;
  const session = courseSessionLabel(reading.meta.session);
  const missing = missingFields(reading.meta);
  return `<article class="reading-row">
    <span class="section-icon violet">${svg('file-text')}</span>
    <div class="reading-description"><h3>${escape(readingTitle(reading))}</h3>
      <p>${escape([reading.meta.authors, reading.meta.year, session].filter(Boolean).join(' · ') || reading.fileName)}</p>
      <div class="tags"><span>${reading.pages.length} PDF ${reading.pages.length === 1 ? 'page' : 'pages'}</span>
      <span>${reading.meta.assigned ? 'Assigned' : reading.course && session ? 'Optional course reading' : 'Additional source'}</span>
      ${scan ? '<span class="tag-warn">' + scan + (scan === 1 ? ' page needs OCR' : ' pages need OCR') + '</span>' : ''}
      ${reading.meta.assigned && !session ? '<span class="tag-warn">Choose a course session</span>' : ''}
      ${!reading.meta.confirmed || missing.length ? '<span class="tag-warn">Check citation details</span>' : ''}</div>
    </div>
    <div class="row-actions">
      ${scan ? button('Run OCR', 'scan-text', 'ocr', 'secondary', 'data-id="' + escape(reading.id) + '"' + (state.uploading ? ' disabled' : '')) : ''}
      ${button('Edit details', 'pencil', 'metadata', 'secondary', 'data-id="' + escape(reading.id) + '"')}
    </div>
  </article>`;
}

function search() {
  return `
    ${intro('FIND A PASSAGE', 'Passage search', 'Search your readings by exact wording or keywords. Open a result to verify it on the original PDF page.')}
    <form id="search-form" class="panel search-form"><label for="passage-query">Word or phrase</label><div class="search-controls"><input id="passage-query" type="search" value="${escape(state.searchInput)}" placeholder="For example, ornament and structure" required><button type="submit" class="button primary">${svg('search')} Search</button></div>${progressMarkup('search', 'compose-progress')}</form>
    <div class="section-heading space-top"><div><h2>Results</h2>${state.search && !state.searching ? '<p>' + state.results.length + ' matching ' + (state.results.length === 1 ? 'page' : 'pages') + '</p>' : ''}</div></div>
    ${state.searching ? '' : `
    ${state.results.length ? '<div class="result-list">' + state.results.map(item => evidenceCard(item, 'search')).join('') + '</div>' :
      empty('search', state.search ? 'No matching passages' : 'Find text across your readings', state.search ? 'Try a shorter phrase or check whether your scanned readings need OCR.' : 'Exact phrase matches appear first, followed by passages containing all search terms.')}`}
  `;
}

function citations() {
  const items = validEvidence();
  return `
    ${intro('VERIFY YOUR SOURCES', 'Citation desk', 'Review source passages and copy Chicago notes, bibliography entries, APA references, and MLA citations.')}
    ${items.length ? '<div class="result-list">' + items.map(item => evidenceCard(item, 'outline')).join('') + '</div>' :
      empty('quote', 'No outline citations yet', 'Generate an outline to collect its cited passages here. You can also open a citation directly from your passage search.', button('Go to passage search', 'search', 'search-view', 'secondary'))}
  `;
}

function showModal(title, kicker, body, options = {}) {
  const wasOpen = dialog.open;
  dialog.className = options.wide ? 'wide-dialog' : '';
  dialog.innerHTML = `<div class="dialog-head"><div><p class="kicker"><span></span> ${kicker}</p><h2 id="dialog-title">${escape(title)}</h2></div><button type="button" class="icon-button" data-action="close" aria-label="Close dialog">${svg('x')}</button></div>${body}`;
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  iconize(dialog);
  if (!wasOpen) dialog.showModal();
}

function showBrief() {
  showModal('Design Theory Essay', 'ARCH 602 ASSIGNMENT BRIEF', `
    <div class="brief-body">
      <blockquote>How can ideas encountered in architectural theory help you construct a framework for making architectural judgments and decisions?</blockquote>
      <dl><div><dt>Due</dt><dd>December 9, 2026</dd></div><div><dt>Length</dt><dd>2,000–3,000 words, excluding notes and bibliography</dd></div><div><dt>Readings</dt><dd>At least eight assigned readings from three course sessions</dd></div><div><dt>Formatting</dt><dd>Chicago Manual of Style, 17th edition, Notes and Bibliography</dd></div></dl>
      <h3>Three levels of thinking</h3><ol><li>Establish a cultural or disciplinary position about architecture today.</li><li>Turn the position into a design sensibility or way of working.</li><li>Demonstrate one concrete consequence for an architectural decision or project.</li></ol>
    </div>`);
}

function matchingControls() {
  const advanced = state.language !== 'keywords';
  const full = ['semantic', 'synthesis'].includes(state.language);
  const connectionDownload = !isMobileBrowser() && Boolean(navigator.gpu);
  return `<fieldset class="matching-settings" aria-describedby="matching-explanation" ${state.working ? 'disabled' : ''}>
    <legend>Reading matching</legend>
    <div class="matching-switch">
      <label class="matching-choice"><input id="matching-basic" type="radio" name="matching" value="basic" ${advanced ? '' : 'checked'}><span>Basic</span></label>
      <label class="matching-choice"><input id="matching-advanced" type="radio" name="matching" value="advanced" ${advanced ? 'checked' : ''}><span>Advanced</span></label>
    </div>
    <p id="matching-explanation" class="matching-explanation"><strong>Basic</strong> uses course concepts, keywords, and sources you name. <strong>Advanced</strong> also looks for passages that express related ideas in different words, using a preprocessed index under 1 MB. Both keep your prompt and PDFs on this device.</p>
    ${advanced ? `<div class="matching-extra">
      <label class="checkbox"><input id="matching-full" type="checkbox" name="matching-full" ${full ? 'checked' : ''}> Use the full on-device model</label>
      <p>Optional for unfamiliar wording and topics. The first use downloads about 40–60 MB, or 15–20 seconds at 25 Mbps, plus loading time.</p>
      ${full && (connectionDownload || globalThis.LanguageModel) ? `<label class="checkbox"><input id="matching-notes" type="checkbox" name="matching-notes" ${state.language === 'synthesis' ? 'checked' : ''}> Add model-assisted notes on how readings connect to my ideas</label>
      <p>${connectionDownload
        ? 'Uses a ready browser model when available. Otherwise the desktop notes model downloads about 1.75 GB, or 10 minutes at 25 Mbps.'
        : 'Uses a browser model that is already available on this device.'}</p>` : ''}
    </div>` : ''}
  </fieldset>`;
}

function field(meta, key, label, placeholder = '', options = '') {
  return `<label class="field"><span>${label}</span><input name="${key}" value="${escape(meta[key])}" placeholder="${placeholder}" ${options}></label>`;
}

function showMetadata(reading, fromEvidence = false) {
  if (!reading) return;
  const m = reading.meta;
  const session = courseSessionLabel(m.session);
  const sessions = [...new Set([...courseSessions, session].filter(Boolean))];
  showModal('Edit citation details', 'READING LIBRARY', `
    <form id="metadata-form" class="dialog-form" data-id="${escape(reading.id)}" data-back="${fromEvidence}">
      <p class="form-hint file-hint">${svg('file-text')} ${escape(reading.fileName)}${m.provenance ? ' · ' + escape(m.provenance) : ''}</p>
      <div class="metadata-grid">
        ${field(m, 'title', 'Title', '', 'required')}
        <label class="field"><span>Publication type</span><select name="kind">
          ${[['book', 'Book'], ['chapter', 'Book chapter or essay'], ['article', 'Journal article']].map(([key, label]) => '<option value="' + key + '" ' + (m.kind === key ? 'selected' : '') + '>' + label + '</option>').join('')}
        </select></label>
        ${field(m, 'authors', 'Authors', 'First Last; First Last')}
        ${field(m, 'translators', 'Translators', 'First Last; First Last')}
        ${field(m, 'year', 'Year', '1993')}
        ${field(m, 'container', 'Book or journal title')}
        ${field(m, 'editors', 'Editors', 'First Last; First Last')}
        ${field(m, 'publisher', 'Publisher')}
        ${field(m, 'place', 'Publication city')}
        ${field(m, 'volume', 'Journal volume')}
        ${field(m, 'issue', 'Journal issue')}
        ${field(m, 'issueDate', 'Issue date', 'Winter 1983')}
        ${field(m, 'publicationPages', 'Chapter or article page range', '24–31')}
        ${field(m, 'edition', 'Edition', '2nd ed.')}
        ${field(m, 'shortTitle', 'Short title for notes')}
        ${field(m, 'apaTitle', 'APA title in sentence case')}
        ${field(m, 'doi', 'DOI')}
        ${field(m, 'url', 'Publication URL', 'https://…', 'type="url"')}
        <label class="field"><span>Course session</span><select name="session">
          <option value="">Choose a course session</option>
          ${sessions.map(label => '<option value="' + escape(label) + '"' + (label === session ? ' selected' : '') + '>' + escape(label) + '</option>').join('')}
        </select></label>
      </div>
      <div class="page-mapping"><h3>Printed page numbers</h3><p class="form-hint">If the PDF page and printed number differ, enter one pair. For a scanned spread, enter the left-hand printed page.</p>
        <div class="metadata-grid">${field(m, 'firstPdfPage', 'PDF page', '1', 'type="number" min="1" max="' + reading.pages.length + '"')}
        ${field(m, 'firstPrintPage', 'Printed page number', '77', 'type="number" min="1"')}
        <label class="field"><span>Printed pages per PDF page</span><select name="pagesPerSheet"><option value="1">One page</option><option value="2" ${m.pagesPerSheet === '2' ? 'selected' : ''}>Two pages, side by side</option></select></label></div>
      </div>
      <label class="checkbox"><input type="checkbox" name="assigned" ${m.assigned ? 'checked' : ''}> Assigned course reading</label>
      <label class="checkbox"><input type="checkbox" name="confirmed" ${m.confirmed ? 'checked' : ''}> I’ve checked these details against the publication</label>
      ${progressMarkup('save-reading')}
      <div class="dialog-actions spaced">
        ${reading.course ? '' : button('Remove reading', 'trash-2', 'remove', 'danger-text', 'data-id="' + escape(reading.id) + '"')}
        <button type="submit" class="button primary">Save details</button>
      </div>
    </form>`, { wide: true });
}

function citationMarkup() {
  return modalFormats.filter(format => format.group === state.citationStyle).map(format => `
    <article class="citation-format"><div><h3>${format.label}</h3><p>${citationHtml(format)}</p></div>
      <button type="button" class="icon-button" data-action="copy" data-format="${escape(format.label)}" aria-label="Copy ${escape(format.label)}" title="Copy citation">${svg('copy')}</button>
    </article>`).join('');
}

function referenceButtons(scope) {
  return '<div class="reference-downloads"><span>Export to a citation manager</span><div>' +
    button('RIS', 'download', 'export-reference', 'secondary', 'data-format="ris" data-scope="' + scope + '"') +
    button('BibTeX', 'download', 'export-reference', 'secondary', 'data-format="bib" data-scope="' + scope + '"') +
    '</div></div>';
}

async function showEvidence(item, { full = false, highlighted = true, query = '', note = '' } = {}) {
  const reading = getReading(item.readingId);
  const page = reading?.pages.find(page => page.number === item.page);
  if (!page) return;
  const view = { item, full, highlighted, query, note };
  modalState = view;
  const progress = label => {
    if (modalState === view) setProgress('evidence', label, 'PDF page ' + item.page);
  };
  progress('Opening PDF tools…');
  showModal(readingTitle(reading), 'SOURCE EVIDENCE', '<div class="evidence-body">' + progressMarkup('evidence') + '</div>', { wide: true });
  let tools;
  try {
    tools = await getPdf();
  } catch {
    if (modalState === view) {
      progress();
      showModal(readingTitle(reading), 'SOURCE EVIDENCE', '<div class="evidence-body"><p role="alert">The PDF tools could not load. Try opening this citation again.</p></div>');
    }
    return;
  }
  if (modalState !== view) return;
  const { renderEvidence } = tools;
  const passageLines = page.lines.slice(item.start, item.end + 1);
  const region = passageBounds(page, item.start, item.end);
  const locator = evidenceLocator(reading, page, region, item);
  view.locator = locator;
  modalFormats = citationFormats(reading.meta, locator);
  const missing = missingFields(reading.meta);
  if (captureURL) URL.revokeObjectURL(captureURL);
  captureURL = undefined;
  showModal(readingTitle(reading), 'SOURCE EVIDENCE', `
    <div class="evidence-body">
      <div class="proof-header"><div><strong>PDF page ${item.page}${locator.provisional ? '' : (locator.section ? ' · section ' : ' · citation page ') + escape(locator.value)}</strong><p>${escape(locator.basis)}${page.ocr ? ' · OCR transcript' : ''}</p></div>
      ${button(full ? 'Passage crop' : 'Full page', 'panel-top', 'toggle-capture', 'secondary')}</div>
      <figure class="proof-image" id="proof-image">${progressMarkup('evidence')}</figure>
      <div class="proof-actions">${button(highlighted ? 'Hide highlights' : 'Show highlights', null, 'toggle-highlight', 'secondary', 'aria-pressed="' + highlighted + '"')}
      ${button('Download PNG', 'download', 'save-image', 'secondary', 'id="save-image" disabled')}
      ${button(reading.sourcePath ? 'Open original image' : 'Open original PDF', 'file-text', 'open-pdf', 'secondary')}</div>
      <details class="transcript"><summary>Passage transcript</summary><blockquote>${markedText(item.text, query)}</blockquote></details>
      ${note ? '<section class="proof-note"><h3>' + (item.anchor ? 'How it connects' : 'Connection to test') + '</h3><p>' + escape(note) + '</p></section>' : ''}
      ${missing.length || !reading.meta.confirmed || locator.provisional ? `<div class="callout metadata-callout">${svg('triangle-alert')}<span>${missing.length ? 'Missing details: ' + escape(missing.join(', ')) + '.' : locator.provisional ? 'Confirm the printed page number for the citation.' : 'Check the publication details before submitting.'}</span>
        <button type="button" class="text-button" data-action="edit-evidence" data-id="${escape(reading.id)}">Edit details</button></div>` : ''}
      <div class="style-tabs" aria-label="Citation style">${['Chicago 17', 'APA 7', 'MLA 9'].map(style =>
        '<button type="button" aria-pressed="' + (style === state.citationStyle) + '" class="' + (style === state.citationStyle ? 'active' : '') + '" data-action="style" data-style="' + style + '">' + style + '</button>').join('')}</div>
      <div id="citation-formats">${citationMarkup()}</div>
      ${referenceButtons('single')}
      ${progressMarkup('clipboard')}
    </div>`, { wide: true });
  const target = dialog.querySelector('#proof-image');
  try {
    const blob = await renderEvidence(reading, item.page, full ? null : region, highlighted ? passageLines : [], progress);
    if (modalState !== view || target !== dialog.querySelector('#proof-image') || !dialog.open) return;
    captureURL = URL.createObjectURL(blob);
    const image = document.createElement('img');
    image.src = captureURL;
    image.alt = (full ? 'Original PDF page ' : 'Passage crop from PDF page ') + item.page + (highlighted ? ' with the cited text highlighted' : '');
    target.replaceChildren(image);
    dialog.querySelector('#save-image').disabled = false;
  } catch (error) {
    if (target === dialog.querySelector('#proof-image')) {
      const message = document.createElement('p');
      message.setAttribute('role', 'status');
      message.textContent = error.message?.startsWith('The PDF changed') ? error.message : 'The screenshot could not render. You can open the original PDF.';
      target.replaceChildren(message);
    }
  } finally {
    progress();
  }
}

async function fileId(file) {
  if (!crypto.subtle) return [file.name, file.size, file.lastModified].join(':');
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function upload(files, drive = false) {
  if (state.uploading) return;
  if (!state.loaded) return notify('The reading library is opening. Try again in a moment.');
  if (state.working) return notify('Wait for the current outline to finish before importing more readings.');
  const pdfs = [...files].filter(file => /\.pdf$/i.test(file.name) || file.type === 'application/pdf');
  if (!pdfs.length) return notify('Choose one or more PDF files.');
  state.uploading = true;
  setProgress('library', 'Opening PDF tools…');
  render();
  const errors = [];
  let added = 0;
  try {
    const { indexPdf } = await getPdf();
    for (const [index, entry] of pdfs.entries()) {
      try {
        const detail = 'File ' + (index + 1) + ' of ' + pdfs.length + ' · ' + entry.name;
        setProgress('library', drive ? 'Downloading from Drive…' : 'Opening PDF…', detail);
        const file = drive ? await downloadDrivePdf(entry) : entry;
        setProgress('library', 'Checking for duplicates…', detail);
        const id = await fileId(file);
        if (getReading(id)) continue;
        const data = await indexPdf(file, (completed, total) =>
          setProgress('library', 'Indexing PDF…', detail, { completed, total, unit: 'pages' }), entry.metadata);
        const reading = { ...data, meta: { ...data.meta, assigned: !courseCatalogURL }, id, created: Date.now() };
        setProgress('library', 'Saving your reading…', detail);
        await saveReading(reading);
        state.readings.push(reading);
        added++;
      } catch (error) {
        errors.push(entry.name + ' (' + (error.name === 'PasswordException' ? 'password protected' : error.message || 'could not open') + ')');
      }
    }
  } catch (error) {
    errors.push(error.message || 'Could not load the PDF tools.');
  } finally {
    state.uploading = false;
    setProgress('library');
    render();
  }
  if (errors.length) notify(added + ' added. Could not open ' + errors.length + ' files. ' + errors.slice(0, 3).join('; '));
  else notify(added ? added + (added === 1 ? ' reading added.' : ' readings added.') : 'These PDFs are already in your library.');
}

async function runOcr(readings) {
  if (!readings.length || state.uploading) return;
  if (state.working) return notify('Wait for the current outline to finish before running OCR.');
  state.uploading = true;
  setProgress('library', 'Loading OCR…');
  render();
  let failed = 0;
  try {
    const { withOcr } = await getPdf();
    await withOcr(async recognize => {
      for (const [index, reading] of readings.entries()) {
        try {
          const detail = 'File ' + (index + 1) + ' of ' + readings.length + ' · ' + readingTitle(reading);
          setProgress('library', 'Opening scan…', detail);
          const updated = await recognize(reading, (completed, total) =>
            setProgress('library', 'Recognizing scanned text…', detail, { completed, total, unit: 'pages' }));
          setProgress('library', 'Saving recognized text…', detail);
          await saveReading(updated);
          state.readings = state.readings.map(item => item.id === updated.id ? updated : item);
        } catch (error) {
          failed++;
        }
      }
    });
    notify(failed ? 'OCR finished with ' + failed + ' documents that could not be scanned.' : 'OCR complete. Check the PDF crop before quoting scanned text.');
  } catch (error) {
    notify('OCR failed: ' + (error.message || 'could not load the OCR engine'));
  } finally {
    state.uploading = false;
    setProgress('library');
    render();
  }
}

async function buildOutline(updatingAnswers = false) {
  if (state.working) return;
  if (!state.loaded) return notify('The reading library is still opening.');
  if (state.uploading) return notify('Wait for the reading library to finish updating.');
  const query = cleanQuery(state.prompt);
  if (query.length < 8) {
    document.querySelector('#research-prompt')?.focus();
    return notify('Enter a research question, thesis, or idea before generating an outline.');
  }
  if (!state.readings.some(reading => reading.pages.some(page => page.characterCount >= 36))) {
    return notify('Add a searchable PDF or run OCR in the Reading library to make scanned text available.');
  }
  const readings = [...state.readings];
  const language = state.language;
  const answers = state.followUp?.query === query ? { ...state.followUp.answers } : {};
  outlineController = new AbortController();
  const { signal } = outlineController;
  state.working = true;
  state.updatingAnswers = updatingAnswers;
  const progress = (label, detail, counts) => setProgress('outline', label, detail, counts);
  progress(updatingAnswers ? 'Updating your outline…' : 'Building your outline…',
    'Matching your ideas with the readings.');
  render();
  const messages = [];
  let worker;
  try {
    const guide = await withTimeout(signal, 3000, 'Loading reading topics timed out.', () => loadPreparedGuide())
      .catch(() => signal.throwIfAborted());
    worker = new Worker(new URL('./outline-worker.js', import.meta.url), { type: 'module' });
    const library = readings.map(({ id, meta, pages, course }) => ({ id, meta, pages, course }));
    let outline = await withTimeout(signal, 45000, 'Building the outline timed out.', taskSignal =>
      requestWorker(worker, { query, readings: library, answers, guide }, taskSignal));
    state.outline = outline;
    if (state.followUp?.query !== query) state.followUp = { query, answers };
    state.refining = language !== 'keywords';
    persist();
    if (state.view === 'workspace') {
      render();
      document.querySelector('#outline-area')?.scrollIntoView({ behavior: 'instant', block: 'start' });
    }
    if (language !== 'keywords') {
      try {
        const semantic = await rankByMeaning(query, readings, progress, signal, answers, language === 'prepared');
        if (semantic.length) {
          progress('Updating the outline…', 'Adding related passages to each section.');
          outline = await withTimeout(signal, 45000, 'Updating the outline timed out.', taskSignal =>
            requestWorker(worker, { query, semantic, answers }, taskSignal));
          state.outline = outline;
          persist();
          if (state.view === 'workspace') render();
        }
      } catch {
        if (signal.aborted) return;
        messages.push('Advanced matching was unavailable. Your outline uses Basic matching.');
      }
    }
    worker.terminate();
    worker = undefined;
    if (language === 'synthesis' && outline.sections.some(section => section.evidence.length)) {
      try {
        const synthesis = await addSynthesis(outline, readings, progress, signal);
        if (synthesis && !signal.aborted) {
          state.outline = { ...outline, synthesis };
          persist();
        }
      } catch {
        if (signal.aborted) return;
        messages.push('The outline includes source evidence and follow-up questions. The on-device model was unavailable.');
      }
    }
    if (!signal.aborted && messages.length) notify(messages.join(' '));
  } catch (error) {
    if (!signal.aborted) notify('Could not generate the outline: ' + (error.message || 'unexpected error'));
  } finally {
    worker?.terminate();
    outlineController = undefined;
    state.working = false;
    state.refining = false;
    state.updatingAnswers = false;
    progress();
    render();
  }
}

async function runPassageSearch(query) {
  if (!query) return;
  if (!state.loaded) return notify('Wait for the readings to finish opening before searching.');
  searchController?.abort();
  const controller = new AbortController();
  searchController = controller;
  state.search = query;
  state.searchInput = query;
  state.searching = true;
  state.results = [];
  const readings = state.readings.map(({ id, meta, pages }) => ({ id, meta, pages }));
  const update = (completed, total) => setProgress('search', 'Searching readings…', query, { completed, total, unit: 'readings' });
  update(0, readings.length);
  render();
  let worker;
  try {
    worker = new Worker(new URL('./outline-worker.js', import.meta.url), { type: 'module' });
    const results = await withTimeout(controller.signal, 45000, 'The passage search timed out.', signal =>
      requestWorker(worker, { query, readings, search: true }, signal,
        ({ progress: completed, total }) => update(completed, total)));
    if (searchController === controller) state.results = results.filter(item => getReading(item.readingId));
  } catch (error) {
    if (!controller.signal.aborted) notify(error.message || 'Could not search the readings.');
  } finally {
    worker?.terminate();
    if (searchController === controller) {
      searchController = undefined;
      state.searching = false;
      setProgress('search');
      if (state.view === 'search') render();
    }
  }
}

function download(url, name) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}

function downloadReferences(format, scope) {
  if (format !== 'ris' && format !== 'bib') return;
  const single = modalState && getReading(modalState.item.readingId);
  const references = scope === 'outline'
    ? [...new Map(validEvidence().map(item => {
      const reading = getReading(item.readingId);
      return [reading.meta.courseReadingKey || reading.id, { meta: reading.meta }];
    })).values()]
    : single ? [{ meta: single.meta, locator: modalState.locator }] : [];
  if (!references.length) return notify('Add a cited reading before exporting references.');
  const type = format === 'ris' ? 'application/x-research-info-systems' : 'application/x-bibtex';
  const url = URL.createObjectURL(new Blob([referenceExport(references, format)], { type }));
  download(url, (scope === 'outline' ? 'margin-outline-citations' : 'margin-citation') + '.' + format);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const worksheetButton = () => button('Download Word worksheet', 'download', 'export-worksheet', 'primary');

function showOutlineExports() {
  if (!state.outline) return;
  if (!state.loaded) return notify('Wait for the readings to finish opening before exporting.');
  showModal('Export outline', 'ESSAY WORKSPACE', `<div class="dialog-form export-formats">
    <p class="form-hint">Each outline format includes your current thesis-builder notes.</p>
    <div class="export-option"><div><strong>Fill-in-the-blank worksheet</strong><p>An editable Word file with your notes, prompts, and space to write.</p></div>${worksheetButton()}</div>
    <div class="export-option"><div><strong>Illustrated outline</strong><p>Highlighted passages, citations, and a print-ready layout.</p></div>${button('Prepare illustrated report', 'image', 'prepare-report')}</div>
    <div class="export-option"><div><strong>Plain-text outline</strong><p>A Markdown file with your plan and citations.</p></div>${button('Download Markdown', 'file-text', 'export-markdown')}</div>
    ${progressMarkup('worksheet')}
    ${progressMarkup('markdown')}
    ${referenceButtons('outline')}
  </div>`);
}

async function exportWorksheet() {
  if (!state.outline) return;
  const outline = outlineForExport(state.outline, state.followUp);
  setProgress('worksheet', 'Preparing your Word worksheet…');
  try {
    const { createWorksheet } = await import('./worksheet.js');
    const blob = await createWorksheet(outline, state.readings);
    const url = URL.createObjectURL(blob);
    download(url, 'ARCH-602-outline-worksheet.docx');
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  } catch {
    notify('Could not prepare the Word worksheet. Try downloading it again.');
  } finally {
    setProgress('worksheet');
  }
}

function exportMarkdown() {
  if (!state.outline) return;
  const outline = outlineForExport(state.outline, state.followUp);
  setProgress('markdown', 'Preparing the Markdown outline…');
  try {
    const lines = ['# ARCH 602 Design Theory Essay Outline', '', 'Research prompt: ' + outline.query, ''];
    if (outline.thesisDraft) lines.push('## Your thesis', '', outline.thesisDraft, '');
    lines.push('## Thesis builder', '');
    for (const { label, text } of outline.thesisParts) lines.push('### ' + label, '', text || '_To develop_', '');
    if (outline.sourceNotes) lines.push('## Your reading notes and citations', '', outline.sourceNotes, '');
    const bibliography = new Map();
    for (const [index, section] of outline.sections.entries()) {
      lines.push('## ' + (index + 1) + '. ' + section.title + ' (' + section.range + ')', '');
      lines.push(section.answer ? '**' + section.answer.label + '**\n\n' + section.answer.text : section.prompt, '');
      if (section.task) lines.push(section.task, '');
      for (const item of section.evidence) {
        const reading = getReading(item.readingId);
        const page = reading?.pages.find(page => page.number === item.page);
        if (!page) continue;
        const locator = evidenceLocator(reading, page, passageBounds(page, item.start, item.end), item);
        const formats = citationFormats(reading.meta, locator);
        const workKey = reading.meta.courseReadingKey || reading.id;
        if (!bibliography.has(workKey)) bibliography.set(workKey, citationText(formats[2]));
        const use = citationUse(item);
        if (use) lines.push(use, '');
        lines.push('> ' + item.text, '', 'Note: ' + citationText(formats[0]), 'Source: ' + reading.fileName + ', PDF page ' + item.page + ' (' + locator.basis + ').', '');
      }
    }
    if (bibliography.size) lines.push('## Chicago bibliography', '', ...[...bibliography.values()].sort(), '');
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/markdown' }));
    download(url, 'ARCH-602-essay-outline.md');
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  } catch {
    notify('Could not prepare the Markdown outline.');
  } finally {
    setProgress('markdown');
  }
}

async function exportOutline() {
  if (!state.outline) return;
  if (!state.loaded) return notify('Wait for the readings to finish opening before exporting.');
  const outline = outlineForExport(state.outline, state.followUp);
  exportController?.abort();
  if (reportURL) URL.revokeObjectURL(reportURL);
  reportURL = undefined;
  const controller = new AbortController();
  exportController = controller;
  const { signal } = controller;
  const markdownButton = button('Download Markdown', 'file-text', 'export-markdown');
  setProgress('report', 'Preparing the illustrated report…');
  showModal('Export outline', 'ESSAY WORKSPACE', `
    <div class="dialog-form">
      ${progressMarkup('report')}
      ${progressMarkup('markdown')}
      ${progressMarkup('worksheet')}
      <div class="dialog-actions export-actions">${worksheetButton()}${markdownButton}</div>
      ${referenceButtons('outline')}
    </div>`);
  const statusNode = dialog.querySelector('[data-operation="report"]');
  try {
    const { prepareOutlineReport } = await import('./report.js');
    const { html, screenshots, total } = await prepareOutlineReport(outline, [...state.readings], (completed, total, title) => {
      if (signal.aborted) return;
      if (completed === total) setProgress('report', 'Assembling the report…');
      else setProgress('report', 'Processing source screenshots…', title, { completed, total, unit: 'sources' });
    }, signal);
    if (signal.aborted || !dialog.open || !statusNode.isConnected) return;
    reportURL = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const summary = screenshots < total ? screenshots + ' of ' + total + ' screenshots included. The report contains transcripts and citations for every source.'
      : total ? 'The report includes ' + total + ' highlighted source ' + (total === 1 ? 'screenshot.' : 'screenshots.') : 'Your outline report is ready.';
    showModal('Export outline', 'ESSAY WORKSPACE', `
      <div class="dialog-form">
        <p role="status">${summary}</p>
        <p class="form-hint export-hint">Open the report and choose Print / Save PDF, or download the standalone HTML file.</p>
        ${progressMarkup('markdown')}
        ${progressMarkup('worksheet')}
        <div class="dialog-actions export-actions">
          ${worksheetButton()}
          ${markdownButton}
          <a class="button secondary" href="${escape(reportURL)}" download="ARCH-602-essay-outline.html">${svg('download')}<span>Download HTML</span></a>
          <a class="button primary" href="${escape(reportURL)}" target="_blank" rel="noopener noreferrer">Open report</a>
        </div>
        ${referenceButtons('outline')}
      </div>`);
  } catch {
    if (!signal.aborted && statusNode.isConnected) {
      const message = document.createElement('p');
      message.setAttribute('role', 'status');
      message.textContent = 'Could not finish the illustrated report. You can still download the Markdown outline.';
      statusNode.replaceWith(message);
    }
  } finally {
    if (exportController === controller) {
      setProgress('report');
      exportController = undefined;
    }
  }
}

app.addEventListener('input', event => {
  if (event.target.id === 'passage-query') state.searchInput = event.target.value;
  if (event.target.id === 'research-prompt') {
    state.prompt = event.target.value;
    saveDraft({ ...loadDraft(), prompt: state.prompt });
  }
  if (event.target.form?.id === 'follow-up-form') {
    const { query } = state.outline;
    if (state.followUp?.query !== query) state.followUp = { query, answers: {} };
    state.followUp.answers[event.target.name] = event.target.value;
    saveDraft({ ...loadDraft(), followUp: state.followUp });
    const parts = state.outline.questions.filter(question => question.thesisPart);
    document.getElementById('question-count').textContent = thesisPartCount(parts, state.followUp.answers);
    document.querySelector('[data-question-check="' + event.target.name + '"]').hidden = !event.target.value.trim();
    updateThesisFeedback(event.target.name, state.followUp.answers);
  }
});

app.addEventListener('keydown', event => {
  if (!event.target.matches('.question-tab')) return;
  const tabs = [...event.target.closest('[role="tablist"]').querySelectorAll('[role="tab"]')];
  const current = tabs.indexOf(event.target);
  const moves = { ArrowRight: current + 1, ArrowDown: current + 1, ArrowLeft: current - 1, ArrowUp: current - 1, Home: 0, End: tabs.length - 1 };
  if (!(event.key in moves)) return;
  event.preventDefault();
  selectQuestion(tabs[(moves[event.key] + tabs.length) % tabs.length], true);
});

app.addEventListener('change', async event => {
  if (['pdf-input', 'folder-input'].includes(event.target.id)) upload(event.target.files);
  if (event.target.id === 'drive-input' && event.target.files[0]) {
    try {
      setProgress('library', 'Reading the Drive list…', event.target.files[0].name);
      await upload(await readDriveList(event.target.files[0]), true);
    } catch (error) {
      notify(error.message || 'Could not read the Drive list.');
    } finally {
      if (!state.uploading) setProgress('library');
    }
  }
});

app.addEventListener('submit', async event => {
  event.preventDefault();
  if (event.target.id === 'research-form' && !state.working) outlineJob = buildOutline();
  if (event.target.id === 'follow-up-form') {
    if (state.outline.query !== cleanQuery(state.prompt)) {
      return notify('Your research prompt has changed. Generate an outline for the new prompt first.');
    }
    if (state.working) {
      outlineController?.abort();
      await outlineJob;
    }
    if (!state.working) outlineJob = buildOutline(true);
  }
  if (event.target.id === 'search-form') {
    runPassageSearch(event.target.querySelector('input').value.trim());
  }
});

app.addEventListener('dragover', event => {
  if (event.target.closest('#dropzone')) {
    event.preventDefault();
    event.target.closest('#dropzone').classList.add('dragging');
  }
});
app.addEventListener('dragleave', event => {
  if (!event.target.closest('#dropzone')?.contains(event.relatedTarget)) event.target.closest('#dropzone')?.classList.remove('dragging');
});
app.addEventListener('drop', event => {
  if (event.target.closest('#dropzone')) {
    event.preventDefault();
    upload(event.dataTransfer.files);
  }
});

dialog.addEventListener('close', () => {
  if (captureURL) URL.revokeObjectURL(captureURL);
  captureURL = undefined;
  modalState = undefined;
  exportController?.abort();
  setProgress('evidence');
  setProgress('report');
  if (reportURL) {
    const url = reportURL;
    reportURL = undefined;
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
});

app.addEventListener('change', event => {
  const { name, value, checked, form } = event.target;
  if (form?.id !== 'research-form') return;
  if (name === 'matching') state.language = value === 'basic' ? 'keywords' : 'prepared';
  else if (name === 'matching-full') state.language = checked ? 'semantic' : 'prepared';
  else if (name === 'matching-notes') state.language = checked ? 'synthesis' : 'semantic';
  else return;
  persist();
  render();
});

dialog.addEventListener('submit', async event => {
  event.preventDefault();
  const data = new FormData(event.target);
  if (event.target.id === 'metadata-form') {
    const reading = getReading(event.target.dataset.id);
    if (!reading) return;
    if (Boolean(data.get('firstPdfPage')) !== Boolean(data.get('firstPrintPage'))) {
      notify('Enter both page numbers, or leave both fields empty.');
      return;
    }
    const meta = { ...reading.meta, ...Object.fromEntries([...data].map(([key, value]) => [key, value.trim()])) };
    meta.assigned = data.has('assigned');
    meta.confirmed = data.has('confirmed');
    const updated = { ...reading, meta };
    const submitButton = event.target.querySelector('[type="submit"]');
    submitButton.disabled = true;
    setProgress('save-reading', 'Saving citation details…');
    try {
      if (reading.course) saveCourseMetadata(updated);
      else await saveReading(updated);
      state.readings = state.readings.map(item => item.id === updated.id ? updated : item);
      render();
      if (event.target.isConnected && dialog.open) {
        if (event.target.dataset.back === 'true' && modalState) showEvidence(modalState.item, modalState);
        else dialog.close();
      }
      notify('Citation details saved.');
    } catch (error) {
      notify('Could not save citation details.');
    } finally {
      submitButton.disabled = false;
      setProgress('save-reading');
    }
  }
});

document.addEventListener('click', async event => {
  const nav = event.target.closest('[data-nav]');
  if (nav) {
    event.preventDefault();
    route(nav.dataset.nav);
    return;
  }
  const trigger = event.target.closest('[data-action]');
  if (!trigger) return;
  const { action, id, key, collection, style, format } = trigger.dataset;
  switch (action) {
    case 'menu': state.menu = !state.menu; render(); break;
    case 'brief': showBrief(); break;
    case 'example':
      state.prompt = example;
      persist();
      render();
      document.querySelector('#research-prompt')?.focus();
      break;
    case 'question': selectQuestion(trigger); break;
    case 'thesis-guide':
    case 'outline-reading-notes': {
      if (id === 'prompt') {
        document.getElementById('research-prompt').focus();
        break;
      }
      const guide = document.getElementById('outline-questions');
      if (!guide) break;
      guide.open = true;
      if (action === 'outline-reading-notes') {
        const field = id || 'sources';
        selectQuestion(document.getElementById('question-tab-' + field));
        document.getElementById('outline-answer-' + field).focus({ preventScroll: true });
        document.getElementById('question-panel-' + field).scrollIntoView({ block: 'start' });
      } else {
        const current = guide.querySelector('[aria-selected="true"]');
        const question = state.outline.questions.find(item => item.id === current.dataset.id);
        selectQuestion(question.thesisPart || question.id === 'draft' ? current : guide.querySelector('#question-tab-position'), true);
        guide.scrollIntoView({ block: 'start' });
      }
      break;
    }
    case 'outline-jump': {
      const section = document.getElementById('outline-section-' + id);
      section?.focus({ preventScroll: true });
      section?.scrollIntoView({ block: 'start' });
      break;
    }
    case 'thesis-next':
    case 'thesis-previous': {
      const tabs = [...trigger.closest('form').querySelectorAll('[role="tab"]')];
      const current = tabs.findIndex(tab => tab.getAttribute('aria-selected') === 'true');
      const target = tabs[current + (action === 'thesis-next' ? 1 : -1)];
      if (target) {
        selectQuestion(target, true);
        document.getElementById(target.getAttribute('aria-controls')).scrollIntoView({ block: 'nearest' });
      }
      break;
    }
    case 'thesis-edit': {
      const tab = document.getElementById('question-tab-' + id);
      if (tab) {
        selectQuestion(tab);
        document.getElementById('outline-answer-' + id).focus();
      }
      break;
    }
    case 'stop': outlineController?.abort(); break;
    case 'library-view': route('library'); break;
    case 'upload-library': route('library'); document.querySelector('#pdf-input')?.click(); break;
    case 'upload': document.querySelector('#pdf-input')?.click(); break;
    case 'folder': document.querySelector('#folder-input')?.click(); break;
    case 'drive-import': document.querySelector('#drive-input')?.click(); break;
    case 'metadata': showMetadata(getReading(id)); break;
    case 'edit-evidence': showMetadata(getReading(id), true); break;
    case 'ocr': if (getReading(id)) runOcr([getReading(id)]); break;
    case 'ocr-all': runOcr(state.readings.filter(reading => !reading.course && reading.pages.some(needsOcr))); break;
    case 'search-view': route('search'); break;
    case 'close': dialog.close(); break;
    case 'evidence': {
      const item = (collection === 'search' ? state.results : validEvidence()).find(item => candidateKey(item) === key);
      if (item) showEvidence(item, collection === 'search' ? { query: state.search } : { note: citationUse(item) });
      break;
    }
    case 'toggle-capture':
      if (modalState) showEvidence(modalState.item, { ...modalState, full: !modalState.full });
      break;
    case 'toggle-highlight':
      if (modalState) showEvidence(modalState.item, { ...modalState, highlighted: !modalState.highlighted });
      break;
    case 'style':
      state.citationStyle = style;
      dialog.querySelectorAll('[data-style]').forEach(button => {
        const active = style === button.dataset.style;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', active);
      });
      dialog.querySelector('#citation-formats').innerHTML = citationMarkup();
      iconize(dialog);
      persist();
      break;
    case 'copy': {
      const selected = modalFormats.find(item => item.label === format);
      setProgress('clipboard', 'Copying citation…');
      try {
        if (window.ClipboardItem && navigator.clipboard.write) {
          const item = new ClipboardItem({
            'text/plain': new Blob([citationText(selected)], { type: 'text/plain' }),
            'text/html': new Blob([citationHtml(selected)], { type: 'text/html' }),
          });
          await navigator.clipboard.write([item]);
        } else {
          await navigator.clipboard.writeText(citationText(selected));
        }
        notify('Citation copied.');
      } catch (error) {
        notify('Clipboard access is unavailable. You can select and copy the citation text.');
      } finally {
        setProgress('clipboard');
      }
      break;
    }
    case 'save-image':
      if (captureURL) download(captureURL, 'margin-pdf-page-' + modalState.item.page + '.png');
      break;
    case 'open-pdf': {
      if (!modalState) break;
      const reading = getReading(modalState.item.readingId);
      if (reading.driveId && !reading.blob) {
        window.open('https://drive.google.com/file/d/' + encodeURIComponent(reading.driveId) + '/view', '_blank', 'noopener');
        break;
      }
      const url = URL.createObjectURL(reading.blob);
      window.open(url + '#page=' + modalState.item.page, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 120000);
      break;
    }
    case 'remove': {
      const reading = getReading(id);
      if (!reading || reading.course) break;
      showModal('Remove this reading?', 'READING LIBRARY', `<div class="dialog-form"><p>${escape(readingTitle(reading))} will be removed from this browser’s library and from its outline citations.</p>
        ${progressMarkup('remove-reading')}
        <div class="dialog-actions">${button('Cancel', null, 'metadata', 'secondary', 'data-id="' + escape(id) + '"')}
        ${button('Remove reading', 'trash-2', 'confirm-remove', 'danger', 'data-id="' + escape(id) + '"')}</div></div>`);
      break;
    }
    case 'confirm-remove':
      trigger.disabled = true;
      setProgress('remove-reading', 'Removing the reading…');
      try {
        await removeReading(id);
        state.readings = state.readings.filter(item => item.id !== id);
        state.results = state.results.filter(item => item.readingId !== id);
        if (trigger.isConnected && dialog.open) dialog.close();
        render();
        notify('Reading removed.');
      } catch (error) {
        notify('Could not remove the reading.');
      } finally {
        trigger.disabled = false;
        setProgress('remove-reading');
      }
      break;
    case 'export': showOutlineExports(); break;
    case 'prepare-report': exportOutline(); break;
    case 'export-worksheet': await exportWorksheet(); break;
    case 'export-markdown': exportMarkdown(); break;
    case 'export-reference': downloadReferences(format, trigger.dataset.scope); break;
  }
});

window.addEventListener('popstate', () => {
  const target = location.hash.slice(1);
  state.view = views.some(([id]) => id === target) ? target : 'workspace';
  render();
});

setProgress('startup', 'Opening the reading library…', 'Loading course readings and saved uploads.');
render();
Promise.allSettled([loadCourseReadings(), allReadings()]).then(([course, local]) => {
  const builtIn = course.status === 'fulfilled' ? course.value : [];
  const uploads = local.status === 'fulfilled' ? local.value.sort((a, b) => a.created - b.created).map(reading => {
    const edition = reading.meta.confirmed ? undefined : identifyEdition(reading.fileName, reading.pages);
    return edition ? { ...reading, meta: { ...reading.meta, ...Object.fromEntries(Object.entries(edition).filter(([field]) =>
      !reading.meta[field] || (field === 'title' && /^10\.4159/.test(reading.meta.title)) ||
      (field === 'kind' && /^10\.4159/.test(reading.meta.title)))) } } : reading;
  }) : [];
  if (course.status === 'rejected') {
    state.courseError = course.reason.message || 'Could not open the course library.';
    notify(state.courseError);
  }
  if (local.status === 'rejected') notify('Browser storage is unavailable. Local uploads could not be loaded.');
  const byId = new Map(uploads.map(item => [item.id, item]));
  const builtInIds = new Set(builtIn.map(item => item.id));
  state.readings = [...builtIn.map(reading => {
    const saved = byId.get(reading.id);
    if (!saved) return reading;
    const meta = saved.meta.confirmed && !reading.hasOverride ? {
      ...reading.meta, ...saved.meta,
      assigned: reading.meta.assigned, session: courseSessionLabel(reading.meta.session), courseReadingKey: reading.meta.courseReadingKey,
    } : reading.meta;
    return { ...reading, blob: saved.blob, meta };
  }), ...uploads.filter(reading => !builtInIds.has(reading.id))];
  state.loaded = true;
  setProgress('startup');
  render();
});
