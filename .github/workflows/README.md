# أنا.. نسخة أجمل | MY BEST 60

تطبيق تطوير ذات شخصي متكامل للمرأة لمدة **60 يوماً**، مصمم بهوية أنثوية هادئة (بيج، شامبين، وأخضر Sage Green) مع دعم كامل للغة العربية واتجاه RTL، وحفظ محلي في IndexedDB، وعمل دون إنترنت (PWA)، وتنبيهات دفع حقيقية (Web Push) بتوقيت `Africa/Cairo`.

---

## 1. هيكل المشروع

```text
.
├── server.ts                  # خادم Express + جدولة Web Push + تقديم الواجهة
├── src/
│   ├── App.tsx                # الهيكل الرئيسي والتنقل ومزامنة حالة الإشعارات
│   ├── sw.ts                  # Service Worker للعمل دون إنترنت واستقبال Push
│   ├── data/journeyData.ts    # العادات الـ 10، المراحل الـ 4، الـ 60 رسالة، التذكيرات
│   ├── db/storage.ts          # طبقة IndexedDB والتصدير والاستيراد وإعادة الضبط
│   ├── utils/pushClient.ts    # إدارة اشتراكات Push والتحقق من الخادم
│   └── components/            # واجهات Dashboard, Habits, Calendar, Journal, Settings
├── public/                    # الأيقونات (SVG / PNG 192 / 512 / Maskable / Apple Touch)
├── android-app/               # مشروع Android Studio (Kotlin + Gradle) لبناء APK مستقل
├── .github/workflows/         # بناء تلقائي لملف Android APK عبر GitHub Actions
├── twa-manifest.json          # إعدادات Trusted Web Activity لـ Bubblewrap / Play Store
└── .env.example               # قالب متغيرات البيئة (بدون أسرار)
```

---

## 2. التشغيل خارج Google AI Studio (محلياً)

### المتطلبات
- **Node.js 22.x** (أو Node.js 20+ باستخدام `tsx`).
- **npm** (يأتي مدمجاً مع Node.js).

### خطوات التشغيل للتطوير
```bash
npm install
npm run dev
```
سيعمل التطبيق على الرابط: `http://localhost:3000`

### خطوات التشغيل للإنتاج (Production)
```bash
npm install
npm run build
NODE_ENV=production npm start
```
*(ملاحظة: إذا كنتِ تستخدمين Node.js 20 بدلاً من Node.js 22، شغّلي الإنتاج بالأمر `NODE_ENV=production npx tsx server.ts`).*

---

## 3. متغيرات البيئة (`.env`)

يمكن نسخ `.env.example` إلى `.env`:
- `PORT`: رقم المنفذ (الافتراضي `3000`).
- `VAPID_PUBLIC_KEY` و `VAPID_PRIVATE_KEY`: مفاتيح Web Push لإرسال التنبيهات في الخلفية. إذا لم تُضافا، يولّد الخادم مفاتيح تلقائياً في `.data/vapid-keys.json`، لكن يُنصح بتثبيتهما في الإنتاج عبر:
  ```bash
  npx web-push generate-vapid-keys
  ```
- `VAPID_SUBJECT`: بريد التواصل بصيغة `mailto:you@example.com`.

> لا يحتوي المشروع على أي مفاتيح سرية مضمنة؛ جميع بيانات المستخدمة (العادات والمذكرات) تُحفظ محلياً في IndexedDB على جهازها.

---

## 4. التعديل والتخصيص

- **تعديل العادات العشر أو الرسائل الـ 60 أو المراحل الأربع:** عدّلي الملف `src/data/journeyData.ts`.
- **تعديل الألوان والخطوط:** عدّلي `src/index.css` و`index.html`.
- **تعديل نصوص أو أوقات الإشعارات الافتراضية:** عدّلي `REMINDER_SLOTS` في `src/data/journeyData.ts` و`REMINDER_MESSAGES` في `server.ts`.
- **تخصيص أيقونة التطبيق:** استبدلي `public/icon.svg` والملفات `public/pwa-*.png` وأعيدي تشغيل `npm run build`.

---

## 5. النشر (Deployment) خارج Google AI Studio

يدعم المشروع النشر المباشر على أي خدمة تستضيف Node.js (مثل **Render**, **Railway**, **Fly.io**, أو خادم **VPS / Ubuntu**):
1. ارفعي الكود إلى مستودع GitHub خاص بكِ (تأكدي من عدم رفع `.env` أو `.data/`).
2. عيّني أمر البناء: `npm install && npm run build`.
3. عيّني أمر التشغيل: `NODE_ENV=production npm start`.
4. أضيفي متغيرات البيئة `VAPID_PUBLIC_KEY` و`VAPID_PRIVATE_KEY` و`VAPID_SUBJECT`.
5. تأكدي من تفعيل HTTPS (متوفر تلقائياً في Render وRailway وFly.io) لأن الـ Service Worker والـ Web Push يتطلبان HTTPS.
6. لإرسال التنبيهات الخمسة في مواعيدها عندما يكون التطبيق مغلقاً، تأكدي من إبقاء الخادم نشطاً دون وضع سكون (Always-on).

---

## 6. نسخة Android القابلة للتثبيت وطريقة بنائها

### الخيار الأول (الأسرع): تثبيت PWA مباشرة على Android
1. افتحي رابط التطبيق المنشور على HTTPS في متصفح **Google Chrome** على Android.
2. اضغطي **«تثبيت التطبيق»** من داخل التطبيق أو قائمة المتصفح (`⋮`).
3. يُثبّت التطبيق بأيقونة مستقلة، وضع ملء الشاشة (Standalone)، ودعم كامل للعمل دون إنترنت وإشعارات Web Push.

### الخيار الثاني: بناء ملف Android APK مستقل من مجلد `android-app/`
يوجد داخل المشروع مجلد `android-app/` (مشروع Android Studio كامل بلغة Kotlin مع أيقونات التطبيق وشاشة البداية `#FAF6F0` ودعم IndexedDB الكامل للعمل دون إنترنت):
1. شغّلي في جذر المشروع:
   ```bash
   npm run build
   mkdir -p android-app/app/src/main/assets/www
   cp -r dist/* android-app/app/src/main/assets/www/
   ```
2. **في Android Studio:** افتحي مجلد `android-app/` ← اختاري **Build > Build Bundle(s) / APK(s) > Build APK(s)** (أو شغّلي `./gradlew assembleDebug` إذا كان Gradle مثبتاً).
3. **أو تلقائياً عبر GitHub Actions (دون تثبيت Android Studio):** ارفعي المشروع إلى GitHub وسيقوم ملف `.github/workflows/build-android-apk.yml` ببناء ملف `app-debug.apk` وتوفير رابط لتنزيله من تبويب **Actions**.

### الخيار الثالث: تغليف TWA للنشر على Google Play (يدعم Web Push)
استخدمي ملف `twa-manifest.json` مع أداة **Bubblewrap** أو موقع **PWABuilder** بعد استبدال `host` برابط تطبيقكِ المنشور على HTTPS.

---

## 7. الخدمات الخارجية المطلوبة وتكلفتها

| الخدمة | الغرض | التكلفة |
| :--- | :--- | :--- |
| قاعدة بيانات التطبيق (IndexedDB) | حفظ العادات والمذكرات محلياً | **مجانية 100%** (مدمجة في المتصفح) |
| إشعارات الدفع (Web Push / VAPID / FCM) | إرسال التنبيهات عند إغلاق التطبيق | **مجانية 100%** (معيار ويب مفتوح) |
| استضافة خادم Node.js (مثل Render / Railway / VPS) | تشغيل التطبيق وجدولة التنبيهات | توجد **خطط مجانية** للتجربة، أو ~$5–$7 شهرياً لخادم دائم التشغيل لا ينام |
| حساب مطور Google Play *(اختياري تماماً)* | نشر APK على متجر Google Play الرسمي فقط | **$25 لمرة واحدة** (غير مطلوب للتثبيت المباشر على الهاتف أو PWA) |
