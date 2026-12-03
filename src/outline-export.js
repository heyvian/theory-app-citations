export function outlineForExport(outline, followUp) {
  const answers = followUp?.query === outline.query ? followUp.answers : {};
  const draftsBySection = new Map();
  const thesisParts = [];
  for (const { id, label, section, thesisPart } of outline.questions || []) {
    const text = answers?.[id]?.trim();
    if (section !== undefined && text !== undefined) draftsBySection.set(section, text ? { label, text } : undefined);
    if (thesisPart) thesisParts.push({ label, text: text ?? outline.sections[section]?.answer?.text ?? '' });
  }
  return {
    ...outline,
    thesisParts,
    thesisDraft: answers?.draft?.trim() ?? outline.thesisDraft,
    sourceNotes: answers?.sources?.trim() ?? outline.sourceNotes,
    sections: outline.sections.map((section, index) => draftsBySection.has(index)
      ? { ...section, answer: draftsBySection.get(index) } : section),
  };
}
