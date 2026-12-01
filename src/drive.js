const driveId = /^[\w-]{15,100}$/;
const citationFields = new Set([
  'title', 'authors', 'translators', 'kind', 'container', 'editors', 'year', 'publisher',
  'place', 'volume', 'issue', 'publicationPages', 'edition', 'shortTitle', 'apaTitle', 'doi', 'url',
  'session', 'firstPdfPage', 'firstPrintPage', 'pagesPerSheet', 'provenance',
]);

export async function readDriveList(file) {
  if (file.size > 1_000_000) throw new Error('The Drive reading list is too large.');
  const data = JSON.parse(await file.text());
  if (data.format !== 'margin-drive-readings-v1' || !Array.isArray(data.readings) || !data.readings.length || data.readings.length > 500) {
    throw new Error('Choose a Margin Drive reading list.');
  }
  const readings = data.readings.map(entry => {
    if (typeof entry?.name !== 'string' || !/\.pdf$/i.test(entry.name) || typeof entry.id !== 'string' || !driveId.test(entry.id)) {
      throw new Error('The list includes an invalid Drive PDF reference.');
    }
    const metadata = Object.fromEntries(Object.entries(entry.metadata || {})
      .filter(([field, value]) => citationFields.has(field) && typeof value === 'string' && value.length <= 1000));
    if (metadata.kind && !['book', 'chapter', 'article'].includes(metadata.kind)) delete metadata.kind;
    return { id: entry.id, name: entry.name.slice(0, 250), metadata };
  });
  return [...new Map(readings.map(reading => [reading.id, reading])).values()];
}

export async function downloadDrivePdf(entry) {
  const url = new URL('https://drive.usercontent.google.com/download');
  url.search = new URLSearchParams({ id: entry.id, export: 'download', confirm: 't' });
  const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error('Drive returned HTTP ' + response.status);
  const blob = await response.blob();
  if (!(await blob.slice(0, 5).text()).startsWith('%PDF-')) throw new Error('Drive did not return a PDF for this link');
  return new File([blob], entry.name, { type: 'application/pdf' });
}
