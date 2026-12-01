import { createCipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('..', import.meta.url));
const [source, keyFile] = process.argv.slice(2);
if (!source || !keyFile) {
  throw new Error('Usage: node scripts/seal-course-library.mjs <private index directory> <key file outside the repo>');
}
const keyPath = resolve(keyFile);
const relativeKey = relative(root, keyPath);
if (!isAbsolute(relativeKey) && !relativeKey.startsWith('../')) {
  throw new Error('Keep the unlock key file outside the repository.');
}

let token;
try {
  token = (await readFile(keyPath, 'utf8')).trim();
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  token = randomBytes(32).toString('base64url');
  await writeFile(keyPath, token + '\n', { flag: 'wx', mode: 0o600 });
}
if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Expected a 256-bit base64url key.');

const destination = join(root, 'public', 'course');
await mkdir(destination, { recursive: true });
for (const asset of ['catalog', 'semantic-index']) {
  const plaintext = gzipSync(await readFile(join(source, asset + '.json')));
  const iv = randomBytes(12);
  const filename = asset + '.enc';
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(token, 'base64url'), iv);
  cipher.setAAD(Buffer.from('Margin course library v1/' + filename));
  const bytes = Buffer.concat([iv, cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  await writeFile(join(destination, filename), bytes);
}
console.log('Built encrypted course catalog and semantic index.');
