require('dotenv').config();

// ---- Startup checks: fail fast with a clear message, not on first use ----
const REQUIRED_ENV = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'LINE_MESSAGING_CHANNEL_SECRET', 'LINE_MESSAGING_CHANNEL_ACCESS_TOKEN', 'OPENAI_API_KEY', 'LIFF_ID'];
const missingEnv = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missingEnv.length) {
  console.error(`[startup] Missing required settings in backend/.env: ${missingEnv.join(', ')}. See backend/.env.example.`);
  process.exit(1);
}
const IS_TEST_INSTANCE = process.env.DISABLE_CRON === '1';
if (!IS_TEST_INSTANCE && !process.env.OWNER_LINE_USER_ID) {
  console.warn('[startup] OWNER_LINE_USER_ID is not set: the ops agent can record errors but cannot alert you on LINE.');
}

// Error capture starts before anything else can log (services/opsAgent.js).
// Test instances skip it: their deliberate failures shouldn't reach the
// production error log or your LINE.
const opsAgent = require('./services/opsAgent');
if (!IS_TEST_INSTANCE && process.env.OPS_AGENT !== 'off') opsAgent.install();

const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const cron = require('node-cron');
const supabase = require('./config/supabase');

const userRoutes = require('./routes/userRoutes');
const categoryRoutes = require('./routes/categoryRoutes');
const transactionRoutes = require('./routes/transactionRoutes');
const lineRoutes = require('./routes/lineRoutes');
const ocrRoutes = require('./routes/ocrRoutes');
const lineWebhookRoutes = require('./routes/lineWebhookRoutes');
const recurringRoutes = require('./routes/recurringRoutes');
const accountRoutes = require('./routes/accountRoutes');
const billRoutes = require('./routes/billRoutes');
const portfolioRoutes = require('./routes/portfolioRoutes');
const budgetEventRoutes = require('./routes/budgetEventRoutes');
const statementRoutes = require('./routes/statementRoutes');
const groupRoutes = require('./routes/groupRoutes');
const voiceRoutes = require('./routes/voiceRoutes');
const googleRoutes = require('./routes/googleRoutes');
const reminderRoutes = require('./routes/reminderRoutes');
const noteRoutes = require('./routes/noteRoutes');
const calendarRoutes = require('./routes/calendarRoutes');
const taxRoutes = require('./routes/taxRoutes');
const reportRoutes = require('./routes/reportRoutes');
const goalRoutes = require('./routes/goalRoutes');
const slipRoutes = require('./routes/slipRoutes');
const { startDailyDigestJob } = require('./jobs/dailyDigest');
const { startRecurringTransactionsJob } = require('./jobs/recurringTransactions');
const { startActivityReminderJob } = require('./jobs/activityReminders');
const { startPayWindowReminderJob } = require('./jobs/payWindowReminders');
const { startGroupBillReminderJob } = require('./jobs/groupBillReminders');
const { startReminderDispatchJob } = require('./jobs/reminderDispatch');
const { startTaxRulesCheckJob } = require('./jobs/taxRulesCheck');
const { startMorningBriefingJob } = require('./jobs/morningBriefing');
const { startMonthlyReportJob } = require('./jobs/monthlyReport');
const { startNightlyBackupJob } = require('./jobs/nightlyBackup');
const { startAiUsageJob } = require('./jobs/aiUsage');
const { startOnboardingTipsJob } = require('./jobs/onboardingTips');

const app = express();
const PORT = process.env.PORT || 3000;

// Security headers. The LIFF app, the public bill page and the API share this
// origin, so cross-origin access is off unless CORS_ORIGINS lists origins
// (comma-separated); the iOS app isn't a browser and doesn't need CORS.
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
  });
  next();
});
// gzip for every response (the LIFF scripts and stylesheet shrink ~75%;
// the ngrok tunnel passes responses through uncompressed).
app.use(require('compression')());
const corsOrigins = String(process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);
if (corsOrigins.length) app.use(cors({ origin: corsOrigins }));

// Mounted before express.json(): the LINE webhook middleware verifies the request
// signature against the raw body itself and would break if the body were already
// parsed by the time it runs.
app.use('/api/line', lineWebhookRoutes);

// Default express.json() limit is 100kb -- a base64-encoded receipt photo (even
// resized client-side to ~1280px JPEG) comfortably exceeds that, causing a 413
// that's easy to miss in testing with a tiny synthetic image.
app.use(express.json({ limit: '10mb' }));

app.get('/', (req, res) => {
  res.json({ message: 'Muek API is running' });
});

app.get('/health', async (req, res) => {
  try {
    const { data, error } = await supabase.from('users').select('count', { count: 'exact', head: true });
    
    if (error) {
      return res.status(500).json({ status: 'error', message: 'Database connection failed', error: error.message });
    }
    
    res.json({ status: 'ok', database: 'connected' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: 'Health check failed', error: err.message });
  }
});

// API Routes
app.use('/api/users', userRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/line', lineRoutes);
app.use('/api/ocr', ocrRoutes);
app.use('/api/recurring', recurringRoutes);
app.use('/api/accounts', accountRoutes);
app.use('/api/bills', billRoutes);
app.use('/api/portfolio', portfolioRoutes);
app.use('/api/budget-events', budgetEventRoutes);
app.use('/api/statements', statementRoutes);
app.use('/api/groups', groupRoutes);
app.use('/api/voice', voiceRoutes);
app.use('/api/google', googleRoutes);
app.use('/api/reminders', reminderRoutes);
app.use('/api/notes', noteRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/tax', taxRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/goals', goalRoutes);
app.use('/api/slips', slipRoutes);
app.use('/api/search', require('./routes/searchRoutes'));
app.use('/api/allocations', require('./routes/allocationRoutes'));
app.use('/api/ious', require('./routes/iouRoutes'));
app.use('/api/ops', require('./routes/opsRoutes'));
app.use('/b', require('./routes/billShareRoutes')); // public shared-bill link with link-preview tags

// Production serves a pinned release copy (LIFF_DIR, set only in the launchd
// agent; `npm run release`, scripts/release.js), so work in progress in
// liff-app/ never reaches phones. Every other instance serves liff-app/.
// Mark which release's backend this process runs, so scripts/release.js never prunes it.
try {
  const m = path.resolve(__dirname).match(/^(.*[\\/]releases[\\/][^\\/]+)[\\/]backend$/);
  if (m) fs.writeFileSync(path.join(m[1], 'RUNNING'), String(process.pid));
} catch { /* best effort */ }
const LIFF_DIR = process.env.LIFF_DIR ? path.resolve(process.env.LIFF_DIR) : path.join(__dirname, '../liff-app');
if (!fs.existsSync(path.join(LIFF_DIR, 'index.html'))) {
  console.error(`[startup] LIFF_DIR ${LIFF_DIR} has no index.html. Run: npm run release (or unset LIFF_DIR).`);
  process.exit(1);
}
console.log(`[liff] serving ${process.env.LIFF_DIR ? `release copy ${LIFF_DIR}` : 'the working tree liff-app/'}`);

// LIFF (LINE MINI App) -- static files, plus a tiny dynamic script so the LIFF ID
// lives in .env like every other credential rather than being hardcoded into a
// committed static file.
// Local QA stub (DEV_LIFF_STUB=1, loopback, test_ users only); falls through otherwise.
const devLiffStub = require('./services/devLiffStub');
app.use(devLiffStub.router);
app.get('/liff-config.js', (req, res) => {
  res.set('Cache-Control', 'no-cache').type('application/javascript').send(`window.LIFF_ID = ${JSON.stringify(process.env.LIFF_ID || '')};`);
});
// Scripts and the stylesheet are referenced with ?v=<version> (index.html),
// so a versioned URL never changes: cache it for a year. Pages and anything
// unversioned are revalidated every time (ETag), so a deploy shows at once.
// Fonts never change in place (a new font gets a new file name): 30 days, so
// opening the app doesn't re-check them over the tunnel each time.
app.use('/liff', (req, res, next) => {
  let cache = 'no-cache';
  if (req.query.v && /\.(js|css)$/.test(req.path)) cache = 'public, max-age=31536000, immutable';
  else if (/^\/fonts\/[\w.-]+\.woff2$/.test(req.path)) cache = 'public, max-age=2592000';
  res.set('Cache-Control', cache);
  next();
}, express.static(LIFF_DIR, { cacheControl: false }));

const server = app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
  devLiffStub.logBoot();
  // DISABLE_CRON=1 is for extra instances (e.g. a test server on another port).
  // Each job slot also runs at most once across processes (job_runs, opsAgent.runOnce).
  if (IS_TEST_INSTANCE) {
    console.log('[cron] DISABLE_CRON=1 -- scheduled jobs NOT started on this instance');
    return;
  }
  startDailyDigestJob();
  startRecurringTransactionsJob();
  startActivityReminderJob();
  startPayWindowReminderJob();
  startGroupBillReminderJob();
  startReminderDispatchJob();
  startTaxRulesCheckJob();
  startMorningBriefingJob();
  startMonthlyReportJob();
  startNightlyBackupJob();
  startAiUsageJob();
  startOnboardingTipsJob();
  if (process.env.OPS_AGENT !== 'off') {
    // Watchdog: every 5 minutes, one run per slot.
    cron.schedule('*/5 * * * *', () => {
      const slot = new Date(Math.floor(Date.now() / 300000) * 300000).toISOString().slice(0, 16);
      opsAgent.runOnce('watchdog', slot, async () => JSON.stringify(await opsAgent.tick()));
    });
    console.log('[ops] watchdog scheduled every 5 minutes');
  }
});

// Graceful shutdown (launchd/hosting send SIGTERM; Ctrl+C sends SIGINT):
// stop scheduling jobs, finish in-flight requests, record buffered errors.
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[shutdown] ${signal}: finishing in-flight requests...`);
  for (const task of cron.getTasks().values()) task.stop();
  server.close(() => opsAgent.flush().finally(() => process.exit(0)));
  setTimeout(() => process.exit(0), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
