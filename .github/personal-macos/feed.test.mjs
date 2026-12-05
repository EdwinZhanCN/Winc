import assert from 'node:assert/strict';
import { createPublicKey, randomBytes, verify } from 'node:crypto';
import { test } from 'node:test';
import { makeFeed, publicKey, versionOf } from './feed.mjs';

test('signed feed pins a build and signs the exact disk image and feed bytes', () => {
  const seed = randomBytes(32).toString('base64');
  const expectedKey = publicKey(seed);
  const dmg = Buffer.from('test image only');
  const feed = makeFeed({ run: '104', dmg, seed, expectedKey });
  assert.match(feed, /EdwinZhanCN\/Winc\/releases\/download\/personal-macos-104\//);
  assert.match(feed, /<sparkle:version>1\.1\.4<\/sparkle:version>/);
  const key = createPublicKey({
    key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(expectedKey, 'base64')]),
    format: 'der', type: 'spki',
  });
  const imageSig = Buffer.from(feed.match(/sparkle:edSignature="([^"]+)"/)[1], 'base64');
  assert(verify(null, dmg, key, imageSig));
  assert(!verify(null, Buffer.from('changed image'), key, imageSig));
  const [_, sig, length] = feed.match(/edSignature: ([^\n]+)\nlength: ([0-9]+)/);
  const data = Buffer.from(feed).subarray(0, Number(length));
  assert.equal(data.toString(), feed.split('<!-- sparkle-signatures:')[0]);
  assert(verify(null, data, key, Buffer.from(sig, 'base64')));
  assert(!verify(null, Buffer.from(data.toString().replace('Apple silicon', 'other')), key, Buffer.from(sig, 'base64')));
  assert.throws(() => makeFeed({ run: '104', dmg, seed, expectedKey: publicKey(randomBytes(32).toString('base64')) }), /does not match/);
});

test('numeric bundle versions are increasing and build IDs cannot escape a URL', () => {
  assert.deepEqual(['99', '100', '9999', '10000'].map(versionOf), ['1.0.99', '1.1.0', '1.99.99', '2.0.0']);
  for (const bad of ['0', '1.0', '00', '../1', '1\n', '100000000']) assert.throws(() => versionOf(bad));
});
