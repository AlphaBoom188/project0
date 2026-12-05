const { toFile } = require('openai');
const { execFile } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

// Speech-to-text for LINE voice messages (m4a/AAC) and the LIFF mic button
// (whatever the phone's MediaRecorder produces: audio/mp4 on iOS,
// audio/webm;codecs=opus on Android).
//
// 1. Typhoon ASR (SCB 10X, Thai-first), when TYPHOON_API_KEY is set. Its hosted
//    API is OpenAI-compatible (base https://api.opentyphoon.ai/v1, model
//    "typhoon-asr-realtime"). It accepts only wav/mp3/flac/ogg/opus and rejects
//    m4a/mp4 with a 400, so anything else is first converted to 16 kHz mono WAV
//    with macOS's built-in afconvert (production self-hosts on a Mac). When that
//    isn't possible (webm from Android, a non-Mac host), Typhoon is skipped.
//    Any Typhoon failure falls through to step 2.
//    The hosted API is a free, as-is beta that collects usage data (100 req/min).
// 2. OpenAI transcription with language 'th' (accepts m4a), using the existing
//    OPENAI_API_KEY. This is the only path when Typhoon isn't configured.
//
// Returns { text, provider }. Throws only if every configured provider fails.

// Models and order: services/aiRoutes.js (voice). Typhoon's client: services/aiProviders.js.


// MIME type -> the file extension the transcription APIs expect.
const EXTENSIONS = {
  'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'm4a',
  'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
};
const baseType = (mimeType) => String(mimeType || '').split(';')[0].trim().toLowerCase();
const isSupportedAudioType = (mimeType) => baseType(mimeType) in EXTENSIONS;

// What Typhoon takes as is, and what afconvert can decode (AAC in mp4/m4a).
const TYPHOON_TYPES = new Set(['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/ogg', 'audio/flac', 'audio/opus']);
const AFCONVERT_TYPES = new Set(['audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac']);
const AFCONVERT = '/usr/bin/afconvert';

// m4a -> 16 kHz mono 16-bit WAV through temp files (afconvert can't pipe).
// The audio is deleted straight after; returns null if it can't convert.
async function toWav(buffer, mimeType, { convert = AFCONVERT } = {}) {
  if (!AFCONVERT_TYPES.has(baseType(mimeType))) return null;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-'));
  const id = crypto.randomBytes(6).toString('hex');
  const src = path.join(dir, `${id}.m4a`);
  const out = path.join(dir, `${id}.wav`);
  try {
    await fs.writeFile(src, buffer, { mode: 0o600 });
    await new Promise((resolve, reject) => {
      execFile(convert, ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', src, out], { timeout: 15000 }, (error) => (error ? reject(error) : resolve()));
    });
    return await fs.readFile(out);
  } catch {
    return null;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function typhoonInput(buffer, mimeType) {
  if (TYPHOON_TYPES.has(baseType(mimeType))) return { buffer, mimeType };
  const wav = await toWav(buffer, mimeType);
  return wav ? { buffer: wav, mimeType: 'audio/wav' } : null;
}

// The route is aiRoutes `voice` (Typhoon first, then OpenAI); aiCall walks it.
// trace: true (the LINE webhook) records the convert and speech-to-text times
// as voice_step rows (counts only, see aiCall.recordTiming).
async function transcribeVoice(buffer, { mimeType = 'audio/mp4', lineUserId = null, seconds = 0, trace = false, route = null } = {}) {
  const aiCall = require('./aiCall');
  if (aiCall.aiOff()) throw new aiCall.AiOffError('off');
  const type = baseType(mimeType);
  let convertMs = 0;
  const input = async (provider) => {
    if (provider === 'typhoon') {
      const c0 = Date.now();
      const t = await typhoonInput(buffer, mimeType);
      if (!TYPHOON_TYPES.has(type)) { // a conversion actually ran
        convertMs += Date.now() - c0;
        if (trace) aiCall.recordTiming('convert', { lineUserId, ms: Date.now() - c0, ok: Boolean(t), provider: 'typhoon', model: 'afconvert' });
      }
      return t ? { file: await toFile(t.buffer, `voice.${EXTENSIONS[baseType(t.mimeType)] || 'wav'}`, { type: baseType(t.mimeType) }) } : null;
    }
    return { file: await toFile(buffer, `voice.${EXTENSIONS[type] || 'm4a'}`, { type: type || 'audio/mp4' }) };
  };
  const s0 = Date.now();
  let r;
  try {
    r = await aiCall.transcribe({ feature: 'voice', lineUserId, input, seconds, route, extra: { openai: { language: 'th' } } });
  } catch (error) {
    if (trace) aiCall.recordTiming('stt', { lineUserId, ms: Date.now() - s0 - convertMs, ok: false });
    throw error;
  }
  if (trace) aiCall.recordTiming('stt', { lineUserId, ms: Date.now() - s0 - convertMs, provider: r.provider, model: r.model });
  return { text: r.text, provider: r.provider, model: r.model };
}

module.exports = { transcribeVoice, isSupportedAudioType, toWav, typhoonInput };
