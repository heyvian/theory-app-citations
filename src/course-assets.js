export async function fetchCourseAsset(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error('The course library returned HTTP ' + response.status + '.');
  return response.json();
}
