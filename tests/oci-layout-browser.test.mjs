import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto, createHash } from 'node:crypto';
import { inspectOciFiles } from '../src/content/oci-layout-browser.js';

globalThis.crypto ??= webcrypto;
const encode = value => Buffer.from(JSON.stringify(value));
function fixture() {
  const files = [];
  function add(path, bytes) {
    files.push({name: path.split('/').at(-1), webkitRelativePath: 'layout/' + path,
      size: bytes.length, arrayBuffer: async () => Uint8Array.from(bytes).buffer});
  }
  function blob(value, mediaType) {
    const bytes = encode(value);
    const hash = createHash('sha256').update(bytes).digest('hex');
    add('blobs/sha256/' + hash, bytes);
    return {digest: 'sha256:' + hash, size: bytes.length, mediaType};
  }
  const empty = 'application/vnd.oci.empty.v1+json';
  const manifestType = 'application/vnd.oci.image.manifest.v1+json';
  const config = blob({}, empty);
  const payload = blob({test: true}, 'application/vnd.ragbaz.test.v1+json');
  const base = blob({schemaVersion: 2, mediaType: manifestType, config, layers: [payload]}, manifestType);
  const child = blob({schemaVersion: 2, mediaType: manifestType, config, layers: [], subject: base}, manifestType);
  add('oci-layout', encode({imageLayoutVersion: '1.0.0'}));
  add('index.json', encode({schemaVersion: 2, manifests: [base, child]}));
  return {files, base, child};
}
test('browser inspector verifies independent local OCI digests and referrers', async () => {
  const {files, base, child} = fixture();
  const report = await inspectOciFiles(files);
  assert.equal(report.artifacts.length, 2);
  assert.equal(report.artifacts[0].digest, base.digest);
  assert.deepEqual(report.artifacts[0].referrers, [child.digest]);
  assert.equal(report.artifacts[1].subjectStatus, 'verified-local-association');
  assert.equal(report.artifacts[0].publication, 'not-authorized');
});
test('browser inspector rejects modified OCI payload', async () => {
  const {files} = fixture();
  const payload = files.find(x => x.webkitRelativePath.includes('/blobs/') && x.size > 2);
  payload.arrayBuffer = async () => Uint8Array.of(1, 2, 3).buffer;
  await assert.rejects(inspectOciFiles(files), /mismatch/);
});
test('browser inspector rejects duplicate layout paths', async () => {
  const {files} = fixture();
  await assert.rejects(inspectOciFiles([...files, files[0]]), /Duplicate/);
});

test('browser inspector rejects layouts exceeding aggregate byte budget', async () => {
  const {files} = fixture();
  const oversized = {
    name: 'padding', webkitRelativePath: 'layout/padding',
    size: 256 * 1024 * 1024,
    arrayBuffer: async () => { throw new Error('must not read oversized blob'); }
  };
  await assert.rejects(inspectOciFiles([...files, oversized]), /Oversized|budget/);
});
test('browser inspector rejects malformed OCI descriptor sizes', async () => {
  const {files} = fixture();
  const index = files.find(x => x.name === 'index.json');
  const original = JSON.parse(Buffer.from(await index.arrayBuffer()).toString());
  original.manifests[0].size = -1;
  const bytes = encode(original);
  index.size = bytes.length;
  index.arrayBuffer = async () => Uint8Array.from(bytes).buffer;
  await assert.rejects(inspectOciFiles(files), /descriptor/);
});

test('directory picker paths may contain a folder named oci-layout', async () => {
  const {files} = fixture();
  for (const file of files) file.webkitRelativePath = 'oci-layout/' + file.webkitRelativePath.slice('layout/'.length);
  const report = await inspectOciFiles(files);
  assert.equal(report.artifacts.length, 2);
});
test('browser inspector refuses missing referenced OCI blob', async () => {
  const {files} = fixture();
  const missing = files.filter(x => !x.webkitRelativePath.endsWith('/blobs/sha256/' + '0'.repeat(64)));
  const blobIndex = missing.findIndex(x => x.webkitRelativePath.includes('/blobs/') && x.size > 2);
  missing.splice(blobIndex, 1);
  await assert.rejects(inspectOciFiles(missing), /Missing|mismatch/);
});

test('browser inspector rejects unsupported manifest descriptor media type', async () => {
  const {files} = fixture();
  const index = files.find(x => x.name === 'index.json');
  const data = JSON.parse(Buffer.from(await index.arrayBuffer()).toString());
  data.manifests[0].mediaType = 'application/vnd.oci.image.index.v1+json';
  const bytes = encode(data);
  index.size = bytes.length;
  index.arrayBuffer = async () => Uint8Array.from(bytes).buffer;
  await assert.rejects(inspectOciFiles(files), /media type/);
});

test('browser inspector rejects duplicate manifest descriptors even with cached blobs', async () => {
  const {files} = fixture();
  const index = files.find(x => x.name === 'index.json');
  const data = JSON.parse(Buffer.from(await index.arrayBuffer()).toString());
  data.manifests.push({...data.manifests[0]});
  const bytes = encode(data);
  index.size = bytes.length;
  index.arrayBuffer = async () => Uint8Array.from(bytes).buffer;
  await assert.rejects(inspectOciFiles(files), /Duplicate OCI manifest digest/);
});

test('browser inspector rejects an empty OCI index', async () => {
  const {files} = fixture();
  const index = files.find(x => x.name === 'index.json');
  const bytes = encode({schemaVersion: 2, manifests: []});
  index.size = bytes.length;
  index.arrayBuffer = async () => Uint8Array.from(bytes).buffer;
  await assert.rejects(inspectOciFiles(files), /no manifests/);
});
test('browser inspector rejects an unsupported OCI config type', async () => {
  const {files} = fixture();
  const index = files.find(x => x.name === 'index.json');
  const data = JSON.parse(Buffer.from(await index.arrayBuffer()).toString());
  const first = data.manifests[0];
  const manifestFile = files.find(x => x.webkitRelativePath.endsWith(first.digest.slice(7)));
  const manifest = JSON.parse(Buffer.from(await manifestFile.arrayBuffer()).toString());
  manifest.config.mediaType = 'application/x-unexpected';
  const bytes = encode(manifest);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const oldDigest = first.digest.slice(7);
  manifestFile.webkitRelativePath = manifestFile.webkitRelativePath.replace(oldDigest, digest);
  manifestFile.name = digest;
  manifestFile.size = bytes.length;
  manifestFile.arrayBuffer = async () => Uint8Array.from(bytes).buffer;
  first.digest = 'sha256:' + digest;
  first.size = bytes.length;
  const indexBytes = encode(data);
  index.size = indexBytes.length;
  index.arrayBuffer = async () => Uint8Array.from(indexBytes).buffer;
  await assert.rejects(inspectOciFiles(files), /configuration media type/);
});
