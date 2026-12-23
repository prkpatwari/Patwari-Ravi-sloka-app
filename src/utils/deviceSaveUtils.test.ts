import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTelegramShareUrl,
  buildWhatsAppShareUrl,
  formatDeviceSaveMessage,
  getFileExtensionForPicker,
  resolveAudioMimeType,
  sanitizeDeviceFilename,
} from './deviceSaveUtils';

test('sanitizeDeviceFilename strips unsafe path characters and preserves valid names', () => {
  assert.equal(
    sanitizeDeviceFilename('Sri Rudram: Anuvaka 1/2?.wav'),
    'Sri Rudram Anuvaka 1 2.wav'
  );
  assert.equal(sanitizeDeviceFilename('   '), 'sloka-audio.wav');
  assert.equal(sanitizeDeviceFilename('Om Namah Shivaya.mp3'), 'Om Namah Shivaya.mp3');
});

test('getFileExtensionForPicker prefers filename extension and falls back to mime type', () => {
  assert.equal(getFileExtensionForPicker('chant.MP3', 'audio/wav'), 'mp3');
  assert.equal(getFileExtensionForPicker('chant', 'audio/mpeg'), 'mp3');
  assert.equal(getFileExtensionForPicker('chant', 'audio/mp4'), 'm4a');
  assert.equal(getFileExtensionForPicker('chant', ''), 'wav');
});

test('formatDeviceSaveMessage accurately describes where the file was saved', () => {
  assert.match(
    formatDeviceSaveMessage({
      status: 'saved',
      method: 'directory',
      target: 'music',
      fileName: 'om.mp3',
      folderLabel: 'Music',
    }),
    /directly to your "Music" folder/i
  );

  assert.match(
    formatDeviceSaveMessage({
      status: 'downloaded',
      method: 'anchor',
      target: 'downloads',
      fileName: 'clip.wav',
      folderLabel: 'Downloads',
    }),
    /Downloads folder/i
  );

  assert.match(
    formatDeviceSaveMessage({
      status: 'downloaded',
      method: 'anchor',
      target: 'music',
      fileName: 'om.mp3',
      folderLabel: 'Downloads',
    }),
    /Move it to Music/i
  );
});

test('resolveAudioMimeType and WhatsApp/Telegram share URLs format cleanly', () => {
  assert.equal(resolveAudioMimeType('rudram.mp3', ''), 'audio/mpeg');
  assert.equal(resolveAudioMimeType('clip.wav', 'application/octet-stream'), 'audio/wav');
  assert.equal(resolveAudioMimeType('song.m4a', 'audio/mp4'), 'audio/mp4');

  const wa = buildWhatsAppShareUrl('Om Namah Shivaya', 'om.mp3');
  assert.ok(wa.startsWith('https://wa.me/?text='));
  assert.ok(wa.includes(encodeURIComponent('Om Namah Shivaya')));

  const tg = buildTelegramShareUrl('Sri Rudram', 'rudram.wav');
  assert.ok(tg.startsWith('https://t.me/share/url?text='));
  assert.ok(tg.includes(encodeURIComponent('Sri Rudram')));
});
