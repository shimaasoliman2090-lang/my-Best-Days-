import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type webpushType from 'web-push';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof webpushType;

dotenv.config();

interface ReminderConfigItem {
  enabled: boolean;
  time: string;
}

type ReminderKey =
  | 'wakeUp'
  | 'quran'
  | 'readingLearning'
  | 'dailyReview'
  | 'sleep';

interface PushSubscriptionData {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

interface TestDeliveryInfo {
  testId: string;
  status: 'scheduled' | 'sent' | 'failed';
  scheduledAt: string;
  deliveredAt?: string;
  pushServiceStatus?: number;
  error?: string;
}

interface StoredSubscriptionRecord {
  id: string;
  subscription: PushSubscriptionData;
  timezone: string;
  reminders: Record<ReminderKey, ReminderConfigItem>;
  lastSent: Partial<Record<ReminderKey, string>>;
  lastTest?: TestDeliveryInfo;
  updatedAt: string;
}

const REMINDER_MESSAGES: Record<
  ReminderKey,
  { title: string; body: string; url: string }
> = {
  wakeUp: {
    title: 'صباح الخير يا نسخة أجمل 🌿',
    body: 'بداية يوم جديد بروح هادئة، عناية، وتفاؤل. افتحي يومكِ بنية طيبة.',
    url: '/?tab=today',
  },
  quran: {
    title: 'حان موعد وردكِ القرآني',
    body: 'اقتربي من الله واطمئني؛ دقائق مع القرآن والأذكار تبارك يومكِ كله.',
    url: '/?tab=today',
  },
  readingLearning: {
    title: 'وقت القراءة والتطوير',
    body: '10 صفحات من كتابكِ و30 دقيقة لتعلم مهارة تصنع فارقاً في مستقبلكِ.',
    url: '/?tab=today',
  },
  dailyReview: {
    title: 'مراجعة مهام اليوم ومساحتكِ الخاصة',
    body: 'سجلي ما أنجزتِه اليوم من عاداتكِ العشر واكتبي لحظة امتنان في مذكراتكِ.',
    url: '/?tab=journal',
  },
  sleep: {
    title: 'حان وقت الراحة والنوم الهادئ',
    body: 'اجعلي ليلتكِ مريحة وابتعدي عن الشاشات لتستيقظي غداً بنشاط وإشراق.',
    url: '/?tab=today',
  },
};

const DATA_DIR = path.resolve(process.cwd(), '.data');
const VAPID_FILE = path.join(DATA_DIR, 'vapid-keys.json');
const SUBS_FILE = path.join(DATA_DIR, 'push-subscriptions.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getOrCreateVapidKeys(): {
  publicKey: string;
  privateKey: string;
  subject: string;
  configuredViaEnv: boolean;
} {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject =
    process.env.VAPID_SUBJECT?.trim() || 'mailto:hello@mybest60.app';

  if (envPublic && envPrivate) {
    return {
      publicKey: envPublic,
      privateKey: envPrivate,
      subject,
      configuredViaEnv: true,
    };
  }

  ensureDataDir();
  if (fs.existsSync(VAPID_FILE)) {
    try {
      const saved = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8')) as {
        publicKey?: string;
        privateKey?: string;
      };
      if (saved.publicKey && saved.privateKey) {
        return {
          publicKey: saved.publicKey,
          privateKey: saved.privateKey,
          subject,
          configuredViaEnv: false,
        };
      }
    } catch {
      // Regenerate below if corrupted
    }
  }

  const generated = webpush.generateVAPIDKeys();
  fs.writeFileSync(
    VAPID_FILE,
    JSON.stringify(
      { publicKey: generated.publicKey, privateKey: generated.privateKey },
      null,
      2
    ),
    { mode: 0o600 }
  );

  return {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject,
    configuredViaEnv: false,
  };
}

function loadSubscriptions(): Record<string, StoredSubscriptionRecord> {
  ensureDataDir();
  if (!fs.existsSync(SUBS_FILE)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(SUBS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, StoredSubscriptionRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveSubscriptions(
  records: Record<string, StoredSubscriptionRecord>
): void {
  ensureDataDir();
  fs.writeFileSync(SUBS_FILE, JSON.stringify(records, null, 2), {
    mode: 0o600,
  });
}

function hashEndpoint(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint).digest('hex');
}

function isValidPushSubscription(input: unknown): input is PushSubscriptionData {
  if (!input || typeof input !== 'object') return false;
  const sub = input as Partial<PushSubscriptionData>;
  if (
    typeof sub.endpoint !== 'string' ||
    sub.endpoint.length < 10 ||
    sub.endpoint.length > 2048
  ) {
    return false;
  }
  try {
    const parsedUrl = new URL(sub.endpoint);
    if (
      parsedUrl.protocol !== 'https:' &&
      !(
        parsedUrl.protocol === 'http:' &&
        (parsedUrl.hostname === '127.0.0.1' ||
          parsedUrl.hostname === 'localhost')
      )
    ) {
      return false;
    }
  } catch {
    return false;
  }
  if (
    !sub.keys ||
    typeof sub.keys.p256dh !== 'string' ||
    sub.keys.p256dh.length < 10 ||
    typeof sub.keys.auth !== 'string' ||
    sub.keys.auth.length < 6
  ) {
    return false;
  }
  return true;
}

function sanitizeTimezone(tz: unknown): string {
  if (typeof tz !== 'string' || !tz.trim() || tz.length > 64) {
    return 'Africa/Cairo';
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() }).format(
      new Date()
    );
    return tz.trim();
  } catch {
    return 'Africa/Cairo';
  }
}

function sanitizeReminders(
  input: unknown
): Record<ReminderKey, ReminderConfigItem> {
  const keys: ReminderKey[] = [
    'wakeUp',
    'quran',
    'readingLearning',
    'dailyReview',
    'sleep',
  ];
  const defaults: Record<ReminderKey, string> = {
    wakeUp: '06:00',
    quran: '07:30',
    readingLearning: '17:00',
    dailyReview: '21:00',
    sleep: '22:30',
  };
  const result = {} as Record<ReminderKey, ReminderConfigItem>;
  const source =
    input && typeof input === 'object'
      ? (input as Partial<Record<ReminderKey, Partial<ReminderConfigItem>>>)
      : {};

  for (const key of keys) {
    const item = source[key];
    const timeValid =
      item && typeof item.time === 'string' && /^\d{2}:\d{2}$/.test(item.time);
    result[key] = {
      enabled: item ? Boolean(item.enabled) : true,
      time: timeValid && item?.time ? item.time : defaults[key],
    };
  }
  return result;
}

function getLocalDateAndTime(timezone: string): {
  dateKey: string;
  timeKey: string;
} {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    dateKey: `${map.year}-${map.month}-${map.day}`,
    timeKey: `${hour}:${map.minute}`,
  };
}

async function startServer() {
  const vapid = getOrCreateVapidKeys();
  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  const subscriptions = loadSubscriptions();

  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      cairoTime: getLocalDateAndTime('Africa/Cairo'),
      subscriptionsCount: Object.keys(subscriptions).length,
    });
  });

  app.get('/api/push/vapid-public-key', (_req, res) => {
    res.json({
      publicKey: vapid.publicKey,
      configuredViaEnv: vapid.configuredViaEnv,
    });
  });

  app.get('/api/push/status', (req, res) => {
    const endpoint =
      typeof req.query.endpoint === 'string' ? req.query.endpoint : '';
    const cairoTime = getLocalDateAndTime('Africa/Cairo');

    if (!endpoint) {
      res.json({
        ok: true,
        registered: false,
        timezone: 'Africa/Cairo',
        cairoTime,
        serverTimeInTimezone: cairoTime,
        configuredViaEnv: vapid.configuredViaEnv,
      });
      return;
    }

    const id = hashEndpoint(endpoint);
    const record = subscriptions[id];
    if (!record) {
      res.json({
        ok: true,
        registered: false,
        timezone: 'Africa/Cairo',
        cairoTime,
        serverTimeInTimezone: cairoTime,
        configuredViaEnv: vapid.configuredViaEnv,
      });
      return;
    }

    const activeRemindersCount = Object.values(record.reminders).filter(
      (r) => r.enabled
    ).length;

    res.json({
      ok: true,
      registered: true,
      timezone: record.timezone,
      cairoTime,
      serverTimeInTimezone: getLocalDateAndTime(record.timezone),
      activeRemindersCount,
      reminders: record.reminders,
      lastSent: record.lastSent,
      lastTest: record.lastTest ?? null,
      updatedAt: record.updatedAt,
      configuredViaEnv: vapid.configuredViaEnv,
    });
  });

  app.post('/api/push/subscribe', (req, res) => {
    const body = req.body as {
      subscription?: unknown;
      reminders?: unknown;
      timezone?: unknown;
    };

    if (!isValidPushSubscription(body?.subscription)) {
      res.status(400).json({ error: 'بيانات اشتراك الإشعارات غير صالحة.' });
      return;
    }

    const id = hashEndpoint(body.subscription.endpoint);
    const existing = subscriptions[id];
    const timezone = sanitizeTimezone(body.timezone);
    const reminders = sanitizeReminders(body.reminders);

    subscriptions[id] = {
      id,
      subscription: {
        endpoint: body.subscription.endpoint,
        expirationTime: body.subscription.expirationTime ?? null,
        keys: {
          p256dh: body.subscription.keys.p256dh,
          auth: body.subscription.keys.auth,
        },
      },
      timezone,
      reminders,
      lastSent: existing?.lastSent ?? {},
      lastTest: existing?.lastTest,
      updatedAt: new Date().toISOString(),
    };

    saveSubscriptions(subscriptions);
    const activeRemindersCount = Object.values(reminders).filter(
      (r) => r.enabled
    ).length;

    res.json({
      ok: true,
      registered: true,
      timezone,
      serverTimeInTimezone: getLocalDateAndTime(timezone),
      cairoTime: getLocalDateAndTime('Africa/Cairo'),
      activeRemindersCount,
    });
  });

  app.post('/api/push/unsubscribe', (req, res) => {
    const body = req.body as { endpoint?: unknown };
    if (typeof body?.endpoint !== 'string') {
      res.status(400).json({ error: 'Endpoint is required.' });
      return;
    }
    const id = hashEndpoint(body.endpoint);
    if (subscriptions[id]) {
      delete subscriptions[id];
      saveSubscriptions(subscriptions);
    }
    res.json({ ok: true });
  });

  app.post('/api/push/test', async (req, res) => {
    const body = req.body as {
      subscription?: unknown;
      delaySeconds?: unknown;
      testId?: unknown;
    };

    if (!isValidPushSubscription(body?.subscription)) {
      res.status(400).json({ error: 'يرجى تفعيل الإشعارات أولاً.' });
      return;
    }

    const delaySeconds =
      typeof body.delaySeconds === 'number' &&
      Number.isFinite(body.delaySeconds)
        ? Math.max(0, Math.min(15, Math.floor(body.delaySeconds)))
        : 0;

    const testId =
      typeof body.testId === 'string' && body.testId.length <= 64
        ? body.testId
        : crypto.randomUUID();

    const sub = body.subscription;
    const id = hashEndpoint(sub.endpoint);

    const buildPayload = () =>
      JSON.stringify({
        title: 'أنا.. نسخة أجمل 🌿',
        body:
          delaySeconds > 0
            ? 'وصل الإشعار التجريبي بعد 5 ثوانٍ بنجاح! التنبيهات اليومية تعمل حتى عند إغلاق التطبيق.'
            : 'الإشعارات اليومية تعمل بنجاح! أنتِ تستحقين أن تعيشي حياة تحبين تفاصيلها.',
        url: '/?tab=today',
        tag: `my-best-60-test-${testId}`,
        testId,
        sentAt: new Date().toISOString(),
      });

    if (subscriptions[id]) {
      subscriptions[id].lastTest = {
        testId,
        status: 'scheduled',
        scheduledAt: new Date().toISOString(),
      };
      saveSubscriptions(subscriptions);
    }

    const sendNow = async (): Promise<{
      ok: boolean;
      statusCode?: number;
      error?: string;
    }> => {
      try {
        const result = await webpush.sendNotification(sub, buildPayload());
        if (subscriptions[id]) {
          subscriptions[id].lastTest = {
            testId,
            status: 'sent',
            scheduledAt:
              subscriptions[id].lastTest?.scheduledAt ??
              new Date().toISOString(),
            deliveredAt: new Date().toISOString(),
            pushServiceStatus: result.statusCode,
          };
          saveSubscriptions(subscriptions);
        }
        return { ok: true, statusCode: result.statusCode };
      } catch (err: unknown) {
        const statusCode =
          err && typeof err === 'object' && 'statusCode' in err
            ? (err as { statusCode?: number }).statusCode
            : undefined;
        const message =
          err instanceof Error ? err.message : 'Push delivery failed';
        if (statusCode === 404 || statusCode === 410) {
          delete subscriptions[id];
          saveSubscriptions(subscriptions);
        } else if (subscriptions[id]) {
          subscriptions[id].lastTest = {
            testId,
            status: 'failed',
            scheduledAt:
              subscriptions[id].lastTest?.scheduledAt ??
              new Date().toISOString(),
            pushServiceStatus: statusCode,
            error: message,
          };
          saveSubscriptions(subscriptions);
        }
        return { ok: false, statusCode, error: message };
      }
    };

    if (delaySeconds > 0) {
      setTimeout(() => {
        void sendNow();
      }, delaySeconds * 1000);
      res.json({ ok: true, scheduled: true, delaySeconds, testId });
      return;
    }

    const delivered = await sendNow();
    if (!delivered.ok) {
      res.status(502).json({
        error:
          'تعذر إرسال الإشعار التجريبي عبر خادم الدفع؛ يرجى إعادة تفعيل الإذن.',
        statusCode: delivered.statusCode,
      });
      return;
    }
    res.json({
      ok: true,
      scheduled: false,
      testId,
      pushServiceStatus: delivered.statusCode,
    });
  });

  // Periodic background scheduler (checks every 15s)
  let dispatching = false;
  const dispatchDueReminders = async () => {
    if (dispatching) return;
    dispatching = true;
    let mutated = false;
    try {
      const entries = Object.values(subscriptions);
      for (const record of entries) {
        const { dateKey, timeKey } = getLocalDateAndTime(record.timezone);
        const reminderKeys = Object.keys(record.reminders) as ReminderKey[];

        for (const key of reminderKeys) {
          const cfg = record.reminders[key];
          if (!cfg?.enabled) continue;
          if (cfg.time !== timeKey) continue;
          if (record.lastSent[key] === dateKey) continue;

          const message = REMINDER_MESSAGES[key];
          const payload = JSON.stringify({
            title: message.title,
            body: message.body,
            url: message.url,
            tag: `my-best-60-${key}-${dateKey}`,
            sentAt: new Date().toISOString(),
          });

          try {
            await webpush.sendNotification(record.subscription, payload);
            record.lastSent[key] = dateKey;
            mutated = true;
          } catch (err: unknown) {
            const statusCode =
              err && typeof err === 'object' && 'statusCode' in err
                ? (err as { statusCode?: number }).statusCode
                : undefined;
            if (statusCode === 404 || statusCode === 410) {
              delete subscriptions[record.id];
              mutated = true;
              break;
            }
          }
        }
      }
      if (mutated) {
        saveSubscriptions(subscriptions);
      }
    } finally {
      dispatching = false;
    }
  };

  setInterval(() => {
    void dispatchDueReminders();
  }, 15_000);

  const DOWNLOADS_DIR = path.resolve(process.cwd(), 'downloads');
  const ALLOWED_DOWNLOADS = new Set([
    'my-best-60-full-source.zip',
    'my-best-60-android-project.zip',
  ]);

  app.get('/downloads/:filename', (req, res) => {
    const filename = req.params.filename;
    if (!ALLOWED_DOWNLOADS.has(filename)) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    const resolved = path.resolve(DOWNLOADS_DIR, filename);
    if (!resolved.startsWith(DOWNLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Archive not built yet' });
      return;
    }
    res.download(resolved, filename);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/downloads/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
