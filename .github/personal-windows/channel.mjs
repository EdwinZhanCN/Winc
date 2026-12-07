import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const feedName = 'appcast-windows.xml';
export const setup = 'Winc-personal-windows-x64-setup.exe';
export const msi = 'Winc-personal-windows-x64.msi';
const releases = 'https://github.com/EdwinZhanCN/Winc/releases';
const ns = 'http://www.andymatuschak.org/xml-namespaces/sparkle';
const marker = '<!-- sparkle-signatures:';

function decode32(text) {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(text ?? '')) throw Error('invalid Windows update key');
  const bytes = Buffer.from(text, 'base64');
  if (bytes.toString('base64') !== text) throw Error('noncanonical Windows update key');
  return bytes;
}
function seedKey(seed) {
  return createPrivateKey({
    key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), decode32(seed)]),
    format: 'der', type: 'pkcs8',
  });
}
function keyFromPublic(pub) {
  return createPublicKey({
    key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), decode32(pub)]),
    format: 'der', type: 'spki',
  });
}
export function publicOf(seed) {
  return createPublicKey(seedKey(seed)).export({ type: 'spki', format: 'der' })
    .subarray(-32).toString('base64');
}
export function tagOf(version) {
  if (!/^(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})$/.test(version ?? '')) {
    throw Error('expected stable Windows version');
  }
  const [maj, min, patch] = version.split('.').map(Number);
  if (maj > 255 || min > 255 || patch > 65535) throw Error('version cannot fit MSI');
  return 'personal-windows-' + version;
}

function render(version, packages, signOrVerify) {
  const tag = tagOf(version);
  const items = [[setup, 'nsis'], [msi, 'msi']].map(([name, kind]) => {
    const data = packages[name];
    if (!data?.length) throw Error('empty installer: ' + name);
    return `    <item>
      <title>Winc Personal ${version}</title>
      <sparkle:version>${version}</sparkle:version>
      <sparkle:shortVersionString>${version}</sparkle:shortVersionString>
      <enclosure url="${releases}/download/${tag}/${name}" length="${data.length}" type="application/octet-stream" sparkle:os="windows" arch="x86_64" installer="${kind}" sparkle:edSignature="${signOrVerify(data, name)}"/>
    </item>
`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:sparkle="${ns}">
  <channel>
    <title>Winc Personal Windows x64</title>
${items.join('')}  </channel>
</rss>
`;
}
export function createFeed({ version, packages, seed, pub }) {
  if (publicOf(seed) !== pub) throw Error('wrong Windows signing key');
  const key = seedKey(seed);
  const xml = render(version, packages, data => sign(null, data, key).toString('base64'));
  const bytes = Buffer.from(xml);
  return `${xml}${marker}
edSignature: ${sign(null, bytes, key).toString('base64')}
length: ${bytes.length}
-->
`;
}
export function verifyFeed({ version, packages, feed, pub }) {
  const key = keyFromPublic(pub);
  const idx = feed.lastIndexOf(marker);
  if (idx < 0) throw Error('feed has no signature');
  const xml = feed.slice(0, idx);
  const tail = /^<!-- sparkle-signatures:\nedSignature: ([A-Za-z0-9+/]{86}==)\nlength: (\d+)\n-->\n$/.exec(feed.slice(idx));
  if (!tail || Number(tail[2]) !== Buffer.byteLength(xml)
      || !verify(null, Buffer.from(xml), key, Buffer.from(tail[1], 'base64'))) {
    throw Error('bad feed signature');
  }
  const signatures = [...xml.matchAll(/sparkle:edSignature="([A-Za-z0-9+/]{86}==)"/g)].map(x => x[1]);
  if (signatures.length !== 2) throw Error('expected NSIS and MSI signatures');
  const expected = render(version, packages, (data, name) => {
    const sig = signatures.shift();
    if (!verify(null, data, key, Buffer.from(sig, 'base64'))) throw Error('bad signature for ' + name);
    return sig;
  });
  if (expected !== xml) throw Error('feed package metadata mismatch');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, dir, version] = process.argv.slice(2);
  tagOf(version);
  const pub = process.env.WINC_WINDOWS_PUBLIC_KEY;
  const packages = Object.fromEntries([setup, msi].map(name => [name, readFileSync(join(dir, basename(name)))]));
  const output = join(dir, feedName);
  if (command === 'sign') {
    const feed = createFeed({ version, packages, pub, seed: process.env.WINC_WINDOWS_PRIVATE_KEY });
    verifyFeed({ version, packages, pub, feed });
    writeFileSync(output, feed, { flag: 'wx' });
  } else if (command === 'verify') {
    verifyFeed({ version, packages, pub, feed: readFileSync(output, 'utf8') });
  } else throw Error('expected sign or verify');
}
