import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFeed, verifyFeed, publicOf, setup, msi, tagOf } from './channel.mjs';

test('signs feed and both exact installers with the advertised Windows key', () => {
  const seed = Buffer.alloc(32, 1).toString('base64');
  const pub = publicOf(seed);
  const version = '0.2.719';
  const packages = { [setup]: Buffer.from('fixture exe'), [msi]: Buffer.from('fixture msi') };
  const feed = createFeed({ version, packages, seed, pub });
  assert.match(feed, /installer="nsis"/);
  assert.match(feed, /installer="msi"/);
  assert.match(feed, /arch="x86_64"/);
  verifyFeed({ version, packages, feed, pub });
  assert.throws(() => verifyFeed({ version, packages, pub, feed: feed.replace('x86_64','aarch64') }), /bad feed/);
  assert.throws(() => verifyFeed({ version, packages: { ...packages, [msi]: Buffer.from('changed') }, pub, feed }), /bad signature/);
  assert.throws(() => createFeed({ version, packages, seed, pub: publicOf(Buffer.alloc(32, 2).toString('base64')) }), /wrong Windows/);
});

test('release tag accepts only a stable MSI-compatible version', () => {
  assert.equal(tagOf('0.2.719'), 'personal-windows-0.2.719');
  for (const v of ['../1','0.2.719-rc.1','0.256.1','0.2.65536','01.2.3']) assert.throws(() => tagOf(v));
});
