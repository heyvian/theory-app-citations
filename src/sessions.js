export const courseSessions = [
  '01 · Foundational Treatises',
  '02 · Mathematics & Plasticity',
  '03 · Modernism',
  '04 · Cybernetics and the Japanese Metabolists',
  '05 · ISMs in Architecture',
  '06 · Rupture and Deconstruction',
  '07 · Adjacent Discourses',
  '08 · Visionary Digital Intensities',
  '09 · Post Critical Turn',
  '10 · Parametricism and Tectonism',
];

const normal = value => value.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const byTitle = new Map(courseSessions.map(label => [normal(label.split(' · ')[1]), label]));

export function courseSessionLabel(value) {
  const label = String(value ?? '').trim();
  const number = label.match(/^(?:session\s+)?(\d{1,2})(?=$|[\s·:–-])/i);
  return (number && courseSessions[Number(number[1]) - 1]) || byTitle.get(normal(label)) || label;
}
