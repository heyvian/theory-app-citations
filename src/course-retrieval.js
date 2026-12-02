import { topicStrength, topicText } from './research-topics.js';

const signedBytes = text => new Int8Array(Uint8Array.from(atob(text), character => character.charCodeAt(0)).buffer);

function addVector(target, vectors, row, multiplier) {
  const offset = row * target.length;
  for (let column = 0; column < target.length; column++) target[column] += vectors[offset + column] * multiplier;
}

function normalize(vector) {
  const length = Math.hypot(...vector);
  if (length) for (let column = 0; column < vector.length; column++) vector[column] /= length;
  return length;
}

function scoreVector(query, candidate, offset = 0, scale = 1) {
  let similarity = 0;
  for (let column = 0; column < query.length; column++) {
    similarity += candidate[offset + column] * query[column];
  }
  return 0.4 + 0.55 * Math.min(1, Math.max(0, similarity * scale));
}

export function createCourseMatcher(data) {
  if (data?.version !== 1) throw new Error('The preprocessed matching index is unavailable.');
  const { dimensions, passages, sources, weights, topics } = data;
  const passageVectors = signedBytes(data.passageVectors);
  const termVectors = signedBytes(data.termVectors);
  const topicVectors = signedBytes(data.topicVectors);
  const topicAffinity = signedBytes(data.topicAffinity);
  const vocabulary = new Map(data.lexicon.map((word, index) => [word, index]));

  function project(text, query = false) {
    const normalized = topicText(text);
    const terms = normalized.split(' ').filter(word => word.length >= 2);
    const ngrams = new Set(terms.flatMap((word, index) => index ? [word, terms[index - 1] + ' ' + word] : [word]));
    const vector = new Float32Array(dimensions);
    for (const term of ngrams) {
      const index = vocabulary.get(term) ?? (term.length >= 6
        ? vocabulary.get(term.replace(/(?:ing|ed|s)$/, '')) : undefined);
      if (index !== undefined) addVector(vector, termVectors, index, Math.min(6, weights[index]));
    }
    const recognized = normalize(vector);
    const cues = topics.map((aliases, index) => ({ index, strength: topicStrength(' ' + normalized + ' ', aliases) }))
      .filter(cue => cue.strength).sort((a, b) => b.strength - a.strength).slice(0, 3);
    for (const { index, strength } of cues) {
      addVector(vector, topicVectors, index, Math.min(strength, 5) * (recognized ? query ? 0.15 : 0.08 : 0.35) / 127);
    }
    normalize(vector);
    return { vector, cues };
  }

  return (queries, uploads, progress) => {
    const projected = queries.map(query => project(query, true));
    progress('Comparing course passages…');
    const results = passages.map(([source, page, start, end], index) => ({
      readingId: sources[source], page, start, end,
      similarities: projected.map(({ vector, cues }) => {
        const score = scoreVector(vector, passageVectors, index * dimensions, 1 / 127);
        const affinity = Math.max(0, ...cues.map(cue =>
          topicAffinity[index * topics.length + cue.index] / 127 * Math.min(1, cue.strength / 3)));
        return Math.max(score, score * 0.35 + (0.42 + 0.54 * affinity) * 0.65);
      }),
    }));
    const best = ({ similarities }) => similarities[0] * 0.46 + Math.max(...similarities) * 0.54;
    const shortlist = new Set(results.sort((a, b) => best(b) - best(a)).slice(0, 56));
    for (let facet = 1; facet < projected.length; facet++) {
      results.sort((a, b) => b.similarities[facet] - a.similarities[facet]).slice(0, 12)
        .forEach(result => shortlist.add(result));
    }
    const scores = uploads.map(({ key, text }, index) => {
      if (index === 0 || index % 20 === 0) progress('Comparing uploaded passages…', index, uploads.length);
      const { vector } = project(text);
      return [key, projected.map(query => scoreVector(query.vector, vector))];
    });
    return { scores, courseScores: [...shortlist].filter(result => best(result) > 0.51) };
  };
}
