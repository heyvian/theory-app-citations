const courseEditions = new Map([
  ['Benjamin Work of Art.pdf', { publicationPages: '217–251', numberedSections: true }],
  ['Greenberg Avantgarde and Kitsch.pdf', { publicationPages: '5–22' }],
  ['Lynn-MultiplicitousInorganicBodies-1992.pdf', { container: 'Assemblage', issueDate: 'December 1992' }],
  ['The Moment of Complexity - Chapter 1.pdf', { publicationPages: '19–46', firstPdfPage: '1', firstPrintPage: '18', pagesPerSheet: '2' }],
  ['The Moment of Complexity - Chapter 2.pdf', { publicationPages: '47–72', firstPdfPage: '1', firstPrintPage: '46', pagesPerSheet: '2' }],
  ['Picon - 2004 - Architecture and the virtual towards a new materiality(2).pdf', { publicationPages: '114–121' }],
  ['Kohler_digital materiality.pdf', {
    year: '2008', place: 'Baden', publisher: 'Lars Müller Publishers',
    url: 'https://www.lars-mueller-publishers.com/digital-materiality-architecture',
  }],
  ['De Landa_The Case of Modeling Software.pdf', {
    kind: 'chapter', container: 'Verb Processing: Architecture Boogazine', editors: 'Jaime Salazar',
    year: '2001', place: 'Barcelona', publisher: 'Actar', publicationPages: '131–143',
  }],
]);

export function courseEdition(fileName) {
  return courseEditions.get(fileName);
}

export function identifyEdition(fileName, pages) {
  if (!/^10\.4159[_ /]9780674982758-005(?:\s*\(\d+\))?\.pdf$/i.test(fileName)) return;
  const opening = pages.find(page => page.lines.map(line => line.text).join(' ').includes('Someone asked me shortly after I graduated'));
  return {
    kind: 'chapter', title: 'Four Walls and a Roof', authors: 'Reinier de Graaf',
    container: 'Four Walls and a Roof: The Complex Nature of a Simple Profession',
    year: '2017', place: 'Cambridge, MA', publisher: 'Harvard University Press', publicationPages: '15–18',
    doi: '10.4159/9780674982758-005',
    ...(opening && { firstPdfPage: String(opening.number), firstPrintPage: '15' }),
    provenance: 'Identified from the DOI and the publisher’s chapter record.',
  };
}
