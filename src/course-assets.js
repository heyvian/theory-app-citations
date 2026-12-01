export async function fetchCourseAsset(url, key) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('The course library returned HTTP ' + response.status + '.');
  if (!key) return response.json();

  const bytes = new Uint8Array(await response.arrayBuffer());
  const assetName = new URL(url, globalThis.location.href).pathname.split('/').at(-1);
  const additionalData = new TextEncoder().encode('Margin course library v1/' + assetName);
  const plaintext = await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData,
  }, key, bytes.subarray(12));
  const stream = new Blob([plaintext]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}
