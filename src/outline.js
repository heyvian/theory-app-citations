const stop = new Set(('about according across after again also among an and another are around as ask be because been before being both but by can could describe did do does done each either enough etc for from had has have her here how i if in into is it its like may me might more most much my of on one or other our out over quite same several she should so some such than that the their them then there these they this those through to too under until use very was we were what when where whether which while who why will with would you your essay research question thesis argument architecture architectural design project theory framework should ideas want think explore explain discuss looking different example').split(' '));
const conceptGroups = [
  ['reuse', 'retrofit', 'adaptation', 'retention', 'repair', 'existing', 'demolition', 'conservation', 'preservation'],
  ['carbon', 'climate', 'emissions', 'energy', 'ecology', 'resource', 'sustainability', 'waste', 'extraction'],
  ['material', 'assembly', 'construction', 'fabrication', 'tectonic', 'detail', 'craft', 'structure'],
  ['care', 'maintenance', 'repair', 'stewardship', 'labor', 'labour', 'custodianship', 'interdependence'],
  ['public', 'collective', 'common', 'community', 'social', 'civic', 'participation', 'access'],
  ['representation', 'drawing', 'mapping', 'diagram', 'image', 'notation', 'model', 'medium'],
  ['colonial', 'colonialism', 'decolonial', 'land', 'sovereignty', 'indigenous', 'settler', 'territory', 'extraction'],
  ['memory', 'history', 'historical', 'heritage', 'patina', 'trace', 'archive', 'tradition', 'continuity'],
  ['housing', 'domestic', 'dwelling', 'inhabit', 'household', 'home', 'shelter', 'tenure'],
  ['power', 'agency', 'authority', 'political', 'governance', 'institution', 'control', 'ownership'],
  ['threshold', 'boundary', 'edge', 'entrance', 'access', 'transition', 'entrance', 'permeability'],
  ['experience', 'sensory', 'embodied', 'atmosphere', 'perception', 'body', 'sensation'],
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

const promptInstructions = new Set(('account apply applying argue case certain challenge compare comparison counterargument decision disagree evidence examine find investigate objection position reason test testing useful').split(' '));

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

export function interpretPrompt(query) {
  const focus = cleanQuery(query);
  const clauses = focus.split(/\s*[\n;]+\s*|(?<=[.!?])\s+|\s+(?=(?:but|whereas|however|then)\b)/i)
    .map(part => part.replace(/^[,\s]+|[,\s]+$/g, ''))
    .filter(part => subjectWords(part).length >= 2);
  const facets = [...new Set(clauses)].slice(0, 5).map(text => {
    const role = applicationCue.test(text) ? 'application' :
      tensionCue.test(text) ? 'tension' : criteriaCue.test(text) ? 'criteria' : 'position';
    return { text, role };
  });
  const searches = new Map([[focus, facets.find(facet => facet.text === focus)?.role]]);
  for (const { text, role } of facets) searches.set(text, role);
  for (const { text, role } of facets) {
    if (role !== 'tension') continue;
    const pair = text.match(/\bcompare\s+(.+?)\s+(?:with|and|against)\s+(.+)/i);
    if (pair) {
      searches.set(pair[1], role);
      searches.set(pair[2], role);
    }
  }
  const queries = [...searches].slice(0, 6);
  return { focus, facets, searches: queries.map(([text]) => text), searchRoles: queries.map(([, role]) => role) };
}

export function passageText(page, start, end) {
  return page.lines.slice(start, end + 1).map(line => line.text).join(' ').replace(/(\p{L})[-\u00AD]\s+(?=\p{Ll})/gu, '$1');
}

export function lineWindows(page) {
  if (page.frontMatter) return [];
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

const designTests = [
  [/\b(reus\w*|demolition|retention|retrofit|carbon|conservation|repair)\b/i, 'Compare retaining one structural bay with replacing it. Draw the two options at the same scale and compare retained material, new work, and the ways each option can accommodate future change.'],
  [/\b(public|community|access|participat\w*|civic|threshold|entrance|commons)\b/i, 'Compare two entrances or ground-floor layouts. Trace who can enter, pause, gather, or pass through at different times, then identify what each layout makes possible.'],
  [/\b(material\w*|fabricat\w*|ornament|craft|machine|tectonic\w*|industrial\w*)\b/i, 'Draw one junction in two ways. Compare what each detail asks of labor, available fabrication methods, maintenance, and the experience of the assembly.'],
  [/\b(drawing|diagram|representation|mapping|image|media|digital|virtual)\b/i, 'Represent the same site or proposal through two drawing methods. Identify a design decision that changes when one representation makes a condition easier to see.'],
  [/\b(housing|domestic|home|dwelling|tenure|inhabit\w*)\b/i, 'Draw two arrangements of shared and private space for the same users. Compare how each lets occupants adapt rooms, manage privacy, and share resources over time.'],
  [/\b(memory|history|heritage|colonial\w*|land|tradition|archive)\b/i, 'Choose one site feature or existing trace. Compare retaining it in place with removing or relocating it, and explain whose use or account of the site each version foregrounds.'],
];

function chooseSessions(pool, sessionByReading, workByReading) {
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
  return new Set(ranked.slice(0, 3).map(entry => entry.session));
}

export function generateOutline(query, readings, semantic = []) {
  const intent = interpretPrompt(query);
  const focus = intent.focus;
  const { terms, related } = concepts(focus);
  const facets = intent.facets.map(facet => ({ ...facet, terms: concepts(facet.text).terms }));
  const assignmentRoles = [
    ['position', 'tension'], ['criteria', 'tension'], ['application', 'criteria'],
  ];
  function matchIntent(passageWords) {
    return facets.map(facet => ({
      role: facet.role,
      hits: [...facet.terms].filter(([key]) => passageWords.has(key)).map(([, term]) => term),
    })).filter(facet => facet.hits.length);
  }
  const rawTerms = new Set(words(focus, false).map(word => word.raw));
  const focusTitle = focus.toLocaleLowerCase();
  const names = new Set();
  const namedReadings = new Set(readings.filter(reading => {
    const title = reading.meta.title?.toLocaleLowerCase();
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
    const keys = new Set(reading.pages.flatMap(page => page.lines.flatMap(line => words(line.text).map(word => word.key))));
    for (const key of terms.keys()) {
      if (keys.has(key)) docFrequency.set(key, (docFrequency.get(key) || 0) + 1);
    }
    return { reading, keys };
  });
  const candidates = corpus.flatMap(({ reading, keys }) => {
    const titleKeys = new Set(words(reading.meta.title).map(word => word.key));
    if (![...terms.keys(), ...related].some(key => keys.has(key))) return [];
    const matches = reading.pages.flatMap(page => {
      const scored = lineWindows(page).flatMap(window => {
        const windowKeys = new Set(words(window.text).map(word => word.key));
        const direct = [...terms].filter(([key]) => windowKeys.has(key));
        const indirect = [...related].filter(key => windowKeys.has(key));
        if (!direct.length && indirect.length < 2) return [];
        const lexical = direct.reduce((total, [key]) =>
          total + 2.5 + Math.log((readings.length + 1) / (1 + (docFrequency.get(key) || 0))) + (titleKeys.has(key) ? 0.55 : 0), 0);
        const score = lexical + Math.min(indirect.length, 3) * 0.57 + Math.min(window.text.length, 270) / 600;
        return [{
          readingId: reading.id,
          page: page.number,
          start: window.start,
          end: window.end,
          text: window.text,
          terms: direct.map(([, word]) => word),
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
  for (const result of semantic) {
    const key = candidateKey(result);
    const previous = combined.get(key);
    const direct = new Set(words(result.text).map(word => word.key));
    const semanticScore = (result.similarity - 0.45) * 20;
    combined.set(key, previous ? { ...previous, score: previous.score + semanticScore, semantic: true, semanticRole: result.semanticRole } : {
      ...result,
      terms: [...terms].filter(([term]) => direct.has(term)).map(([, word]) => word),
      score: semanticScore + result.lexical,
      facets: matchIntent(direct),
      cues: skillCue.map(expression => Math.min(3, (result.text.match(expression) || []).length)),
      semantic: true,
      semanticRole: result.semanticRole,
    });
  }
  const evidencePool = [...combined.values()].map(candidate => namedReadings.has(candidate.readingId)
    ? { ...candidate, score: candidate.score + 7 }
    : candidate);
  const sessionByReading = new Map(readings.map(reading => [reading.id, reading.meta.assigned && reading.meta.session ? reading.meta.session.trim().toLowerCase() : '']));
  const workByReading = new Map(readings.map(reading => [reading.id, reading.meta.courseReadingKey || reading.id]));
  const chosenSessions = chooseSessions(evidencePool, sessionByReading, workByReading);
  const readingById = new Map(readings.map(reading => [reading.id, reading]));
  const assignedWork = new Set();
  const assignedSessions = new Set();
  const usedReadings = new Set();
  const bySection = [[], [], []];
  function rankedFor(section) {
    return evidencePool.flatMap(candidate => {
      const session = sessionByReading.get(candidate.readingId);
      const work = workByReading.get(candidate.readingId);
      const reading = readingById.get(candidate.readingId);
      if (usedReadings.has(work) || (session && !chosenSessions.has(session))) return [];
      const topicalFit = Math.max(0, ...(candidate.facets || [])
        .filter(facet => assignmentRoles[section].includes(facet.role)).map(facet => Math.min(3, facet.hits.length)));
      const roleFit = assignmentRoles[section].includes(candidate.semanticRole) ? 1 : 0;
      const score = candidate.score + candidate.cues[section] * 0.85 + topicalFit * 1.55 + roleFit;
      return [{ candidate, session, work, score, assigned: reading.meta.assigned, course: reading.course, topicalFit }];
    }).sort((a, b) => b.score - a.score);
  }
  function addCandidate(ranked, section, index) {
    const { candidate, session, work, assigned } = ranked;
    if (session) assignedSessions.add(session);
    if (assigned) assignedWork.add(work);
    usedReadings.add(work);
    const matching = (candidate.facets || []).filter(facet => assignmentRoles[section].includes(facet.role))
      .sort((a, b) => b.hits.length - a.hits.length)[0]?.hits || candidate.terms;
    const topics = [...new Set(matching || [])].slice(0, 3);
    const focusText = topics.length ? 'its discussion of ' + new Intl.ListFormat('en').format(topics) : 'the reasoning in this passage';
    const moves = [
      ['Use ' + focusText + ' to state what is at stake and what counts as a convincing position.',
        'Compare ' + focusText + ' with another source to identify a disagreement or limitation.'],
      ['Turn ' + focusText + ' into a criterion you could apply in a design review.',
        'Use ' + focusText + ' to test when your criterion holds and where it might fail.'],
      ['Use ' + focusText + ' to explain why you would choose one design move over another.',
        'Check ' + focusText + ' against the project and name the consequence you can observe.'],
    ];
    bySection[section].push({ ...candidate, use: moves[section][Math.min(index, 1)] });
  }
  for (let position = 0; position < 3; position++) {
    for (let section = 0; section < bySection.length; section++) {
      const ranked = rankedFor(section);
      const newSession = position === 0 && ranked.find(item => item.session && !assignedSessions.has(item.session));
      const forCoverage = assignedWork.size < 8 && ranked.find(item => item.assigned);
      const chosen = newSession || forCoverage || ranked[0];
      if (chosen) addCandidate(chosen, section, position);
    }
  }

  const supplemental = [0, 1, 2].flatMap(section => rankedFor(section)
    .filter(item => !item.assigned && !item.course && (item.topicalFit >= 2 || namedReadings.has(item.candidate.readingId) ||
      (item.candidate.semantic && item.candidate.terms.length && item.candidate.score >= 4.4)))
    .slice(0, 1).map(item => ({ ...item, section, score: item.score + (section === 2 ? 0.3 : 0) })))
    .sort((a, b) => b.score - a.score)[0];
  if (supplemental) addCandidate(supplemental, supplemental.section, 3);

  const byId = readingById;
  const compare = bySection[0].slice(0, 2).map(passage => '“' + byId.get(passage.readingId).meta.title + '”');
  const caseFocus = intent.facets.find(facet => facet.role === 'application')?.text;
  const projectTest = designTests.find(([pattern]) => caseFocus && pattern.test(caseFocus))?.[1] ||
    designTests.find(([pattern]) => pattern.test(focus))?.[1];
  const keyTopics = [...terms.values()].slice(0, 6);
  const detailTopics = keyTopics.slice(0, 3).join(', ');
  const sections = [
    {
      title: 'Frame the question',
      range: '250–350 words',
      prompt: 'Introduce the architectural judgment your essay will examine. State your tentative answer and name the project, situation, or decision that will test it.',
      task: detailTopics ? 'Define what you mean by ' + detailTopics + ' in this essay.' : 'Define the terms a reader needs to understand your position.',
      evidence: [],
    },
    {
      title: 'Establish a disciplinary position',
      range: '550–750 words',
      prompt: 'Explain which condition matters in architecture today, whose interests are at stake, and what you want practice to value.',
      task: (compare.length === 2 ? 'Read ' + compare.join(' alongside ') + ' and check where their criteria diverge. ' : 'Compare how the readings frame the issue. ') + 'Identify a disagreement, assumption, or gap that your position needs to address.',
      evidence: bySection[0],
    },
    {
      title: 'Turn the position into a way of working',
      range: '500–700 words',
      prompt: 'Translate the position into two or three criteria you could apply in a design review. Specify what each criterion helps you observe or judge.',
      task: 'Use one passage to develop a criterion and another to test its limits. Name the trade-off if two criteria point to different choices.',
      evidence: bySection[1],
    },
    {
      title: 'Test one architectural decision',
      range: '550–800 words',
      prompt: 'Choose a decision about a real, previous, or hypothetical project. Compare two possible moves and explain which one follows from your criteria.',
      task: (caseFocus && caseFocus !== focus ? 'Use the case you described to set up this comparison. ' : '') +
        (projectTest || 'Show the consequence with a specific plan, section, material choice, or change in use. Explain what would make you revise the decision.'),
      evidence: bySection[2],
    },
    {
      title: 'State what changed',
      range: '150–300 words',
      prompt: 'Return to your initial question and explain how testing a concrete decision revised or sharpened your theoretical position.',
      task: 'End with one principle you would carry into another project and the conditions under which it might fail.',
      evidence: [],
    },
  ];
  return { query: focus, created: Date.now(), readingIds: readings.map(reading => reading.id), keyTopics, facets: intent.facets, sections };
}

export const candidateKey = candidate => [candidate.readingId, candidate.page, candidate.start, candidate.end].join(':');

export function outlineCoverage(outline, readings) {
  const readingIds = new Set(outline?.sections.flatMap(section => section.evidence.map(item => item.readingId)) || []);
  const assigned = readings.filter(reading => readingIds.has(reading.id) && reading.meta.assigned);
  const sessions = new Map();
  for (const reading of assigned) {
    const name = reading.meta.session?.trim();
    if (name) sessions.set(name.toLowerCase(), name);
  }
  return {
    assigned: new Set(assigned.map(reading => reading.meta.courseReadingKey || reading.id)).size,
    sessions: [...sessions.values()],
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

export function searchPassages(query, readings) {
  const needle = query.trim().toLocaleLowerCase();
  const searchTerms = new Set(words(needle).map(word => word.key));
  if (!needle) return [];
  const results = [];
  for (const reading of readings) {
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
  }
  return results.sort((a, b) => b.score - a.score).slice(0, 50);
}
