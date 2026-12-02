export function topicText(text) {
  return text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function topicStrength(normalized, cues) {
  let strength = 0;
  for (const cue of cues) {
    if (normalized.includes(' ' + cue + ' ')) strength += cue.includes(' ') ? 2 : 1;
  }
  return strength;
}

export function preparedMatches(intent, guide, readings) {
  if (guide?.version !== 1) return [];
  const sources = new Map(readings.filter(reading => reading.course).map(reading => [reading.id, reading]));
  const prompt = ' ' + topicText(intent.evidencePrompt) + ' ';
  const topics = guide.topics.map(([name, role, cues, passages]) =>
    ({ name, role, strength: topicStrength(prompt, cues), passages }))
    .filter(topic => topic.strength > 0).sort((a, b) => b.strength - a.strength).slice(0, 4);
  return topics.flatMap(({ name, role, strength, passages }) => passages.slice(0, strength >= 2 ? 14 : 7)
    .flatMap(([source, number, start, end, relevance], rank) => {
      const reading = sources.get(guide.sources[source]);
      const page = reading?.pages[number - 1];
      if (!page || page.frontMatter || !page.lines[end]) return [];
      // A single general word is supporting evidence only. A phrase or a pair of cues can surface a passage on its own.
      const grounded = strength >= 2 && relevance >= 0.53 && rank < 7;
      return [{ readingId: reading.id, page: number, start, end, topic: name, semanticRole: role,
        topicScore: Math.min(6, strength * 0.9 + relevance * 5 - rank * 0.18), grounded }];
    }));
}
