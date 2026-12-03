import { BorderStyle, Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { citationFormats, citationText } from './citations.js';
import { evidenceLocator, passageBounds } from './page-locator.js';

const sectionFields = [
  ['Why this question matters', 'The tension or problem I want to explain'],
  ['The position I will defend', 'An objection I need to address'],
  ['What I will observe or compare', 'How I will tell whether the design meets my criteria'],
  ['The two design moves I will compare', 'What each option would change'],
  ['What would make me revise the claim', 'What I now understand differently'],
];

const runs = (value, options = {}) =>
  value.split('\n').map((line, index) => new TextRun({ text: line, break: index ? 1 : 0, ...options }));

const text = (value, options) => new Paragraph({ spacing: { after: 100 }, children: runs(value, options) });

const heading = (value, level = HeadingLevel.HEADING_1) =>
  new Paragraph({ text: value, heading: level, keepNext: true, spacing: { before: 240, after: 100 } });

function field(label, value) {
  return [
    new Paragraph({ keepNext: true, spacing: { before: 120, after: 50 }, children: [new TextRun({ text: label, bold: true, color: '4F3D62' })] }),
    new Paragraph({
      spacing: { after: 130 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D9CDE7' } },
      children: value ? runs(value) : runs('[Write here]', { italics: true, color: '6A6871' }),
    }),
  ];
}

export async function createWorksheet(outline, answers, readings) {
  const sourceById = new Map(readings.map(reading => [reading.id, reading]));
  const thesisParts = outline.questions.filter(question => question.thesisPart);
  const children = [
    text('MARGIN BY DR. FIXBOI  /  ARCH 602', { color: '695084', bold: true, size: 20 }),
    heading('Design theory essay worksheet', HeadingLevel.TITLE),
    text('Fill in the spaces with your own ideas. Use the reading suggestions to decide what supports or challenges your argument.'),
    ...field('Research question or working idea', outline.query),
    heading('Build your thesis'),
    ...thesisParts.flatMap(part => field(part.label, answers[part.id]?.trim())),
    text('Connect your claim to its reason. Name the conditions where it holds and say how it would change a design decision.'),
    ...field('My thesis in one or two sentences', answers.draft?.trim() ?? outline.thesisDraft),
    ...field('Reading notes and citations', answers.sources?.trim() ?? outline.sourceNotes),
  ];

  for (const [index, section] of outline.sections.entries()) {
    const question = outline.questions.find(item => item.section === index);
    const answer = (question && answers[question.id]?.trim()) ?? section.answer?.text;
    children.push(heading((index + 1) + '. ' + section.title), text(section.range, { color: '695E74' }), text(section.prompt));
    if (answer) children.push(...field(question?.label || section.answer.label, answer));
    for (const prompt of sectionFields[index] || []) children.push(...field(prompt));
    if (index < 1 || index > 3) continue;
    const sources = section.evidence.flatMap(item => {
      const reading = sourceById.get(item.readingId);
      const page = reading?.pages.find(page => page.number === item.page);
      if (!reading || !page) return [];
      const locator = evidenceLocator(reading, page, passageBounds(page, item.start, item.end), item);
      const note = citationText(citationFormats(reading.meta, locator)[0]);
      return [text(note, { size: 21 }), ...(item.anchor ? [text(item.use, { size: 21, color: '58486B' })] : [])];
    });
    if (sources.length) children.push(heading('Passages to consider', HeadingLevel.HEADING_2), ...sources);
    children.push(...field('Passage I plan to cite and what it does in this section'));
  }
  return Packer.toBlob(new Document({
    title: 'ARCH 602 Design Theory Essay Worksheet',
    creator: 'Margin by Dr. Fixboi',
    styles: { default: { document: { run: { font: 'Aptos', size: 23, color: '28252B' } } } },
    sections: [{ children }],
  }));
}
