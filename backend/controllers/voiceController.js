const supabase = require('../config/supabase');
const { transcribeVoice, isSupportedAudioType } = require('../services/voiceTranscription');
const { parseExpenseText } = require('../services/textExpenseParser');

// ~60 s of compressed speech is well under 1 MB; 3 MB leaves room for
// higher-bitrate recorders without accepting arbitrary uploads.
const MAX_AUDIO_BYTES = 3 * 1024 * 1024;

const voiceController = {
  // POST /api/voice/:line_user_id/parse-text { text, type? } -- Home quick add:
  // the typed line read like a chat message (local parser first, then the
  // model), returned as rows for "How I read this". Writes nothing. Income
  // words ("refund", "sold", "Ann 500" with type=income) give an income line;
  // "remind ..." / "เตือน ..." is flagged as a reminder for the Tasks sheet.
  async parseText(req, res) {
    try {
      const { line_user_id } = req.params;
      const text = String((req.body && req.body.text) || '').trim().slice(0, 200);
      const forceType = req.body && req.body.type === 'income' ? 'income' : null;
      if (!text) return res.status(400).json({ error: 'text is required' });
      if (/^(remind|เตือน|อย่าลืม)/i.test(text)) return res.json({ success: true, kind: 'reminder', text });
      const { localParse, categorize } = require('../services/textExpenseParser');
      let parsed;
      const local = localParse(text) || (forceType ? (() => { const m = text.match(/^(.+?)\s*฿?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(?:บาท|baht)?$/i); return m ? { amount: Number(m[2].replace(/,/g, '')), description: m[1].trim(), type: 'income' } : null; })() : null);
      if (local) {
        const type = forceType || local.type;
        const cat = await categorize(line_user_id, local.description, type);
        parsed = { type, amount: local.amount, description: local.description, category_id: cat.id, category_name: cat.name, source: 'local' };
      } else {
        const p = await parseExpenseText(line_user_id, text);
        if (!p.isExpense) return res.json({ success: true, kind: 'none' });
        parsed = { type: forceType || p.type, amount: p.amount, description: p.description, category_id: p.suggestedCategoryId, category_name: p.suggestedCategoryName, source: p.source };
      }
      res.json({ success: true, kind: 'entry', entry: parsed });
    } catch (error) {
      if (error && error.name === 'AiOffError') return res.status(503).json({ error: 'Reading text is off right now. Fill the fields by hand.' });
      console.error('Error in parse text:', error.message);
      res.status(500).json({ error: error.message });
    }
  },


  // POST /api/voice/:line_user_id/transcribe { audio_base64, mime_type }
  // Speech to text only -> { transcript, provider }; the app shows the words at
  // once, then asks /parse-text for the fields. Writes nothing.
  async transcribe(req, res) {
    try {
      const { line_user_id } = req.params;
      const { audio_base64, mime_type } = req.body || {};
      if (typeof audio_base64 !== 'string' || !audio_base64) return res.status(400).json({ error: 'audio_base64 is required' });
      if (!isSupportedAudioType(mime_type)) return res.status(400).json({ error: 'Unsupported audio type' });
      const audio = Buffer.from(audio_base64, 'base64');
      if (audio.length === 0) return res.status(400).json({ error: 'Empty recording' });
      if (audio.length > MAX_AUDIO_BYTES) return res.status(413).json({ error: 'Recording too long. Keep it under a minute.' });
      const { data: user, error } = await supabase.from('users').select('line_user_id').eq('line_user_id', line_user_id).maybeSingle();
      if (error) throw error;
      if (!user) return res.status(404).json({ error: 'User not found' });
      const { text, provider } = await transcribeVoice(audio, { mimeType: mime_type, lineUserId: line_user_id });
      if (!text) return res.status(422).json({ error: "I didn't catch anything. Try again, e.g. \"กาแฟ 120 บาท\"." });
      res.json({ success: true, transcript: text, provider });
    } catch (error) {
      if (error && error.name === 'AiOffError') return res.status(503).json({ error: 'Voice is off right now. Type it instead.' });
      if (error && error.name === 'AiDeadlineError') return res.status(504).json({ error: 'That took too long. Try again, or type it instead.' });
      console.error('Error in voice transcribe:', error.message);
      res.status(500).json({ error: error.message });
    }
  },

  // POST /api/voice/:line_user_id/parse
  // Body: { audio_base64, mime_type } -- a recording from the LIFF mic button.
  // Transcribes it (Typhoon, else OpenAI) and parses the transcript with the
  // same parser as LINE chat messages. Writes nothing: the LIFF form is
  // filled in for the user to review and save.
  async parse(req, res) {
    try {
      const { line_user_id } = req.params;
      const { audio_base64, mime_type } = req.body || {};
      if (typeof audio_base64 !== 'string' || !audio_base64) return res.status(400).json({ error: 'audio_base64 is required' });
      if (!isSupportedAudioType(mime_type)) return res.status(400).json({ error: 'Unsupported audio type' });
      const audio = Buffer.from(audio_base64, 'base64');
      if (audio.length === 0) return res.status(400).json({ error: 'Empty recording' });
      if (audio.length > MAX_AUDIO_BYTES) return res.status(413).json({ error: 'Recording too long. Keep it under a minute.' });

      const { data: user, error } = await supabase.from('users').select('line_user_id').eq('line_user_id', line_user_id).maybeSingle();
      if (error) throw error;
      if (!user) return res.status(404).json({ error: 'User not found' });

      const { text, provider } = await transcribeVoice(audio, { mimeType: mime_type });
      if (!text) return res.status(422).json({ error: "I didn't catch anything. Try again, e.g. \"กาแฟ 120 บาท\"." });
      const parsed = await parseExpenseText(line_user_id, text);
      res.json({
        success: true,
        transcript: text,
        provider,
        expense: {
          is_expense: parsed.isExpense,
          amount: parsed.amount,
          description: parsed.description,
          category_id: parsed.suggestedCategoryId,
          category_name: parsed.suggestedCategoryId ? parsed.suggestedCategoryName : null,
        },
      });
    } catch (error) {
      console.error('Error in voice parse:', error);
      res.status(500).json({ error: error.message });
    }
  },
};

module.exports = voiceController;
