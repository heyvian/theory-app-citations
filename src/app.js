import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import '@fontsource-variable/dm-sans';
import './style.css';
import {
  createIcons, LayoutPanelTop, LibraryBig, Quote, Search, FileText,
  CircleHelp, Plus, Sparkles, Check, BookOpen, Upload, Settings2, X, Image, Copy,
  Download, CalendarDays, LockKeyhole, Layers3, Pencil, ScanText, CheckCircle2, PanelTop,
  ChevronDown, ChevronRight, TriangleAlert, Menu, Trash2, FolderOpen,
} from 'lucide';
import { allReadings, saveReading, removeReading, loadDraft, saveDraft } from './store.js';
import { citationFormats, citationHtml, citationText, missingFields } from './citations.js';
import { escapeHtml as escape } from './html.js';
import { readDriveList, downloadDrivePdf } from './drive.js';
import { courseCatalogURL, loadCourseReadings, saveCourseMetadata } from './course.js';
import { cleanQuery, candidateKey, outlineCoverage, searchHighlights } from './outline.js';
import { rankByMeaning, addSynthesis, isMobileBrowser } from './language.js';
import { requestWorker, withTimeout } from './workers.js';
import { identifyEdition } from './source-editions.js';
import { progressMarkup, setProgress } from './progress.js';
import { sourceNotesQuestion, thesisDraftQuestion } from './argument.js';
import { courseSessionLabel, courseSessions } from './sessions.js';
import { needsOcr } from './reading-pages.js';
import { referenceExport } from './reference-export.js';

const icons = { LayoutPanelTop, LibraryBig, Quote, Search, FileText,
  CircleHelp, Plus, Sparkles, Check, BookOpen, Upload, Settings2, X, Image, Copy,
  Download, CalendarDays, LockKeyhole, Layers3, Pencil, ScanText, CheckCircle2, PanelTop,
  ChevronDown, ChevronRight, TriangleAlert, Menu, Trash2, FolderOpen };
const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const notices = document.querySelector('#notices');
const initial = loadDraft();
const savedQuestions = initial.outline?.questions;
if (savedQuestions?.length) {
  if (!savedQuestions.some(({ id }) => id === sourceNotesQuestion.id)) savedQuestions.splice(1, 0, sourceNotesQuestion);
  if (!savedQuestions.some(({ id }) => id === thesisDraftQuestion.id)) savedQuestions.push(thesisDraftQuestion);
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
  followUp: initial.followUp || null, answerPanelOpen: true, activeQuestion: '',
  language: initial.language === 'semantic' || (initial.language === 'synthesis' && initial.connectionModelOptIn)
    ? initial.language : 'keywords',
  citationStyle: initial.citationStyle || 'Chicago 17',
  loaded: false, courseError: '', menu: false, search: '', searchInput: '', results: [], searching: false,
  working: false, refining: false, updatingAnswers: false, uploading: false,
};
const example = 'How should architects balance the reuse of existing buildings with the need for new public access? I want to test whether keeping a building’s existing structure can guide the design of a civic library.';
const thesisSteps = {
  position: {
    title: 'Make a claim',
    guidance: 'State a judgment a reasonable reader could disagree with. Make clear what you think should change or what should guide the design.',
    checks: ['Circle the verb that makes your claim. If it only names a topic, write the decision or judgment you would defend.'],
  },
  sources: {
    title: 'Bring in your sources',
    guidance: 'Record the author, title, and page or section for readings you want to use. For each source, name the idea you took from it and whether it supports, complicates, or challenges your position.',
    checks: ['Check that you can find each passage again. Add PDFs for outside readings to the Reading library to let Margin match their passages.'],
  },
  criteria: {
    title: 'Give a reason',
    guidance: 'Explain why the claim matters and what evidence would support it. Identify a reading, observation, or comparison that helps you make that case.',
    checks: ['Underline your reason. Name a reading or observation that could support it, then explain the connection in your own words.'],
  },
  application: {
    title: 'Set the scope',
    guidance: 'Name the project, conditions, or people your claim applies to. One specific design decision gives the reader a way to see what follows from your argument.',
    checks: ['Check where and for whom your claim holds. Narrow it to the project or conditions your evidence can address.'],
  },
  reflection: {
    title: 'Test and qualify the claim',
    guidance: 'Name an observation or counterexample that could change your mind. Use it to decide whether to narrow the claim, change your reason, or reconsider the design decision.',
    checks: ['Describe what you would observe and why it matters to your claim. A specific result gives you something to test and revise.'],
  },
  draft: {
    title: 'Write and revise your thesis',
    guidance: 'Put your claim and reason in one or two sentences. Name the conditions where the claim holds. Then read your draft aloud and check that every phrase helps the reader understand the argument.',
    checks: [
      'Point to the words that state a position someone could dispute.',
      'Find the reason you give and identify the evidence you can bring to it.',
      'Check that the scope fits the essay and your chosen design decision.',
      'Use your revision test to decide whether the wording needs a qualification.',
    ],
  },
};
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
    connectionModelOptIn: state.language === 'synthesis', citationStyle: state.citationStyle });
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
        <header class="panel-header"><div class="section-icon olive">${svg('pencil')}</div><div><h2>Shape your argument</h2><p>Start with a question or working idea. The thesis guide helps you develop it in your own words.</p></div></header>
        <form id="research-form">
          <div class="label-row"><label for="research-prompt">Your research prompt</label><button type="button" class="text-button" data-action="example">Use an example</button></div>
          <textarea id="research-prompt" rows="5" maxlength="5000" placeholder="What are you trying to argue, and what design decision might it change?">${escape(state.prompt)}</textarea>
          <div class="compose-controls">
            <button type="button" class="language-button" data-action="language" title="Language settings">${svg('settings-2')} <span>${state.language === 'keywords' ? 'Basic' : 'Advanced'} matching</span></button>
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
  return `
    <div class="outline-focus panel">
      <div class="section-icon olive">${svg('sparkles')}</div>
      <div class="outline-focus-text"><h3>${thesis ? 'Your thesis' : 'Research focus'}</h3><p>${escape(thesis || outline.query)}</p></div>
      ${outline.questions?.length ? button('Thesis guide', 'book-open', 'thesis-guide', 'light', 'aria-controls="outline-questions"') : ''}
    </div>
    ${changed ? '<p class="callout">' + svg('triangle-alert') + ' Your library has changed. Generate the outline again to include new or removed readings.</p>' : ''}
    ${state.loaded && (coverage.assigned < 8 || coverage.sessions.length !== 3) ? `<div class="callout coverage-help">${svg('triangle-alert')}
      <div><p>The assignment asks for at least eight assigned readings from three course sessions. This outline cites ${coverage.assigned} assigned ${coverage.assigned === 1 ? 'reading' : 'readings'} from ${coverage.sessions.length} tagged ${coverage.sessions.length === 1 ? 'session' : 'sessions'}.</p>
      ${coverage.untagged ? '<p>To count the remaining untagged readings, choose their course sessions under Edit details in the Reading library.</p>' : ''}
      </div>${coverage.untagged ? button('Review reading tags', 'book-open', 'library-view') : ''}</div>` : ''}
    ${outline.questions?.length ? followUpMarkup(outline) : ''}
    ${outline.sourceNotes ? '<details class="panel outline-source-notes"><summary>Your reading notes and citations</summary><p>' + escape(outline.sourceNotes) + '</p></details>' : ''}
    ${outline.sections.map((section, index) => {
      const evidence = section.evidence.filter(item => getReading(item.readingId));
      return `<article class="panel outline-section">
        <header><span class="outline-index">${formatNumber(index + 1)}</span><div><h3>${section.title}</h3><p>${section.range}</p></div></header>
        ${section.answer ? '<div class="outline-answer"><strong>' + escape(section.answer.label) + '</strong><p>' + escape(section.answer.text) + '</p></div>'
          : '<p>' + escape(section.prompt) + '</p>'}
        ${section.task ? '<p class="writing-move">' + escape(section.task) + '</p>' : ''}
        ${evidence.length ? '<div class="section-evidence">' + evidence.map(item => evidenceCard(item, 'outline', 'S' + (index + 1) + 'P' + (section.evidence.indexOf(item) + 1))).join('') + '</div>' :
          index > 0 && index < 4 ? '<p class="no-evidence">Look for a passage that supports this move before drafting this section.</p>' : ''}
      </article>`;
    }).join('')}`;
}

function followUpMarkup(outline) {
  const answers = state.followUp?.query === outline.query ? state.followUp.answers : {};
  const active = outline.questions.find(question => question.id === state.activeQuestion)?.id || outline.questions[0].id;
  const count = outline.questions.filter(({ id }) => answers[id]?.trim()).length;
  return `<details class="panel follow-up" id="outline-questions" ${state.answerPanelOpen ? 'open' : ''}>
    <summary class="follow-up-heading">
      <span class="follow-up-icon">${svg('pencil')}</span>
      <span class="follow-up-title">Develop your outline</span>
      <span class="follow-up-meta"><span id="question-count">${count} of ${outline.questions.length} answered</span>${svg('chevron-down')}</span>
    </summary>
    <form id="follow-up-form">
      <div class="follow-up-tabs" role="tablist" aria-label="Outline questions">
        ${outline.questions.map(({ id, label }) => `
          <button type="button" id="question-tab-${id}" class="question-tab" role="tab" aria-selected="${id === active}"
            aria-controls="question-panel-${id}" tabindex="${id === active ? 0 : -1}" data-action="question" data-id="${id}">
            <span>${escape(label)}</span><span class="question-check" data-question-check="${id}" ${answers[id]?.trim() ? '' : 'hidden'}>${svg('check')}</span>
          </button>`).join('')}
      </div>
      <div class="follow-up-editor">
        ${outline.questions.map(({ id, question }, index) => {
          const step = thesisSteps[id];
          return `<section id="question-panel-${id}" role="tabpanel" aria-labelledby="question-tab-${id}" ${id === active ? '' : 'hidden'}>
            ${step ? `<header class="thesis-step">
              <p class="thesis-step-number">Step ${index + 1} of ${outline.questions.length}</p>
              <h3>${escape(step.title)}</h3>
              <p id="thesis-guidance-${id}">${escape(step.guidance)}</p>
            </header>` : ''}
            <label for="outline-answer-${id}">${escape(question)}</label>
            <textarea id="outline-answer-${id}" name="${id}" rows="4" maxlength="1800" placeholder="Write your answer…"
              ${step ? 'aria-describedby="thesis-guidance-' + id + '"' : ''}>${escape(answers[id] || '')}</textarea>
            ${step ? `<details class="thesis-check"><summary>${id === 'draft' ? 'Revision checklist' : 'Check this step'}</summary>
              <ul>${step.checks.map(check => '<li>' + escape(check) + '</li>').join('')}</ul>
            </details>` : ''}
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
        <p>Updating uses your answers, sources, and thesis draft to match the readings.</p>
        <div class="thesis-controls">
          ${button('Next step', null, 'thesis-next', 'secondary', active === outline.questions.at(-1).id ? 'hidden' : '')}
          ${state.updatingAnswers && !state.refining ? button('Stop', 'x', 'stop') :
            '<button class="button primary" type="submit">' + svg('sparkles') + '<span>Update outline</span></button>'}
        </div>
        ${state.updatingAnswers && !state.refining ? progressMarkup('outline') : ''}
      </div>
    </form>
  </details>`;
}

function selectQuestion(tab, focus = false) {
  const tabs = tab.closest('[role="tablist"]').querySelectorAll('[role="tab"]');
  state.activeQuestion = tab.dataset.id;
  for (const option of tabs) {
    option.setAttribute('aria-selected', option === tab);
    option.tabIndex = option === tab ? 0 : -1;
    document.getElementById(option.getAttribute('aria-controls')).hidden = option !== tab;
  }
  tab.closest('form').querySelector('[data-action="thesis-next"]').hidden = tab === tabs[tabs.length - 1];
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
  return `<button type="button" class="evidence-card${collection === 'search' ? ' search-result' : ''}" data-action="evidence" data-collection="${collection}" data-key="${escape(candidateKey(item))}">
    <span class="evidence-heading">
      <span class="evidence-icon">${svg('file-text')}</span>
      <span class="evidence-source"><strong>${label ? '<small>' + label + '</small> ' : ''}${escape(readingTitle(reading))}</strong>
        ${sourceDetails ? '<span class="evidence-location">' + escape(sourceDetails) + '</span>' : ''}
      </span>${svg('chevron-right')}
    </span>
    <span class="evidence-passage">
      <span class="evidence-label">${svg('quote')} Quoted passage <span class="evidence-location">PDF page ${item.page}</span></span>
      <span class="excerpt">${markedText(item.text, collection === 'search' ? state.search : '')}</span>
    </span>
    ${use ? '<span class="evidence-guidance"><span class="evidence-label">' + svg('pencil') + ' Margin’s reading prompt</span><span class="evidence-use">' + escape(use) + '</span></span>' : ''}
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

function showLanguage() {
  const advanced = state.language !== 'keywords';
  const connectionDownload = !isMobileBrowser() && Boolean(navigator.gpu);
  showModal('Reading matching', 'LANGUAGE SETTINGS', `
    <form id="language-form" class="dialog-form">
      <p class="form-hint">Both modes include the thesis guide, course readings, passage search, and citation exports. You write the thesis and essay.</p>
      <label class="radio-option matching-option"><input type="radio" name="matching" value="basic" ${advanced ? '' : 'checked'}><span>
        <strong>Basic <span class="download-size">No model download</span></strong>
        <small>Matches keywords, architecture concepts, and sources you name. A good fit when you know the vocabulary or readings you want to find.</small>
      </span></label>
      <label class="radio-option matching-option"><input type="radio" name="matching" value="advanced" ${advanced ? 'checked' : ''}><span>
        <strong>Advanced <span class="download-size">About 40–60 MB</span></strong>
        <small>Matches ideas by meaning, including passages that use different words. The first download takes about 15–20 seconds at 25 Mbps, plus time to load the model.</small>
      </span></label>
      ${connectionDownload || globalThis.LanguageModel ? `<section class="connection-option" id="connection-option" ${advanced ? '' : 'hidden'}>
        <label class="checkbox"><input type="checkbox" name="connection-notes" ${state.language === 'synthesis' ? 'checked' : ''}> Add model-assisted notes on how readings connect to my ideas</label>
        <p class="form-hint">${connectionDownload
          ? 'Margin uses a ready browser model when available. Otherwise the desktop model downloads about 1.75 GB, which takes about 10 minutes at 25 Mbps.'
          : 'This option uses a browser model that is already available on this device.'} The notes help you interpret sources and consider what to cite.</p>
      </section>` : ''}
      <p class="form-hint">The first download starts when you build an outline. Models run on your device, and the browser can reuse them on later visits.</p>
      <div class="dialog-actions"><button class="button primary" type="submit">Save settings</button></div>
    </form>`);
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
  const { pageLocator, passageBounds, renderEvidence } = tools;
  const passageLines = page.lines.slice(item.start, item.end + 1);
  const region = passageBounds(page, item.start, item.end);
  const locator = pageLocator(reading, page, region);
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
      ${note ? '<section class="proof-note"><h3>How you could use this citation</h3><p>' + escape(note) + '</p></section>' : ''}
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
    worker = new Worker(new URL('./outline-worker.js', import.meta.url), { type: 'module' });
    const library = readings.map(({ id, meta, pages, course }) => ({ id, meta, pages, course }));
    let outline = await withTimeout(signal, 45000, 'Building the outline timed out.', taskSignal =>
      requestWorker(worker, { query, readings: library, answers }, taskSignal));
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
        const semantic = await rankByMeaning(query, readings, progress, signal, answers);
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
        messages.push('The outline uses keyword and concept matching. Semantic matching was unavailable.');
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

function exportMarkdown() {
  const outline = state.outline;
  if (!outline) return;
  setProgress('markdown', 'Preparing the Markdown outline…');
  getPdf().then(({ pageLocator, passageBounds }) => {
    const lines = ['# ARCH 602 Design Theory Essay Outline', '', 'Research prompt: ' + outline.query, ''];
    if (outline.thesisDraft) lines.push('## Your thesis', '', outline.thesisDraft, '');
    if (outline.sourceNotes) lines.push('## Your reading notes and citations', '', outline.sourceNotes, '');
    const bibliography = new Map();
    for (const [index, section] of outline.sections.entries()) {
      lines.push('## ' + (index + 1) + '. ' + section.title + ' (' + section.range + ')', '');
      lines.push(section.answer ? '**' + section.answer.label + '**\n\n' + section.answer.text : section.prompt, '');
      if (section.task) lines.push(section.task, '');
      for (const item of section.evidence) {
        const reading = getReading(item.readingId);
        if (!reading) continue;
        const page = reading.pages.find(page => page.number === item.page);
        const locator = pageLocator(reading, page, passageBounds(page, item.start, item.end));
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
  }).catch(() => notify('Could not prepare the Markdown outline.')).finally(() => setProgress('markdown'));
}

async function exportOutline() {
  const outline = state.outline;
  if (!outline) return;
  if (!state.loaded) return notify('Wait for the readings to finish opening before exporting.');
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
      <div class="dialog-actions">${markdownButton}</div>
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
        <div class="dialog-actions export-actions">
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
    const questions = state.outline.questions;
    const count = questions.filter(({ id }) => state.followUp.answers[id]?.trim()).length;
    document.getElementById('question-count').textContent = count + ' of ' + questions.length + ' answered';
    document.querySelector('[data-question-check="' + event.target.name + '"]').hidden = !event.target.value.trim();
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

dialog.addEventListener('change', event => {
  if (event.target.name !== 'matching') return;
  const option = dialog.querySelector('#connection-option');
  if (option) option.hidden = event.target.value !== 'advanced';
});

dialog.addEventListener('submit', async event => {
  event.preventDefault();
  const data = new FormData(event.target);
  if (event.target.id === 'language-form') {
    state.language = data.get('matching') === 'advanced' ? data.has('connection-notes') ? 'synthesis' : 'semantic' : 'keywords';
    persist();
    dialog.close();
    render();
  }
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
    case 'language': showLanguage(); break;
    case 'question': selectQuestion(trigger); break;
    case 'thesis-guide': {
      const guide = document.getElementById('outline-questions');
      if (!guide) break;
      guide.open = true;
      guide.scrollIntoView({ block: 'start' });
      guide.querySelector('[aria-selected="true"]')?.focus({ preventScroll: true });
      break;
    }
    case 'thesis-next': {
      const next = trigger.closest('form').querySelector('[role="tab"][aria-selected="true"]')?.nextElementSibling;
      if (next) {
        selectQuestion(next, true);
        document.getElementById(next.getAttribute('aria-controls')).scrollIntoView({ block: 'nearest' });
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
    case 'export': exportOutline(); break;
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
