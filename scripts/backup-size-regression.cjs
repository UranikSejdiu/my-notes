// Photo downscaling, backup size warnings and the oversized-export message.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const MB = 1024 * 1024;

function loadImageResize(root, manipulator, deleted) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, 'src/lib/imageResize.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mocks = {
    'expo-image-manipulator': { ImageManipulator: manipulator, SaveFormat: { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' } },
    'expo-file-system': { File: class { constructor(uri) { this.uri = uri; } delete() { deleted.push(this.uri); } } },
  };
  const module = { exports: {} };
  // Same realm as the assertions, so results compare structurally.
  vm.runInThisContext(`(function(require,module,exports){${code}
})`, { filename: 'imageResize.ts' })(id => {
    if (!(id in mocks)) throw new Error('Unexpected dependency ' + id);
    return mocks[id];
  }, module, module.exports);
  return module.exports;
}

/** A stand-in for the native module that records every call. */
function fakeManipulator({ decoded = [4032, 3024], fail = false } = {}) {
  const log = { manipulated: [], resized: [], saved: [], released: 0, renders: 0 };
  const manipulator = {
    manipulate(uri) {
      log.manipulated.push(uri);
      let size = [...decoded];
      const context = {
        resize(target) {
          log.resized.push(target);
          const [width, height] = size;
          size = target.width ? [target.width, Math.round(height * target.width / width)] : [Math.round(width * target.height / height), target.height];
          return context;
        },
        async renderAsync() {
          log.renders++;
          if (fail) throw new Error('Decoder unavailable');
          const [width, height] = size;
          return { width, height, release() { log.released++; }, async saveAsync(options) { log.saved.push({ options, width, height }); return { uri: 'file:///cache/manipulated.jpg', width, height }; } };
        },
        release() { log.released++; },
      };
      return context;
    },
  };
  return { manipulator, log };
}

module.exports = async function checkBackupSize(root, { load, notes, db, backup }) {
  // (a) Downscale with the native module stubbed.
  {
    const deleted = [];
    const { manipulator, log } = fakeManipulator();
    const resize = loadImageResize(root, manipulator, deleted);
    assert.deepEqual(resize.downscaleSize(4032, 3024), { width: 2048 });
    assert.deepEqual(resize.downscaleSize(3024, 4032), { height: 2048 });
    assert.equal(resize.downscaleSize(2048, 1536), null, 'Images that already fit are not enlarged or resized');
    assert.equal(resize.downscaleSize(undefined, 100), null);
    assert.equal(resize.jpegName('IMG_1.heic'), 'IMG_1.jpg');
    const day = new Date(2026, 11, 3, 14, 2);
    assert.equal(resize.jpegName(null, day), 'Photo 2026-12-03.jpg');
    assert.equal(resize.jpegName('68', day), 'Photo 2026-12-03.jpg', 'Photo picker media IDs get a dated name');
    assert.equal(resize.jpegName('68.jpg', day), 'Photo 2026-12-03.jpg');
    assert.equal(resize.jpegName('802b0c30-a8ab-44e0-b420-d66258f46bfb.jpeg', day), 'Photo 2026-12-03.jpg', 'Camera cache names get a dated name');
    assert.equal(resize.jpegName('Receipt 2024', day), 'Receipt 2024.jpg', 'Readable names are kept');
    assert.equal(resize.pickedName('1000000033.gif', 'image/gif', day), 'Photo 2026-12-03.gif');
    assert.equal(resize.pickedName(null, 'image/gif', day), 'Photo 2026-12-03.gif');
    assert.equal(resize.pickedName('party.gif', 'image/gif', day), 'party.gif');
    const prepared = await resize.prepareImageForAttachment({ uri: 'file:///cache/picked.heic', width: 4032, height: 3024, fileName: 'IMG_1.heic', mimeType: 'image/heic' });
    assert.deepEqual(log.manipulated, ['file:///cache/picked.heic']);
    assert.deepEqual(log.resized, [{ width: 2048 }]);
    assert.deepEqual(log.saved, [{ options: { format: 'jpeg', compress: 0.8 }, width: 2048, height: 1536 }], 'Saved once as a 2048 px JPEG');
    assert.equal(log.released, 2, 'Native image and context are released');
    assert.equal(prepared.uri, 'file:///cache/manipulated.jpg');
    assert.equal(prepared.name, 'IMG_1.jpg');
    assert.equal(prepared.mimeType, 'image/jpeg');
    prepared.cleanup();
    assert.deepEqual(deleted, ['file:///cache/manipulated.jpg']);

    const small = fakeManipulator({ decoded: [1200, 900] });
    const reencoded = await loadImageResize(root, small.manipulator, []).prepareImageForAttachment({ uri: 'file:///cache/small.png', width: 1200, height: 900, fileName: 'Screen.png', mimeType: 'image/png' });
    assert.deepEqual(small.log.resized, [], 'A small image is re-encoded without resizing');
    assert.equal(reencoded.mimeType, 'image/jpeg');
    assert.equal(reencoded.name, 'Screen.jpg');

    const unknown = fakeManipulator({ decoded: [1000, 6000] });
    await loadImageResize(root, unknown.manipulator, []).prepareImageForAttachment({ uri: 'file:///cache/tall.jpg' });
    assert.deepEqual(unknown.log.resized, [{ height: 2048 }], 'Missing picker dimensions are read from the decoded image');
    assert.equal(unknown.log.saved[0].height, 2048);
    assert.equal(unknown.log.released, 3);

    const gif = fakeManipulator();
    const animated = await loadImageResize(root, gif.manipulator, []).prepareImageForAttachment({ uri: 'file:///cache/a.gif', width: 4000, height: 4000, fileName: 'a.gif', mimeType: 'image/gif' });
    assert.deepEqual(gif.log.manipulated, [], 'GIFs keep their animation');
    assert.deepEqual([animated.uri, animated.mimeType], ['file:///cache/a.gif', 'image/gif']);

    const broken = fakeManipulator({ fail: true });
    const fallback = await loadImageResize(root, broken.manipulator, []).prepareImageForAttachment({ uri: 'file:///cache/odd.jpg', width: 5000, height: 4000, fileName: 'odd.jpg', mimeType: 'image/jpeg' });
    assert.deepEqual([fallback.uri, fallback.name, fallback.mimeType], ['file:///cache/odd.jpg', 'odd.jpg', 'image/jpeg'], 'Unprocessable images are stored as picked');
    assert.equal(broken.log.released, 1);
  }

  // (b) Warning thresholds.
  const size = load(path.join(root, 'src/lib/backupSize.ts'));
  assert.equal(size.MAX_BACKUP_BYTES, 50 * MB);
  assert.equal(size.backupSizeStatus(0), 'ok');
  assert.equal(size.backupSizeStatus(40 * MB), 'ok');
  assert.equal(size.backupSizeStatus(40 * MB + 1), 'near');
  assert.equal(size.backupSizeStatus(50 * MB), 'near', 'Exactly 50 MB still exports');
  assert.equal(size.backupSizeStatus(50 * MB + 1), 'over');
  assert.equal(size.formatMegabytes(1.25 * MB), '1.3 MB');
  assert.equal(size.formatMegabytes(40 * 1024), '40 KB', 'Small backups are shown in KB, never 0.0 MB');
  assert.equal(size.formatMegabytes(0), '1 KB');
  assert.equal(size.formatMegabytes(42.4 * MB), '42 MB');
  assert.equal(size.backupSizeMessage(12 * MB).text, 'Estimated backup size: 12 MB of 50 MB.');
  assert.match(size.backupSizeMessage(45 * MB).text, /close to the backup limit/);
  assert.match(size.backupSizeMessage(55 * MB).text, /export will not work.*Remove attachments/);
  assert.equal(size.attachmentSizeWarning(10 * MB, 20 * MB), null);
  assert.match(size.attachmentSizeWarning(39 * MB, 41 * MB), /close to the 50 MB limit/);
  assert.equal(size.attachmentSizeWarning(41 * MB, 42 * MB), null, 'The near warning is shown once, when crossing into it');
  assert.match(size.attachmentSizeWarning(49 * MB, 51 * MB), /over the 50 MB limit/);
  assert.match(size.attachmentSizeWarning(51 * MB, 52 * MB), /over the 50 MB limit/, 'Every add past the limit warns');
  const a = { base64: 'a'.repeat(1000) }, b = { base64: 'b'.repeat(500) };
  assert.equal(size.pendingAttachmentBytes([a], [a]), 0);
  assert.equal(size.pendingAttachmentBytes([a, b], [a]), 700);
  assert.equal(size.pendingAttachmentBytes([], [a]), -1200);

  // (c) The estimate tracks a real export, and an oversized export explains itself.
  const actual = async () => JSON.stringify(await backup.buildBackupEnvelope()).length;
  const close = async label => {
    const estimate = await backup.estimateBackupBytes(), real = await actual();
    assert.ok(Math.abs(estimate - real) <= real * 0.03 + 4096, `${label}: estimate ${estimate} should be near ${real}`);
  };
  await close('Current data');
  const photo = n => ({ id: `big-${n}`, name: `Photo ${n}.jpg`, mimeType: 'image/jpeg', kind: 'image', base64: Buffer.alloc(Math.floor(3.4 * MB), n).toString('base64') });
  const created = [];
  const before = await backup.estimateBackupBytes();
  for (let index = 0; index < 4; index++) {
    created.push((await notes.createNote({ title: `Photo album ${index}`, content: '<p>Trip</p>', is_pinned: false, attachments: [0, 1, 2].map(n => photo(index * 3 + n)) })).id);
    if (index === 1) await close('Photo-heavy data');
  }
  const estimate = await backup.estimateBackupBytes();
  assert.ok(estimate > before + 48 * MB, 'Attachments dominate the estimate');
  assert.equal(size.backupSizeStatus(estimate), 'over', 'Settings warns before the user tries to export');
  const tooLarge = error => {
    assert.equal(error.name, 'BackupTooLargeError');
    assert.match(error.message, /too large to export/);
    assert.match(error.message, /limit is 50 MB/);
    assert.match(error.message, /Attachments take up \d+ MB/);
    assert.match(error.message, /Remove attachments you no longer need/);
    assert.doesNotMatch(error.message, /Backup exceeds 50 MB/, 'Not the generic import validator message');
    return true;
  };
  await assert.rejects(backup.exportBackup(), tooLarge);
  await assert.rejects(backup.exportBackupToFile(), tooLarge);
  for (const id of created.slice(1)) await notes.deleteNote(id);
  await notes.updateNote(created[0], { attachments: [] });
  await notes.deleteNote(created[0]);
  assert.equal((await db.query("SELECT id FROM notes WHERE title LIKE 'Photo album %'")).length, 0);
  assert.ok(await backup.estimateBackupBytes() <= before + 64, 'Removing attachments brings the estimate back down');
  await backup.buildBackupEnvelope();
  console.log('Passed backup size: 2048 px JPEG downscale, warning thresholds, accurate estimate and a clear oversized-export message.');
};
