# منجر فريق العمل — Team Ops Manager

العربية · [English](README.md)

[![Core checks](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/core-checks.yml/badge.svg)](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/core-checks.yml)
[![Android CI](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/android.yml/badge.svg)](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/android.yml)
[![Integration](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/integration.yml/badge.svg)](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/integration.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)](package.json)

**المشرف:** Eslam Hafez

منجر عمليات صغير تستضيفه بنفسك لفريق فيه ناس ووكلاء ذكاء اصطناعي: أقسام، مهام لكل واحدة مسؤول واحد، موافقات، سجل تدقيق، مصفوفة صلاحيات، وتطبيق أندرويد بيشتغل من غير نت.

مش إطار عمل ولا منتج جاهز. دي البنية اللي برجع لها لما فريق محتاج حاجة أوضح من شيت مشترك، منظفة كـ starter تقدر تقراها في ساعة.

---

## بيعمل إيه

- **أقسام ووكلاء.** القسم فيه ناس ووكلاء. الوكيل سجل فيه المزوّد والدور والقدرات وحالة الاتصال؛ تسجيل وكيل مش معناه إنه متصل، والواجهة بتقول كده صريح.
- **مهام.** مسؤول واحد، مخرج مطلوب، معايير قبول، أولوية وموعد تسليم. الحالة بتمشي `جديدة → قيد التنفيذ → بانتظار المراجعة → مكتملة`، ومعاها `متعثرة` من أي مكان. كل تعديل شايل `version`، فمستحيل كاتبين يغطوا على بعض بصمت.
- **موافقات.** المهمة تقدر تتطلب موافقة المالك. طلب الموافقة والقرار فيها صلاحيتين منفصلتين، والقرار بيتسجل في التدقيق.
- **سجل تدقيق.** كل كتابة بتسجل الفاعل والحدث والكيان وقبل/بعد والوقت. وكل طلب مرفوض بيسجل `authz.denied` بالدور والصلاحية الناقصة.
- **مصادقة.** حسابات محلية بس. تشفير كلمات السر بـ scrypt، توكن وصول HS256، وتوكن تحديث دوّار متخزن كـ hash بس، مع كشف إعادة الاستخدام اللي بيلغي كل توكنات الحساب، وقفل ١٥ دقيقة بعد خمس محاولات فاشلة.
- **صلاحيات (RBAC).** مصفوفة واحدة في `api/_lib/rbac.ts`. أي handler لازم يسمّي الصلاحية اللي بيحتاجها قبل ما يشتغل، فالمصفوفة دي هي كل حكاية الصلاحيات.
- **أوفلاين على الأندرويد.** التطبيق بيقرا ويكتب في Room وبيحط العمليات في طابور WorkManager، فالتليفون من غير شبكة بيشتغل ويزامن بعدين.
- **مرآة دليل (اختياري).** كونكتور بيسحب snapshot للقراءة فقط من نظام مكتب خارجي لجداول مرآة، بدور قاعدة بيانات ممنوع صراحة من كل جداول المنجر نفسه.

## المعمارية

```mermaid
flowchart TB
  subgraph Clients
    A["تطبيق أندرويد<br/>Kotlin · Compose · Room · WorkManager"]
    B["واجهة الويب<br/>public/index.html"]
  end
  subgraph API["API (Express handlers)"]
    C["طبقة HTTP<br/>request id · security headers"]
    D["المصادقة<br/>توكن وصول + تحديث"]
    E["الصلاحيات<br/>مصفوفة واحدة"]
    F["خدمات المجال<br/>مهام · موافقات · تدقيق"]
    G["مزامنة الدليل<br/>مرآة للقراءة فقط"]
  end
  H[("PostgreSQL<br/>Prisma migrations")]
  I["دليل خارجي<br/>HTTP snapshot"]
  A -->|"HTTPS · Bearer"| C
  B -->|"HTTPS · Bearer"| C
  C --> D --> E --> F --> H
  G --> H
  I --> G
```

أربع طبقات: عميل عمره ما يلمس قاعدة البيانات، طبقة HTTP بتعرف الطلبات بس، طبقة صلاحيات بتشتغل قبل أي handler، وخدمات مجال بتملك القواعد.

الدخول بيتقفل ١٥ دقيقة بعد ٥ كلمات سر غلط. الحساب المقفول بيرد نفس الـ`401` العام لأي حد ما يعرفش كلمة السر، واللي بيدخل كلمة السر الصح بس هو اللي بيشوف `429 LOCKED`. ولما القفل ينتهي العدّاد يبدأ من الأول، فأول غلطة بعده ما بتقفلش الحساب تاني. والـrate limiter اللي قدامه بيعتمد على عنوان الاتصال نفسه، مش على `X-Forwarded-For`.

## تدفق المصادقة

```mermaid
sequenceDiagram
  autonumber
  participant C as العميل
  participant A as الـAPI
  participant D as قاعدة البيانات
  C->>A: POST /api/v1/auth/login
  A->>D: تحميل المستخدم والتحقق من scrypt
  A-->>C: توكن وصول (١٥–٣٠ دقيقة) + توكن تحديث (٣٠ يوم)
  C->>A: GET /api/v1/tasks مع Bearer
  A->>A: تحقق من التوقيع والصلاحية
  A-->>C: 200
  Note over C,A: توكن الوصول انتهى
  C->>A: POST /api/v1/auth/refresh
  A->>D: البحث بالـhash والتدوير
  A-->>C: توكن وصول جديد + توكن تحديث جديد
  Note over A,D: إعادة استخدام توكن ملغي بتلغي كل توكنات الحساب
  C->>A: POST /api/v1/auth/logout
  A->>D: إلغاء
  A-->>C: 204
```

## الصلاحيات (RBAC)

```mermaid
flowchart TD
  R[طلب] --> T{"توكن صالح؟"}
  T -- لا --> X1["401"]
  T -- نعم --> U{"الحساب نشط<br/>وإصدار التوكن الحالي؟"}
  U -- لا --> X2["401"]
  U -- نعم --> P{"الصلاحية ممنوحة<br/>للمسار ده؟"}
  P -- لا --> X3["403 + سجل authz.denied"]
  P -- نعم --> H[تنفيذ الـhandler]
  H --> AU["كتابة حدث تدقيق"]
```

المصفوفة نفسها في [docs/RBAC.md](docs/RBAC.md): مسار ← صلاحية ← أدوار.

## المزامنة الأوفلاين

```mermaid
sequenceDiagram
  autonumber
  participant UI as واجهة Compose
  participant VM as ViewModel
  participant R as Room
  participant W as WorkManager
  participant A as الـAPI
  UI->>VM: إجراء من المستخدم
  VM->>R: كتابة محلية (pending)
  R-->>UI: تحديث الشاشة
  W->>A: إرسال العملية
  A-->>W: حالة السيرفر (أو 409 لو في تعارض إصدار)
  W->>R: تمت المزامنة / الاحتفاظ بالتعارض
  R-->>UI: تحديث الشاشة
```

الجهاز كاش وطابور، ومش مصدر الصلاحية: السيرفر بيراجع كل طلب، والتطبيق بيعرض رد السيرفر أول ما يوصل.

**تسجيل الخروج بيمسح الكاش والطابور.** التعديلات اللي لسه ما اتزامنتش بتتمسح معاهم، وده مقصود: اللي بيدخل بعده على نفس الموبايل ما يشوفش مهام اللي قبله، وما يتنفذش تعديلاته المعلّقة باسمه. زامن قبل ما تخرج لو في تعديل مهم.

## صور الشاشات

<p align="center">
  <img src="docs/screenshots/office-phone.png" width="230" alt="شاشة الدليل">
  <img src="docs/screenshots/task-detail.png" width="230" alt="تفاصيل مهمة مع أزرار الحالة">
  <img src="docs/screenshots/agents-full.png" width="230" alt="الوكلاء في الأقسام">
</p>

<p align="center"><sub>مرسومة من اختبار السكرين شوت بتاع التطبيق في الـCI، ببيانات النسخة التجريبية.</sub></p>

## الشاشات

| الشاشة | بتعرض إيه |
| --- | --- |
| النظرة العامة | أرقام، موافقات معلقة، آخر النشاط |
| المهام | بورد وقائمة، تحكم في الحالة، تفاصيل المهمة بالأدلة |
| الدليل | مرآة للقراءة فقط: الأعضاء والمهام وآخر revision مزامنة |
| الوكلاء | الوكلاء في كل قسم وحالة الاتصال والقدرات |
| الأقسام | الأقسام وأعضاؤها |
| التدقيق | سجل الأحداث بفلاتر |
| النماذج | إنشاء مهمة، طلب موافقة، إضافة وكيل، إضافة عضو، تغيير كلمة السر |
| الدخول | إيميل وكلمة سر، وجلسة بتوكن تحديث |

## المتطلبات

| الأداة | الإصدار | بتستخدم في إيه |
| --- | --- | --- |
| Node.js | 22 أو أحدث | الـAPI والاختبارات والبناء (`engines` في `package.json`) |
| PostgreSQL | 16 | قاعدة البيانات؛ `prisma migrate deploy` بتعمل الـschema |
| JDK | 17 | بناء تطبيق الأندرويد |
| Android SDK | platform 35، build-tools 35.0.0 | بناء تطبيق الأندرويد |

Docker بيغطي أول اتنين للتشغيل المحلي: `docker compose up --build` بيجيب PostgreSQL وNode مع بعض.

## التشغيل بـDocker

أمر واحد بيشغّل كل حاجة: PostgreSQL والـAPI والواجهة.

```bash
cp .env.example .env          # حط AUTH_JWT_SECRET (openssl rand -hex 32) و POSTGRES_PASSWORD و OWNER_PASSWORD
docker compose up --build     # http://localhost:3000
```

أول تشغيل بيعمل المهاجرات وينشئ حساب المالك من `.env` (`SEED_ON_START=false` بيتخطى الـseed). قاعدة البيانات في volume اسمه `db-data`، وتمسحها بـ`docker compose down -v` لو عايز تبدأ من الأول. الأسرار كلها في `.env` وهو مستثنى من git — مفيش أي سر جوه الصورة ولا في ملف الـcompose.

`POSTGRES_PASSWORD` ملهاش قيمة افتراضية: الـstack بيرفض يشتغل من غيرها، وقاعدة البيانات مفتوحة على `127.0.0.1` بس. **لو شغّلت نسخة قديمة من الـstack قبل كده**، الـvolume `db-data` بتاعك اتعمل بكلمة المرور الافتراضية القديمة: حطها في `POSTGRES_PASSWORD` قبل أول `docker compose up` جديد، وإلا الـAPI مش هيوصل للقاعدة. البديل هو `docker compose down -v` وكلمة مرور جديدة، وده بيمسح البيانات.

إعادة التشغيل مبقتش تلمس كلمة مرور المالك. بتتكتب من `OWNER_PASSWORD` بس لما `OWNER_PASSWORD_RESET=true` في التشغيل ده لوحده، والـreset ده كمان بينهي كل الجلسات المفتوحة.

## التشغيل المحلي

```bash
npm install
cp .env.example .env          # املأ القيم
npx prisma migrate deploy     # إنشاء المخطط
npm run seed                  # أقسام ووكلاء وأول مالك
npm run dev                   # http://localhost:3000
```

فحوصات:

```bash
npm test             # بناء + اختبارات وحدة وعقد
npm run typecheck
npm run db:validate
npm run lint         # ESLint
npm run format:check # Prettier
```

اختبارات `tests/` تكاملية على نشر شغال، وبتتخطى نفسها لو `API_BASE_URL` و`API_OWNER_EMAIL` و`API_OWNER_PASSWORD` مش مضبوطين.

## متغيرات البيئة

مفيش سر في المستودع. الأسماء بس، في `.env.example`:

| المتغير | الغرض |
| --- | --- |
| `DATABASE_URL` | اتصال PostgreSQL المجمّع للـAPI |
| `DATABASE_URL_UNPOOLED` | اتصال مباشر لمهاجرات Prisma |
| `AUTH_JWT_SECRET` | مفتاح توقيع HS256، ٣٢ حرف على الأقل |
| `AUTH_ACCESS_TOKEN_TTL_SECONDS` | عمر توكن الوصول، بين ٩٠٠ و١٨٠٠ ثانية |
| `AUTH_REFRESH_TOKEN_TTL_DAYS` | عمر توكن التحديث، من ١ لـ٩٠ يوم |
| `OWNER_EMAIL` / `OWNER_DISPLAY_NAME` / `OWNER_PASSWORD` | إنشاء أول مالك. `OWNER_PASSWORD` بتتستخدم وقت إنشاء الحساب، وفي إعادة التشغيل بس مع `OWNER_PASSWORD_RESET=true` |
| `OWNER_PASSWORD_RESET` | `true` لتشغيل واحد بس: بتعيد كتابة كلمة مرور المالك من `OWNER_PASSWORD` وبتنهي كل الجلسات المفتوحة. وهي `false`، إعادة التشغيل بتسيب الكلمة اللي اتغيرت جوه التطبيق زي ما هي |
| `POSTGRES_PASSWORD` | كلمة مرور قاعدة البيانات في `docker-compose.yml`. إلزامية وبدون افتراضي. حروف وأرقام بس، لأنها بتتحط جوه رابط الاتصال. ولو عندك volume `db-data` قديم، لازم الكلمة اللي اتعمل بيها |
| `APP_BASE_URL` | العنوان العام اللي بيستخدمه manifest التحديث |
| `PORT` / `APP_ENV` / `LOG_LEVEL` | إعدادات تشغيل |
| `TRUST_PROXY` | `true` ورا reverse proxy موثوق بيحدد `X-Forwarded-For`، عشان الـrate limiter يحسب على عنوان العميل. الافتراضي false: الهيدر قيمته بيكتبها اللي بيبعت. |
| `DIRECTORY_BASE_URL` / `DIRECTORY_INTEGRATION_KEY` | كونكتور الدليل: مصدر الـsnapshot |
| `DIRECTORY_SYNC_PASSWORD` / `DIRECTORY_SYNC_DATABASE_URL` | بيانات الدور المحدود اللي بيملك جداول المرآة |
| `DIRECTORY_PRIVATE_AGENTS` / `AVATAR_TOKEN_SECRET` / `INIT_TOKEN` | أعضاء خاصين، روابط صور موقعة، وحاجز مهاجرة مرة واحدة |
| `UPDATE_VERSION_CODE` / `UPDATE_VERSION_NAME` / `UPDATE_APK_FILE` | بيكتبها `scripts/publish-update.mjs` ويقراها manifest التحديث |

## الـAPI

المخطط التفاعلي: `GET /api/openapi.json` (OpenAPI 3 من `api/openapi.ts`).

| المسار | الصلاحية |
| --- | --- |
| `GET /api/health` | بدون |
| `GET /api/v1/me` | `me.read` |
| `/api/v1/tasks` | `tasks.read` / `tasks.manage` / `tasks.archive` |
| `/api/v1/approvals` | `approvals.read` / `approvals.request` / `approvals.decide` |
| `/api/v1/agents` | `agents.read` / `agents.manage` |
| `/api/v1/departments` | `departments.read` / `departments.manage` |
| `/api/v1/users` | `users.read` / `users.manage` |
| `GET /api/v1/audit` | `audit.read` |
| `/api/v1/integration/directory` | `directory.read` / `directory.sync` |
| `/api/v1/auth/*` | عام / للحساب نفسه |

## تطبيق الأندرويد

`android/` تطبيق Kotlin + Jetpack Compose (minSdk 26، targetSdk 35) بواجهة عربية RTL، Room للتخزين المحلي، WorkManager لطابور المزامنة، وفحص تحديث داخلي على `/app-update.json`.

```bash
cd android
gradle :app:assembleDebug
gradle :app:testDebugUnitTest
```

`API_BASE_URL` وعنوان manifest التحديث ليهم قيمة افتراضية في `android/app/build.gradle.kts`، وتقدر تغيّرها من سطر الأوامر من غير ما تلمس الملف: `-Papp.apiBaseUrl=http://192.168.1.10:3000` و`-Papp.updateManifestUrl=https://…/app-update.json`.

معرّف التطبيق: `io.github.eslamhafez1412.teamops`.

**التوقيع.** المفتاح عمره ما بيكون جوه المستودع. بناء الإصدار بيقراه من البيئة و**بيقف برسالة واضحة** لو مش موجود، فمستحيل يطلع APK غير موقّع شكله جاهز للنشر؛ أما بناء الـdebug والـPR فمش محتاجين مفتاح خالص.

```bash
export ANDROID_KEYSTORE_PATH=/path/outside/the/repo/release.jks
export ANDROID_KEYSTORE_PASSWORD=…   # من مدير الباسوردات، مش ملف في الريبو
export ANDROID_KEY_ALIAS=…
export ANDROID_KEY_PASSWORD=…
gradle :app:assembleRelease
```

**مسار التحديث.** الـmanifest بيتقدّم من GitHub Pages والـAPK من GitHub Releases. سكربت `scripts/publish-update.mjs` بيكتب `app-update.json` جنب الـAPK وبيضبط متغيرات `UPDATE_*` الأربعة اللي الفنكشن بيقراها، ومعاها SHA-256 للـAPK — والتطبيق بيرفض تثبيت أي ملف مش مطابق. النشر مستني APK موقّع.

## شكل المستودع

```
api/            handlers ووحدات السيرفر (auth · rbac · audit · repos · services)
src/core/       منطق المجال الصافي: سير المهام، سياسة الموافقات، الأنواع
src/server.ts   نفس الـhandlers على Express للتشغيل المحلي
prisma/         المخطط والمهاجرات
db/directory-bridge/  SQL جداول المرآة
config/         بيانات الأقسام والوكلاء الأولية
public/         واجهة الويب
android/        تطبيق Kotlin + Compose
docs/           المعمارية، المصادقة، الصلاحيات، قاعدة البيانات، الصور
```

## ملاحظات أمان

- الأسرار من البيئة بس؛ `.env*` متجاهَل ما عدا ملف المثال.
- فشل الدخول متطابق دايماً (إيميل مش موجود، باسورد غلط، حساب موقوف)، والإيميل غير الموجود بيدفع نفس تكلفة التشفير.
- دور المرآة ممنوع من كل جداول المنجر، والكونكتور بيقرا بس وبيلمس جداوله هو.
- الطلبات المرفوضة بتتسجل حتى لو الطلب نفسه فشل.
- لو لقيت ثغرة، بلّغ عنها بشكل خاص زي ما هو مكتوب في [SECURITY.md](SECURITY.md) — مش في issue عام.

## مشاكل أول تشغيل

التطبيق بيفشل بصوت عالي عن قصد: إعداد ناقص بيوقف السيرفر بدل ما يشتغل نص-نص. دي الرسائل اللي هتقابلها غالبًا.

| العرض | السبب والحل |
| --- | --- |
| `Environment variable not found: DATABASE_URL` | Prisma بيقرا `.env` من جذر المستودع. ابدأ بـ `cp .env.example .env`. |
| `Error: P1001: Can't reach database server` | `DATABASE_URL` مش بيوصل لحاجة. شغّل PostgreSQL وراجع الهوست والبورت والبيانات. |
| `Error: P3005: The database schema is not empty` | شغّلت `migrate dev` على قاعدة فيها جداول. استخدم `npx prisma migrate deploy`، أو `npx prisma migrate reset` لقاعدة تجريبية. |
| الدخول بيرجّع `503 Authentication service is not configured.` | `AUTH_JWT_SECRET` ناقص أو أقل من ٣٢ حرف. اعمل واحد بـ `openssl rand -hex 32` وأعد التشغيل. |
| كلمة المرور اللي اتغيرت جوه التطبيق بترفض بعد إعادة التشغيل | نسخة قديمة كانت بتعيد كتابتها من `OWNER_PASSWORD` مع كل تشغيل. النسخة دي بتعمل كده بس مع `OWNER_PASSWORD_RESET=true`؛ سجّل دخول بالكلمة اللي اتحطت جوه التطبيق. |
| `docker compose up` بيقف بـ`set POSTGRES_PASSWORD in .env` | ملف الـcompose مبقتش فيه كلمة مرور افتراضية للقاعدة. حط `POSTGRES_PASSWORD` في `.env`؛ ولو عندك volume قديم، الكلمة اللي اتعمل بيها. |
| `npm run seed` بيقول `no owner credentials in env; skipped owner provisioning` | `OWNER_EMAIL` / `OWNER_PASSWORD` فاضيين. السكريبت بيقرا `.env`، فاملأهم هناك وشغّله تاني. |
| الدخول بيرجّع `401 Invalid email or password.` للحساب اللي لسه عملته | المالك ماتعملش (السطر اللي فوق)، أو الإيميل مختلف في حالة الحروف أو فيه مسافة. |
| `npm test` بيتخطى اختبارات التكامل | محتاجة نشر شغال: ظبط `API_BASE_URL` و `API_OWNER_EMAIL` و `API_OWNER_PASSWORD`. |
| Vercel: `No more than 12 Serverless Functions on Hobby` | مجلد `api/` فيه ملفات مسارات أكتر من حدود الخطة. وجّه كل الطلبات لفنكشن واحد (تطبيق Express كـhandler واحد) أو استخدم استضافة تانية. |
| أندرويد: `SDK location not found` | ظبط `ANDROID_HOME`، أو ضيف `sdk.dir=...` في `android/local.properties` (متجاهَل في git). |
| التطبيق مش بيفتح خالص / `connection refused` | `API_BASE_URL` لسه على هوست المثال. ابني بـ`-Papp.apiBaseUrl=http://<your-host>:3000` (دي الخاصية اللي `android/app/build.gradle.kts` بيقراها) أو غيّر القيمة الافتراضية هناك. |
| `/app-update.json` بيرجّع `503` | `UPDATE_VERSION_CODE` و `UPDATE_VERSION_NAME` و `UPDATE_APK_FILE` مش مضبوطين في البيئة دي. |
| مسارات `/api/v1/*` بترجّع `404` ورا راوتر سيرفرليس | مسار الـcatch-all مش موصول. وجّه `/api/:path*` للفنكشن الواحد (شوف `vercel.json`). |

## الترخيص

MIT — شوف [LICENSE](LICENSE). للمساهمة: [CONTRIBUTING.md](CONTRIBUTING.md)، وبتنطبق [مدونة السلوك](CODE_OF_CONDUCT.md).
