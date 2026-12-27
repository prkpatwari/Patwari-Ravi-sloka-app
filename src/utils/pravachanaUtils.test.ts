import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGoogleSearchUrl,
  buildPravachanaSpeechChunks,
  formatPravachanaAsText,
  isSupportedPravachanaAudioFile,
  parsePravachanaResponse,
  resolvePravachanaAudioMime,
  sanitizePravachanaFileName,
} from './pravachanaUtils';

test('resolvePravachanaAudioMime supports common mobile and desktop audio formats', () => {
  assert.equal(resolvePravachanaAudioMime({ name: 'chant.mp3', type: 'audio/mpeg' }), 'audio/mp3');
  assert.equal(resolvePravachanaAudioMime({ name: 'rec.m4a', type: '' }), 'audio/mp4');
  assert.equal(resolvePravachanaAudioMime({ name: 'voice.wav', type: 'audio/x-wav' }), 'audio/wav');
  assert.equal(resolvePravachanaAudioMime({ name: 'note.ogg', type: '' }), 'audio/ogg');
  assert.equal(resolvePravachanaAudioMime({ name: 'doc.pdf', type: 'application/pdf' }), '');
  assert.equal(isSupportedPravachanaAudioFile({ name: 'sloka.flac' }), true);
  assert.equal(isSupportedPravachanaAudioFile({ name: 'image.png', type: 'image/png' }), false);
});

test('parsePravachanaResponse parses fenced JSON with word meanings and Telugu pravachana', () => {
  const raw = '```json\n' + JSON.stringify({
    title: 'గురు ప్రార్థన',
    summary: 'గురువు యొక్క మహిమను తెలిపే శ్లోకం.',
    originalText: 'గురుర్బ్రహ్మా గురుర్విష్ణుః',
    wordMeanings: [
      { word: 'గురుః', meaning: 'Teacher', teluguMeaning: 'జ్ఞానాన్ని ఇచ్చే గురువు' },
    ],
    teluguTranslation: 'గురువే బ్రహ్మ, గురువే విష్ణువు.',
    pravachanaDiscourse: 'ప్రియమైన శ్రోతలారా!\n\nగురువు మన జీవితానికి వెలుగునిస్తాడు.',
    keyTakeaways: ['గురువును గౌరవించాలి'],
  }) + '\n```';

  const rec = parsePravachanaResponse(raw, {
    fallbackOriginalText: 'గురుర్బ్రహ్మా గురుర్విష్ణుః',
    sources: [{ title: 'Classical ref', url: 'https://example.com' }],
    inputMode: 'text',
    sourceLabel: 'Typed text',
  });

  assert.equal(rec.title, 'గురు ప్రార్థన');
  assert.equal(rec.wordMeanings.length, 1);
  assert.equal(rec.wordMeanings[0].teluguMeaning, 'జ్ఞానాన్ని ఇచ్చే గురువు');
  assert.equal(rec.sources.length, 1);

  const txt = formatPravachanaAsText(rec);
  assert.match(txt, /పదార్థం/);
  assert.match(txt, /తెలుగు భావం/);
  assert.match(txt, /https:\/\/example\.com/);

  const chunks = buildPravachanaSpeechChunks(rec);
  assert.ok(chunks.length >= 4);
});

test('parsePravachanaResponse falls back gracefully on plain text output', () => {
  const rec = parsePravachanaResponse('భక్తులారా, ఈ శ్లోకం శాంతిని ప్రసాదిస్తుంది.', {
    fallbackOriginalText: 'ఓం శాంతిః',
    sources: [],
    inputMode: 'audio',
    sourceLabel: 'Voice note',
  });
  assert.equal(rec.pravachanaDiscourse, 'భక్తులారా, ఈ శ్లోకం శాంతిని ప్రసాదిస్తుంది.');
  assert.equal(rec.originalText, 'ఓం శాంతిః');
  assert.equal(sanitizePravachanaFileName('My:Sloka/Test?', 'wav'), 'MySlokaTest.wav');
});

test('buildGoogleSearchUrl and google-search-fallback metadata preserve search details', () => {
  const url = buildGoogleSearchUrl('గురుర్బ్రహ్మా గురుర్విష్ణుః meaning in Telugu');
  assert.match(url, /^https:\/\/www\.google\.com\/search\?q=/);

  const rec = parsePravachanaResponse(
    JSON.stringify({
      title: 'గురుర్బ్రహ్మా — తెలుగు వివరణ',
      summary: 'తెలుగు వివరణ',
      originalText: 'గురుర్బ్రహ్మా',
      wordMeanings: [],
      teluguTranslation: 'గురువే బ్రహ్మ',
      pravachanaDiscourse: 'భక్తులారా...',
      keyTakeaways: [],
    }),
    {
      fallbackOriginalText: 'గురుర్బ్రహ్మా',
      sources: [{ title: 'Google Search', url }],
      inputMode: 'text',
      sourceLabel: 'Typed Text',
      provider: 'google-search-fallback',
      notice: 'Gemini tokens are over.',
    }
  );

  assert.equal(rec.provider, 'google-search-fallback');
  assert.equal(rec.notice, 'Gemini tokens are over.');
  assert.match(formatPravachanaAsText(rec), /Google Online Search & Translation \(Fallback\)/);
});

test('@vedic-guru fields and PDF filename formatting work cleanly', () => {
  const rec = parsePravachanaResponse(
    JSON.stringify({
      title: 'గాయత్రీ మంత్రం',
      summary: 'సవితృ దేవతను ధ్యానించే మహా మంత్రం.',
      originalText: 'ॐ भूर्भुवः स्वः',
      vedicMeta: {
        script: 'దేవనాగరి',
        source: 'Rigveda',
        deity: 'Savitr',
        meter: 'Gayatri',
        svaraNote: 'స్వర చిహ్నాలతో పఠించండి.',
      },
      pronunciationGuide: 'ప్రతి పాదాన్ని స్పష్టమైన విరామంతో పఠించండి.',
      wordMeanings: [
        {
          word: 'भूर्भुवः',
          transliteration: 'bhūr-bhuvaḥ',
          meaning: 'Earth and subtle worlds',
          teluguMeaning: 'భూలోకము, భువర్లోకము',
        },
      ],
      teluguTranslation: 'లోకాలకు ప్రకాశకుడైన సవితృని ధ్యానిస్తున్నాము.',
      pravachanaDiscourse: 'భక్తులారా, ఇది పరమ పవిత్రమైన మంత్రం.',
      keyTakeaways: ['సూర్యోదయ సమయంలో జపించండి'],
    }),
    {
      fallbackOriginalText: 'ॐ भूर्भुवः स्वः',
      sources: [],
      inputMode: 'image',
      sourceLabel: 'Image: gayatri.png',
    }
  );

  assert.equal(rec.skill, 'vedic-guru');
  assert.equal(rec.vedicMeta?.meter, 'Gayatri');
  assert.equal(rec.wordMeanings[0].transliteration, 'bhūr-bhuvaḥ');
  assert.equal(sanitizePravachanaFileName('గాయత్రీ: మంత్రం?', 'pdf'), 'గాయత్రీ_మంత్రం.pdf');

  const formatted = formatPravachanaAsText(rec);
  assert.match(formatted, /@vedic-guru/);
  assert.match(formatted, /Rigveda/);
  assert.match(formatted, /bhūr-bhuvaḥ/);
  assert.match(formatted, /స్వర & ఉచ్చారణ మార్గదర్శకం/);
});
