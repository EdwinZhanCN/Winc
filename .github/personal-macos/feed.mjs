import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const packageName = 'Winc-personal-macos-arm64.dmg';
export const feedName = 'appcast-macos-arm64.xml';
const releases = 'https://github.com/EdwinZhanCN/Winc/releases';

export function versionOf(run) {
  if (!/^[1-9][0-9]{0,7}$/.test(run)) throw new Error('Invalid build number');
  const value = Number(run);
  return `${Math.floor(value / 10000) + 1}.${Math.floor(value / 100) % 100}.${value % 100}`;
}

function keyFromSeed(seedText) {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(seedText ?? '')) throw new Error('Missing or invalid signing seed');
  const seed = Buffer.from(seedText, 'base64');
  if (seed.toString('base64') !== seedText) throw new Error('Invalid signing seed');
  return createPrivateKey({
    key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]),
    format: 'der', type: 'pkcs8',
  });
}

export function publicKey(seed) {
  return createPublicKey(keyFromSeed(seed)).export({ format: 'der', type: 'spki' })
    .subarray(-32).toString('base64');
}

export function makeFeed({ run, dmg, seed, expectedKey }) {
  const version = versionOf(run);
  if (!dmg.length) throw new Error('Empty disk image');
  if (publicKey(seed) !== expectedKey) throw new Error('Signing key does not match the app public key');
  const key = keyFromSeed(seed);
  const verifyKey = createPublicKey(key);
  const signature = data => {
    const sig = sign(null, data, key);
    if (!verify(null, data, verifyKey, sig)) throw new Error('Invalid generated signature');
    return sig.toString('base64');
  };
  const unsigned = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>Winc Personal for Apple silicon</title>
    <item>
      <title>Personal build ${run}</title>
      <sparkle:version>${version}</sparkle:version>
      <sparkle:shortVersionString>Personal build ${run}</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>11.0</sparkle:minimumSystemVersion>
      <enclosure url="${releases}/download/personal-macos-${run}/${packageName}" length="${dmg.length}" type="application/octet-stream" sparkle:os="macos" sparkle:edSignature="${signature(dmg)}"/>
    </item>
  </channel>
</rss>
`;
  const bytes = Buffer.from(unsigned);
  return `${unsigned}<!-- sparkle-signatures:
edSignature: ${signature(bytes)}
length: ${bytes.length}
-->
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, arg] = process.argv.slice(2);
  switch (command) {
    case 'version': console.log(versionOf(arg)); break;
    case 'public-key': console.log(publicKey(readFileSync(0, 'utf8').trim())); break;
    case 'sign': {
      const dmg = readFileSync(join(arg, packageName));
      const { GITHUB_RUN_NUMBER: run, WINC_PERSONAL_UPDATE_PRIVATE_KEY: seed,
        WINC_PERSONAL_UPDATE_PUBLIC_KEY: expectedKey } = process.env;
      writeFileSync(join(arg, feedName), makeFeed({ run, dmg, seed, expectedKey }), { flag: 'wx' });
      break;
    }
    default: throw new Error('Use version, public-key or sign');
  }
}
