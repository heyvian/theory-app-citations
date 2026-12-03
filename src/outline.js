import { argumentGuidance, passageUse, reviewedConnection } from './argument.js';
import { matchRequestedLocator, requestedSectionRanges, sourceRequests } from './source-requests.js';
import { courseSessionLabel } from './sessions.js';
import { needsOcr } from './reading-pages.js';
import { preparedMatches } from './research-topics.js';

const stop = new Set(('about according across after again all also am among an and any another are around as ask at away be because become becomes been before being both but by can could describe did do does done down each either enough etc even ever few for from had has have he her here him his how i if in into is it its itself just less like may me might more most much must my near need neither no nor not now of off on once one only or other ought our out over own quite rather really remain same several she should since so some still such than that the their them then there these they this those through to too under until up upon us use very was we well were what whatever when where whether which while who whom whose why will with within without won would yet you your essay research question thesis argument architecture architectural design project theory framework ideas want think explore explain discuss looking different example').split(' '));
const conceptGroups = [
  ['reuse', 'retrofit', 'adaptation', 'retention', 'repair', 'existing', 'demolition', 'conservation', 'preservation'],
  ['carbon', 'climate', 'emissions', 'energy', 'ecology', 'resource', 'sustainability', 'waste', 'extraction'],
  ['material', 'assembly', 'construction', 'fabrication', 'tectonic', 'detail', 'craft', 'structure'],
  ['care', 'maintenance', 'repair', 'stewardship', 'labor', 'labour', 'custodianship', 'interdependence'],
  ['public', 'collective', 'common', 'community', 'social', 'civic', 'participation', 'access'],
  ['representation', 'drawing', 'orthographic', 'orthographics', 'mapping', 'diagram', 'image', 'notation', 'model', 'medium', 'grid'],
  ['colonial', 'colonialism', 'decolonial', 'land', 'sovereignty', 'indigenous', 'settler', 'territory', 'extraction'],
  ['memory', 'history', 'historical', 'heritage', 'patina', 'trace', 'archive', 'tradition', 'continuity'],
  ['housing', 'domestic', 'dwelling', 'inhabit', 'household', 'home', 'shelter', 'tenure'],
  ['power', 'agency', 'authority', 'political', 'governance', 'institution', 'control', 'ownership'],
  ['threshold', 'boundary', 'edge', 'entrance', 'access', 'transition', 'entrance', 'permeability'],
  ['experience', 'sensory', 'sound', 'audio', 'embodied', 'atmosphere', 'perception', 'body', 'sensation', 'occupation', 'habit'],
  ['type', 'typology', 'form', 'organization', 'morphology', 'plan', 'pattern', 'program'],
  ['machine', 'industry', 'industrial', 'production', 'manufacturing', 'mechanization', 'standardization', 'craft'],
  ['ornament', 'decoration', 'detail', 'pattern', 'surface', 'facade'],
];

function stem(word) {
  if (word.length < 5) return word;
  return word.replace(/ies$/, 'y').replace(/(?:ing|ed|s)$/, '');
}

function words(text, omitStop = true) {
  return (text.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]{2,}/gu) || [])
    .filter(word => !omitStop || !stop.has(word))
    .map(raw => ({ raw, key: stem(raw) }));
}

export function cleanQuery(text) {
  return text.trim().replace(/^(?:(?:working|my)\s+)?(?:research question|thesis|idea|topic)\s*[:–—-]\s*/i, '').trim();
}

const promptInstructions = new Set(('account apply applying argue case certain challenge compare comparison counterargument decision disagree evidence examine find interested wondering investigate objection position reason test testing useful').split(' '));

function subjectWords(text) {
  return words(text).filter(word => !promptInstructions.has(word.raw));
}

function concepts(query) {
  const terms = new Map();
  for (const word of subjectWords(query)) terms.set(word.key, word.raw);
  const related = new Set();
  for (const group of conceptGroups) {
    const normalized = group.map(stem);
    if (normalized.some(key => terms.has(key))) {
      for (const key of normalized) if (!terms.has(key)) related.add(key);
    }
  }
  return { terms, related };
}

const applicationCue = /\b(apply|applying|test|testing|case study|my (?:site|studio|project|case|field notes)|site visit|retrofit|proposal|design decision|draw|build)\b/i;
const tensionCue = /\b(but|while|whereas|however|tension|trade-off|counter\w*|compare|contrast|challenge|disagree|risks?|instead)\b/i;
const criteriaCue = /\b(criteria|criterion|evaluat\w*|assess\w*|judg\w*|method\w*|measure\w*|decision-making)\b/i;

export function interpretPrompt(query, answers = {}) {
  const focus = cleanQuery(query);
  const guidance = argumentGuidance(focus);
  const responses = guidance.questions.flatMap(({ id }) => {
    const text = answers[id]?.trim().slice(0, 1800);
    const role = { reflection: 'tension', draft: 'position', sources: 'position', reason: 'position', scope: 'application' }[id] || id;
    return text ? [{ id, text, role, answer: true }] : [];
  });
  const evidencePrompt = [focus, ...responses.map(({ text }) => text)].join('\n\n');
  const clauses = focus.split(/\s*[\n;]+\s*|(?<=[.!?])\s+|\s+(?=(?:but|whereas|however|then)\b)/i)
    .map(part => part.replace(/^[,\s]+|[,\s]+$/g, ''))
    .filter(part => subjectWords(part).length >= 2);
  const classified = [...new Set(clauses)].map(text => {
    const role = applicationCue.test(text) ? 'application' :
      tensionCue.test(text) ? 'tension' : criteriaCue.test(text) ? 'criteria' : 'position';
    return { text, role };
  });
  const facets = [...new Set([
    ...responses,
    ...['position', 'tension', 'criteria', 'application'].map(role => classified.find(facet => facet.role === role)).filter(Boolean),
    ...classified,
  ])].slice(0, 10);
  const searches = new Map([[focus.slice(0, 720), facets.find(facet => facet.text === focus)?.role]]);
  const preferred = ['draft', 'sources'];
  const orderedResponses = [
    ...responses.filter(({ id }) => preferred.includes(id)),
    ...responses.filter(({ id }) => !preferred.includes(id)),
  ];
  for (const { text, role } of orderedResponses) searches.set(text.slice(0, 720), role);
  for (const { text, role } of guidance.searches || []) searches.set(text, role);
  for (const { text, role } of facets) {
    if (role !== 'tension') continue;
    const pair = text.match(/\bcompare\s+(.+?)\s+(?:with|and|against)\s+(.+)/i);
    if (pair) {
      searches.set(pair[1], role);
      searches.set(pair[2], role);
    }
  }
  for (const { text, role } of facets) searches.set(text.slice(0, 720), role);
  const queries = [...searches].slice(0, 6);
  return { focus, evidencePrompt, facets, guidance, searches: queries.map(([text]) => text), searchRoles: queries.map(([, role]) => role) };
}

export function passageText(page, start, end) {
  return page.lines.slice(start, end + 1).map(line => line.text).join(' ').replace(/(\p{L})[-\u00AD]\s+(?=\p{Ll})/gu, '$1');
}

export function lineWindows(page) {
  if (page.frontMatter || needsOcr(page)) return [];
  const windows = [];
  const consecutive = (a, b) => b.top >= a.top - 0.002 && b.top - a.bottom < 0.038 &&
    (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.025 || Math.abs(a.left - b.left) < 0.07);
  for (let start = 0; start < page.lines.length; start++) {
    const first = page.lines[start];
    if (first.top < 0.032 || first.bottom > 0.965) continue;
    const lines = [first];
    for (let end = start + 1; end < page.lines.length && lines.length < 4; end++) {
      const next = page.lines[end];
      if (!consecutive(lines.at(-1), next) || next.bottom > 0.965) break;
      lines.push(next);
    }
    const text = passageText(page, start, start + lines.length - 1);
    if (text.length >= 65) windows.push({ start, end: start + lines.length - 1, text });
  }
  return windows;
}

const skillCue = [
  /\b(culture|cultural|history|public|politic\w*|social|discipline|econom\w*|ethic\w*|institution\w*|values)\b/gi,
  /\b(process|method\w*|draw\w*|test\w*|judg\w*|criteri\w*|evidence|practice|framework|sensibil\w*)\b/gi,
  /\b(material\w*|assembl\w*|section\w*|threshold\w*|plan\w*|structur\w*|build\w*|use\w*|site\w*|program\w*|wall\w*)\b/gi,
];

export function retrievalPool(query, readings) {
  const { terms, related } = concepts(cleanQuery(query));
  const limit = Math.max(12, Math.floor(420 / Math.max(1, readings.length)));
  return readings.flatMap(reading => {
    const windows = reading.pages.flatMap(page => lineWindows(page)
      .filter((window, index, all) => index === 0 || index === all.length - 1 || index % 4 === 0)
      .map(window => {
        const keys = new Set(words(window.text).map(word => word.key));
        const lexical = [...terms.keys()].filter(key => keys.has(key)).length * 2 + [...related].filter(key => keys.has(key)).length * 0.4;
        return { ...window, readingId: reading.id, page: page.number, lexical };
      }));
    if (windows.length <= limit) return windows;
    const priority = windows.slice().sort((a, b) => b.lexical - a.lexical);
    const selected = new Map();
    for (const window of priority.slice(0, Math.ceil(limit * 0.55))) {
      selected.set(candidateKey(window), window);
    }
    const stride = windows.length / (limit - selected.size);
    for (let index = stride / 2; index < windows.length; index += stride) {
      const window = windows[Math.floor(index)];
      selected.set(candidateKey(window), window);
    }
    return [...selected.values()];
  });
}

function chooseSessions(pool, sessionByReading, workByReading, included) {
  const scores = new Map();
  for (const candidate of pool) {
    const session = sessionByReading.get(candidate.readingId);
    if (!session) continue;
    if (!scores.has(session)) scores.set(session, new Map());
    const entries = scores.get(session);
    const work = workByReading.get(candidate.readingId);
    entries.set(work, Math.max(entries.get(work) || 0, candidate.score));
  }
  const ranked = [...scores].map(([session, candidates]) => {
    const weights = [...candidates.values()].sort((a, b) => b - a);
    return { session, score: Math.min(weights.length, 4) * 3 + weights.slice(0, 3).reduce((sum, value) => sum + value, 0) / Math.min(weights.length, 3) };
  }).sort((a, b) => b.score - a.score);
  return new Set([...included, ...ranked.filter(entry => !included.has(entry.session))
    .slice(0, Math.max(0, 3 - included.size)).map(entry => entry.session)]);
}

const normalizedProse = text => text.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function repeatsResearchPrompt(reading, prompt) {
  if (reading.course || reading.meta.assigned || reading.meta.confirmed || prompt.length < 240) return false;
  const lines = [...new Set(reading.pages.slice(0, 2).flatMap(page => page.lines)
    .map(line => normalizedProse(line.text)).filter(text => text.length >= 48))];
  const matched = lines.filter(text => prompt.includes(text));
  const sum = items => items.reduce((length, text) => length + text.length, 0);
  return matched.length >= 3 && sum(matched) > Math.min(prompt.length, sum(lines)) * 0.45;
}

export function generateOutline(query, readings, semantic = [], answers = {}, guide) {
  const intent = interpretPrompt(query, answers);
  const { focus, guidance, evidencePrompt } = intent;
  const readingIds = readings.map(reading => reading.id);
  const promptText = normalizedProse(focus);
  readings = readings.filter(reading => !repeatsResearchPrompt(reading, promptText));
  const { terms, related } = concepts(evidencePrompt);
  const facets = intent.facets.map(facet => ({ ...facet, terms: concepts(facet.text).terms }));
  const assignmentRoles = [
    ['position', 'tension'], ['criteria', 'tension'], ['application', 'criteria'],
  ];
  function matchIntent(passageWords) {
    return facets.map(facet => ({
      id: facet.id,
      role: facet.role,
      answer: facet.answer,
      hits: [...facet.terms].filter(([key]) => passageWords.has(key)).map(([, term]) => term),
    })).filter(facet => facet.hits.length);
  }
  const requests = sourceRequests(['sources', 'prompt', 'draft', 'reason', 'application'].map(field =>
    ({ field, text: field === 'prompt' ? focus : answers[field] })), readings);
  const requestedReadings = new Set(requests.map(request => request.readingId).filter(Boolean));
  const citationIssues = requests.filter(request => request.issue)
    .map(request => ({ field: request.field, location: request.label, message: request.issue }));
  const rawTerms = new Set(words(evidencePrompt, false).map(word => word.raw));
  const focusTitle = normalizedProse(evidencePrompt);
  const sourceNotes = answers.sources?.trim();
  const ideaTerms = concepts([focus, ...Object.entries(answers).filter(([id]) => id !== 'sources').map(([, text]) => text)].join(' ')).terms;
  const primaryTerms = concepts([focus, answers.position, answers.reason, answers.scope, answers.application, answers.draft].filter(Boolean).join(' ')).terms;
  const references = normalizedProse(sourceNotes || '');
  const names = new Set();
  const citedReadings = new Set();
  const namedReadings = new Set(readings.filter(reading => {
    const title = normalizedProse(reading.meta.title || '');
    const identifiers = [title.length >= 12 ? title : '', reading.meta.doi, reading.meta.url]
      .filter(Boolean).map(normalizedProse);
    if (identifiers.some(identifier => identifier && references.includes(identifier))) {
      citedReadings.add(reading.id);
      for (const { key } of words(title)) {
        if (!ideaTerms.has(key)) {
          terms.delete(key);
          facets.find(facet => facet.id === 'sources')?.terms.delete(key);
        }
      }
    }
    const matchingAuthors = (reading.meta.authors || '').split(';').flatMap(author => {
      const name = author.trim().split(',')[0];
      const surname = name.split(/\s+/).at(-1).toLocaleLowerCase();
      return surname.length > 3 && rawTerms.has(surname) ? [surname] : [];
    });
    matchingAuthors.forEach(name => names.add(stem(name)));
    return matchingAuthors.length || (title && title.length >= 12 && focusTitle.includes(title));
  }).map(reading => reading.id));
  if ([...terms.keys()].some(key => !names.has(key))) {
    for (const name of names) {
      terms.delete(name);
      facets.forEach(facet => facet.terms.delete(name));
    }
  }
  const docFrequency = new Map();
  const corpus = readings.map(reading => {
    const keys = new Set(reading.pages.filter(page => !page.frontMatter && !needsOcr(page))
      .flatMap(page => page.lines.flatMap(line => words(line.text).map(word => word.key))));
    for (const key of terms.keys()) {
      if (keys.has(key)) docFrequency.set(key, (docFrequency.get(key) || 0) + 1);
    }
    return { reading, keys };
  });
  const facetsByTerm = new Map();
  for (const facet of facets) {
    for (const key of facet.terms.keys()) facetsByTerm.set(key, (facetsByTerm.get(key) || 0) + (facet.answer ? 4 : 1));
  }
  const weights = new Map([...terms.keys()].map(key => {
    const frequency = (docFrequency.get(key) || 0) / Math.max(1, readings.length);
    return [key, 1.4 + (1 - frequency) * 2.8 + (facetsByTerm.get(key) || 0) * 0.7];
  }));
  if (terms.size > 24) {
    const repeated = new Set();
    const seen = new Set();
    for (const { key } of words(evidencePrompt)) {
      if (seen.has(key)) repeated.add(key);
      seen.add(key);
    }
    const strongest = [...terms.keys()].filter(key => docFrequency.has(key)).sort((a, b) =>
      (weights.get(b) + (repeated.has(b) ? 2 : 0)) - (weights.get(a) + (repeated.has(a) ? 2 : 0))).slice(0, 24);
    const used = new Set(strongest);
    for (const key of terms.keys()) if (!used.has(key)) terms.delete(key);
  }
  const anchors = new Map((guidance.passages || []).map(passage => [passage.title, passage]));
  const candidates = corpus.flatMap(({ reading, keys }) => {
    const titleKeys = new Set(words(reading.meta.title || '').map(word => word.key));
    const anchor = anchors.get(reading.meta.title);
    const reviewed = reviewedConnection(reading.meta.title, evidencePrompt);
    if (!anchor && !reviewed && ![...terms.keys(), ...related].some(key => keys.has(key))) return [];
    const matches = reading.pages.flatMap(page => {
      const scored = lineWindows(page).flatMap(window => {
        const verified = anchor?.passage.test(window.text) ? anchor : reviewed?.passage.test(window.text) ? reviewed : undefined;
        const windowKeys = new Set(words(window.text).map(word => word.key));
        const direct = [...terms].filter(([key]) => windowKeys.has(key));
        const indirect = [...related].filter(key => windowKeys.has(key));
        if (!verified && !direct.length && indirect.length < 2) return [];
        const lexical = direct.reduce((total, [key]) =>
          total + weights.get(key) + (titleKeys.has(key) ? 0.55 : 0), 0);
        const score = lexical + Math.min(indirect.length, 3) * 0.57 + Math.min(window.text.length, 270) / 600 + (verified ? 52 : 0);
        return [{
          readingId: reading.id,
          page: page.number,
          start: window.start,
          end: window.end,
          text: window.text,
          terms: direct.map(([, word]) => word),
          anchor: verified && { section: verified.section, use: verified.use },
          facets: matchIntent(windowKeys),
          score,
          cues: skillCue.map(expression => Math.min(3, (window.text.match(expression) || []).length)),
        }];
      }).sort((a, b) => b.score - a.score);
      const separated = [];
      for (const match of scored) {
        if (separated.every(previous => previous.end < match.start || previous.start > match.end)) separated.push(match);
        if (separated.length === 2) break;
      }
      return separated;
    }).sort((a, b) => b.score - a.score);
    return matches.slice(0, 5);
  });

  const combined = new Map(candidates.map(candidate => [candidateKey(candidate), candidate]));
  const eligible = new Map(readings.map(reading => [reading.id, reading]));
  for (const match of preparedMatches(intent, guide, readings)) {
    const key = candidateKey(match);
    const previous = combined.get(key);
    if (previous?.topicScore >= match.topicScore) continue;
    const source = eligible.get(match.readingId);
    const text = passageText(source.pages[match.page - 1], match.start, match.end);
    const direct = new Set(words(text).map(word => word.key));
    combined.set(key, {
      text,
      terms: [...terms].filter(([term]) => direct.has(term)).map(([, word]) => word),
      facets: matchIntent(direct),
      cues: skillCue.map(expression => Math.min(3, (text.match(expression) || []).length)),
      ...previous,
      ...match,
      score: (previous?.score || 0) - (previous?.topicScore || 0) + match.topicScore,
    });
  }
  for (const result of semantic) {
    if (!eligible.has(result.readingId)) continue;
    const key = candidateKey(result);
    const previous = combined.get(key);
    const direct = new Set(words(result.text).map(word => word.key));
    const semanticScore = (result.similarity - 0.45) * 20;
    combined.set(key, previous ? { ...previous, score: previous.score + semanticScore, similarity: result.similarity,
      semantic: true, semanticRole: result.semanticRole || previous.semanticRole } : {
      ...result,
      terms: [...terms].filter(([term]) => direct.has(term)).map(([, word]) => word),
      score: semanticScore + result.lexical,
      facets: matchIntent(direct),
      cues: skillCue.map(expression => Math.min(3, (result.text.match(expression) || []).length)),
      semantic: true,
      semanticRole: result.semanticRole,
    });
  }
  const evidencePool = [...combined.values()].filter(candidate => !requestedReadings.has(candidate.readingId)).map(candidate => ({
    ...candidate, score: candidate.score + (citedReadings.has(candidate.readingId) ? 15 : namedReadings.has(candidate.readingId) ? 7 : 0),
  }));
  const sessionByReading = new Map(readings.map(reading => [reading.id, reading.meta.assigned ? courseSessionLabel(reading.meta.session).toLowerCase() : '']));
  const workByReading = new Map(readings.map(reading => [reading.id, reading.meta.courseReadingKey || reading.id]));
  const readingById = new Map(readings.map(reading => [reading.id, reading]));
  const assignedWork = new Set();
  const assignedSessions = new Set();
  const usedReadings = new Set();
  const bySection = [[], [], []];
  const generalTerms = new Set(['public', 'space', 'build', 'people', 'feel', 'make', 'use', 'different', 'new', 'good', 'part', 'small', 'time', 'way', 'thing', 'often']);
  function strongMatch(candidate) {
    if (candidate.anchor) return true;
    const specific = candidate.terms.map(term => stem(term.toLowerCase())).filter(term => !generalTerms.has(term));
    const primary = specific.filter(term => primaryTerms.has(term));
    return (primary.length >= 2 && specific.length >= 2) ||
      (primary.length && candidate.grounded && (specific.length >= 2 || candidate.similarity >= .68)) ||
      (primary.length && specific.length >= 2 && candidate.similarity >= .71) ||
      (candidate.grounded && candidate.similarity >= .76);
  }
  function rankedFor(section) {
    return evidencePool.flatMap(candidate => {
      const session = sessionByReading.get(candidate.readingId);
      const work = workByReading.get(candidate.readingId);
      const reading = readingById.get(candidate.readingId);
      if (!strongMatch(candidate) || usedReadings.has(work) || (session && !chosenSessions.has(session)) ||
        (candidate.anchor && candidate.anchor.section !== section)) return [];
      const sectionFacets = (candidate.facets || []).filter(facet => assignmentRoles[section].includes(facet.role));
      const topicalFit = Math.max(0, ...sectionFacets.map(facet => Math.min(3, facet.hits.length)));
      const answerFit = Math.max(0, ...sectionFacets.filter(facet => facet.answer).map(facet => Math.min(4, facet.hits.length)));
      const roleFit = assignmentRoles[section].includes(candidate.semanticRole) ? 1 : 0;
      const score = candidate.score + candidate.cues[section] * 0.85 + topicalFit * 1.55 + answerFit * 4 + roleFit;
      return [{ candidate, session, work, score, assigned: reading.meta.assigned, course: reading.course, topicalFit }];
    }).sort((a, b) => b.score - a.score);
  }
  function addCandidate(ranked, section) {
    const { candidate, session, work, assigned } = ranked;
    if (session) assignedSessions.add(session);
    if (assigned) assignedWork.add(work);
    usedReadings.add(work);
    const use = passageUse(candidate, section);
    bySection[section].push({ ...candidate, use });
  }
  const requestedPassages = new Set();
  for (const request of requests.filter(item => item.readingId)) {
    const reading = readingById.get(request.readingId);
    const sections = requestedSectionRanges(reading, request);
    const noteTerms = concepts(request.terms).terms;
    let best;
    for (const page of reading.pages) {
      if (request.kind === 'pdf' && (page.number < request.start || page.number > request.end)) continue;
      const windows = lineWindows(page);
      if (!windows.length && !page.frontMatter && !needsOcr(page)) {
        page.lines.forEach((line, index) => {
          if (line.text.trim().length >= 25) windows.push({ start: index, end: index, text: line.text.trim() });
        });
      }
      for (const window of windows) {
        const locator = matchRequestedLocator(reading, page, window, request, sections);
        if (!locator) continue;
        const keys = new Set(words(window.text).map(word => word.key));
        const direct = [...terms].filter(([key]) => keys.has(key));
        const facets = matchIntent(keys);
        const verified = anchors.get(reading.meta.title);
        const reviewed = reviewedConnection(reading.meta.title);
        const anchor = verified?.passage.test(window.text) ? verified : reviewed?.passage.test(window.text) ? reviewed : undefined;
        const candidate = {
          ...window, readingId: reading.id, page: page.number, terms: direct.map(([, word]) => word), facets, anchor,
          requested: request.label, ...(locator.value && { requestedLocator: locator }),
        };
        const sectionScores = assignmentRoles.map(roles => facets.filter(facet => roles.includes(facet.role))
          .reduce((sum, facet) => sum + facet.hits.length * (facet.answer ? 2 : 1), 0));
        const section = anchor?.section ?? sectionScores.indexOf(Math.max(...sectionScores));
        const score = (anchor ? 36 : 0) + [...noteTerms.keys()].filter(key => keys.has(key)).length * 5 +
          direct.reduce((sum, [key]) => sum + weights.get(key), 0) + Math.min(300, window.text.length) / 600;
        if (!best || score > best.score) best = { candidate, section, score };
      }
    }
    if (!best) {
      citationIssues.push({ field: request.field, location: reading.meta.title + ' · ' + request.label, message: request.kind === 'print'
        ? 'I couldn’t verify this printed page. Check the edition or name the PDF page instead.'
        : 'I couldn’t find readable text at this location. Check the section heading, page number, or OCR.' });
      continue;
    }
    const key = candidateKey(best.candidate);
    if (requestedPassages.has(key)) continue;
    requestedPassages.add(key);
    addCandidate({ ...best, assigned: reading.meta.assigned, session: sessionByReading.get(reading.id), work: workByReading.get(reading.id) }, best.section);
  }
  const chosenSessions = chooseSessions(evidencePool.filter(strongMatch), sessionByReading, workByReading, assignedSessions);
  for (const section of bySection.keys()) {
    const verified = rankedFor(section).filter(item => item.candidate.anchor);
    for (const item of verified) {
      if (!usedReadings.has(item.work) && bySection[section].length < 3) addCandidate(item, section);
    }
  }
  for (let position = 0; position < 3; position++) {
    for (let section = 0; section < bySection.length; section++) {
      if (bySection[section].length > position) continue;
      const ranked = rankedFor(section);
      const newSession = position === 0 && ranked.find(item => item.session && !assignedSessions.has(item.session));
      const forCoverage = assignedWork.size < 8 && ranked.find(item => item.assigned);
      const chosen = newSession || forCoverage || ranked[0];
      if (chosen) addCandidate(chosen, section);
    }
  }

  const supplemental = [0, 1, 2].flatMap(section => rankedFor(section)
    .filter(item => !item.assigned && (item.topicalFit >= 2 || item.candidate.grounded || namedReadings.has(item.candidate.readingId) ||
      (item.candidate.semantic && item.candidate.terms.length && item.candidate.score >= 4.4)))
    .slice(0, 1).map(item => ({ ...item, section, score: item.score + (section === 2 ? 0.3 : 0) })))
    .sort((a, b) => Number(Boolean(a.course)) - Number(Boolean(b.course)) || b.score - a.score)[0];
  if (supplemental) addCandidate(supplemental, supplemental.section);

  const keyTopics = [...terms].sort(([a], [b]) => weights.get(b) - weights.get(a)).slice(0, 6).map(([, term]) => term);
  const sections = [
    {
      title: 'Frame the question',
      range: '250–350 words',
      prompt: 'Introduce the architectural judgment your essay will examine. State your tentative answer and name the project, situation, or decision that will test it.',
      task: '',
      evidence: [],
    },
    {
      title: 'Establish a disciplinary position',
      range: '550–750 words',
      prompt: 'Explain which condition matters in architecture today, whose interests are at stake, and what you want practice to value.',
      task: '',
      evidence: bySection[0],
    },
    {
      title: 'Turn the position into a way of working',
      range: '500–700 words',
      prompt: 'Translate the position into two or three criteria you could apply in a design review. Specify what each criterion helps you observe or judge.',
      task: '',
      evidence: bySection[1],
    },
    {
      title: 'Test one architectural decision',
      range: '550–800 words',
      prompt: 'Choose a decision about a real, previous, or hypothetical project. Compare two possible moves and explain which one follows from your criteria.',
      task: '',
      evidence: bySection[2],
    },
    {
      title: 'State what changed',
      range: '150–300 words',
      prompt: 'Return to your initial question and explain how testing a concrete decision revised or sharpened your theoretical position.',
      task: '',
      evidence: [],
    },
  ];
  for (const question of guidance.questions) {
    const answer = answers[question.id]?.trim();
    if (answer && question.section !== undefined) sections[question.section].answer = { label: question.label, text: answer };
  }
  const thesisDraft = answers.draft?.trim();
  return { query: focus, created: Date.now(), readingIds, keyTopics, facets: intent.facets,
    thesisDraft, sourceNotes, citationIssues, questions: guidance.questions, sections };
}

export const candidateKey = candidate => [candidate.readingId, candidate.page, candidate.start, candidate.end].join(':');

export function outlineCoverage(outline, readings) {
  const readingIds = new Set(outline?.sections.flatMap(section => section.evidence.map(item => item.readingId)) || []);
  const assigned = readings.filter(reading => readingIds.has(reading.id) && reading.meta.assigned);
  const sessions = new Map();
  for (const reading of assigned) {
    const name = courseSessionLabel(reading.meta.session);
    if (name) sessions.set(name.toLowerCase(), name);
  }
  return {
    assigned: new Set(assigned.map(reading => reading.meta.courseReadingKey || reading.id)).size,
    sessions: [...sessions.values()].sort(),
    total: readingIds.size,
    untagged: new Set(assigned.filter(reading => !reading.meta.session?.trim()).map(reading => reading.meta.courseReadingKey || reading.id)).size,
  };
}

export function searchHighlights(text, query) {
  const phrase = query?.trim();
  if (!phrase) return [];
  const escapedPhrase = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exact = [...text.matchAll(new RegExp(escapedPhrase, 'giu'))];
  if (exact.length) return exact.map(match => [match.index, match.index + match[0].length]);
  const keys = new Set(words(phrase).map(word => word.key));
  return [...text.matchAll(/[\p{L}\p{N}]+/gu)]
    .filter(match => keys.has(stem(match[0].toLowerCase().normalize('NFKC'))))
    .map(match => [match.index, match.index + match[0].length]);
}

export function searchPassages(query, readings, progress) {
  const needle = query.trim().toLocaleLowerCase();
  const searchTerms = new Set(words(needle).map(word => word.key));
  if (!needle) return [];
  const results = [];
  for (const [index, reading] of readings.entries()) {
    const titleMatch = reading.meta.title.toLocaleLowerCase().includes(needle);
    for (const page of reading.pages) {
      const matches = lineWindows(page).flatMap(window => {
        const value = window.text.toLocaleLowerCase();
        const exact = value.includes(needle);
        const keys = new Set(words(value, false).map(word => word.key));
        if (!exact && (!searchTerms.size || ![...searchTerms].every(term => keys.has(term)))) return [];
        const score = (exact ? 100 : 0) + (titleMatch ? 2 : 0);
        return [{ ...window, score, readingId: reading.id, page: page.number }];
      });
      matches.sort((a, b) => b.score - a.score);
      if (matches.length) results.push(matches[0]);
    }
    progress?.(index + 1, readings.length);
  }
  return results.sort((a, b) => b.score - a.score).slice(0, 50);
}
