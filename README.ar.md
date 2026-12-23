# منجر فريق العمل · Team Ops Manager

العربية · [English](README.md)

[![Core checks](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/core-checks.yml/badge.svg)](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/core-checks.yml)
[![Android CI](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/android.yml/badge.svg)](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/android.yml)
[![Integration](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/integration.yml/badge.svg)](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/integration.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)](package.json)

**المشرف:** Eslam Hafez

السيرفر هو المنتج: كل القواعد (انتقالات حالة المهمة، الموافقات، RBAC، الأوديت) عايشة عليه، وتطبيق الأندرويد واجهة رفيعة فوق الـAPI بتاعه، وصفحة الويب للدخول والقراءة وتغيير كلمة السر.

## بداية سريعة

```bash
git clone https://github.com/eslamhafez1412/team-ops-manager.git
cd team-ops-manager
cp .env.example .env
# بعدين املأ تلات قيم في .env:
#   AUTH_JWT_SECRET    32 حرف على الأقل (openssl rand -hex 32)
#   POSTGRES_PASSWORD  حروف وأرقام بس، لأنه بيدخل في URL
#   OWNER_PASSWORD     كلمة السر اللي أول حساب مالك هيتعمل بيها
docker compose up --build
```

وبعدين افتح http://localhost:3000.

`docker compose up` مش بيقوم من غير التلات قيم دول. ملف الـcompose بيعلّم على كل واحدة إنها مطلوبة (`${VAR:?}`)، والقيمة الفاضية بتتحسب ناقصة، فنسخ `.env.example` لوحده مش كفاية: الـstack بيقف قبل ما يتبني أي حاجة.

المهاجرات والـseed بيشتغلوا لوحدهم. الكونتينر بيعمل `prisma migrate deploy`، وبعدين ينشئ الأقسام والوكلاء وحساب المالك من `config/` وقيم `.env` (`SEED_ON_START`، مفتوح افتراضيًا). مفيش خدمات خارجية مطلوبة: لا S3 ولا SMTP ولا OAuth ولا حساب push.

المسار ده متجرب في الـCI. الـjob اللي اسمه `docker compose up` في `.github/workflows/integration.yml` بيكتب `.env` بنفس التلات متغيرات، ويشغّل `docker compose up -d --build`، ويستنى `http://localhost:3000/api/health` يرد، ويتأكد إن `/` بيرجّع صفحة HTML و`/login` بيرد `200`، وبعدين بيدخل بحساب المالك اللي جاي من `.env`. الدخول ده هو اللي بيثبت إن المهاجرات والـseed اشتغلوا.

### من غير Docker

```bash
npm install
cp .env.example .env          # املأ القيم
npx prisma migrate deploy     # إنشاء المخطط
npm run seed                  # أقسام ووكلاء وأول مالك
npm run dev                   # http://localhost:3000
```

المسار ده محتاج Node.js 22 أو أحدث (`engines` في `package.json`) وPostgreSQL 16. وبناء تطبيق الأندرويد محتاج JDK 17 وAndroid SDK على compile SDK 35.

### الفحوصات

```bash
npm test             # بناء + اختبارات وحدة وعقد
npm run typecheck    # أنواع الـAPI والـcore
npm run db:validate  # مخطط Prisma
npm run lint         # ESLint
npm run format:check # Prettier
```

اختبارات HTTP في `tests/` تكاملية على نشر شغال، وبتتخطى نفسها لو `API_BASE_URL` و`API_OWNER_EMAIL` و`API_OWNER_PASSWORD` مش مضبوطين.

### تطبيق الأندرويد

`android/` تطبيق Kotlin وJetpack Compose (minSdk 26 وtargetSdk 35) بواجهة عربية RTL، وRoom لقاعدة البيانات المحلية، وWorkManager لطابور المزامنة، وفحص تحديث من جوه التطبيق على `/app-update.json`.

```bash
cd android
./gradlew :app:assembleDebug        # APK للتطوير
./gradlew :app:testDebugUnitTest    # Robolectric: الإقلاع والشاشات المرسومة
```

العنوانين لهم قيمة افتراضية في `android/app/build.gradle.kts` وتقدر تغيّرها من سطر الأوامر من غير ما تعدّل الملف: `-Papp.apiBaseUrl=http://192.168.1.10:3000` و`-Papp.updateManifestUrl=https://…/app-update.json`.

**التوقيع.** المفتاح عمره ما بيكون في المستودع. بناء الـrelease بيقراه من البيئة (`ANDROID_KEYSTORE_PATH` و`ANDROID_KEYSTORE_PASSWORD` و`ANDROID_KEY_ALIAS` و`ANDROID_KEY_PASSWORD`)، فمستحيل يطلع APK غير موقّع شكله جاهز للنشر؛ وبناءات التطوير والـpull requests مش محتاجة مفتاح خالص.

**خلاصة التحديث.** `scripts/publish-update.mjs` بيكتب الـAPK والـmanifest مع بعض، وبيظبط المتغيرات الأربعة `UPDATE_*` اللي دالة الـmanifest بتقراها، ومنها SHA-256 للـAPK. التطبيق بيرفض يثبّت أي تحميل مش مطابق.

## المعمارية

```mermaid
flowchart TB
  subgraph Clients
    A["تطبيق أندرويد<br/>Kotlin · Compose · Room · WorkManager"]
    B["واجهة الويب<br/>public/index.html"]
  end
  subgraph API["API (Express handlers, serverless)"]
    C["طبقة HTTP<br/>request id · security headers"]
    D["المصادقة<br/>توكن وصول + تحديث"]
    E["RBAC<br/>مصفوفة صلاحيات"]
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

- **السيرفر هو المنتج.** القواعد دوال نقية في `src/core/`: انتقالات حالة المهمة وشروطها في `src/core/task-workflow.ts`، ومين يشوف أنهي مهمة في `src/core/task-visibility.ts`، وقرار الموافقة المخصص للمالك في `src/core/approval-policy.ts`. والـAPI بيطبّقها: `api/_lib/services/task-service.ts` بيحوّل الرؤية لفلتر استعلام ويكتب سطور أوديت المهام، و`api/_lib/services/approval-service.ts` بيضيف قواعد قاعدة البيانات فوق سياسة الموافقة ويكتب سطور أوديت الموافقات، و`api/_lib/rbac.ts` فيه مصفوفة الصلاحيات وبيسجّل كل طلب مرفوض كـ`authz.denied`. نفس وحدات الـhandlers بتشتغل على Vercel، function لكل ملف تحت `api/`، وعلى Express جوه الكونتينر عن طريق `src/server.ts` (`Dockerfile`).
- **الأندرويد واجهة رفيعة.** `android/app/src/main/java/io/github/eslamhafez1412/teamops/data/Api.kt` HTTP وJSON بس، من غير أي قواعد مجال. التغيير اللي بيتعمل بدون نت بيتحط في طابور في Room وWorkManager (`data/local/OfflineRepository.kt` و`sync/SyncWorker.kt`) ويتعاد إرساله عبر نفس الـAPI، فالكاش عمره ما بيتعامل كحقيقة: أي تعارض 409 بيرجّع التحميل من السيرفر.
- **كل قاعدة بيوريها العميل هي نسخة من قاعدة على السيرفر، والنسخ مش كلها مطابقة.** جراف الانتقالات مطابق. الفحص القبلي للإكمال أوسع: أي موافقة حالتها `APPROVED` بتتحسب، وشرط المالك-بس مش متفحص. وبوابات الأدوار بتختلف مع المصفوفة في الاتجاهين: زراير الوكيل والعضو بتروح لـ`OWNER` و`COORDINATOR`، والسيرفر بيدي `OWNER` و`MANAGER` إدارة الوكلاء و`OWNER` بس إدارة الحسابات، وزرار المهمة الجديدة مستخبي عن `DEPARTMENT_MANAGER` اللي المصفوفة بتسمح له. مفيش نسخة من دول بتغيّر حالة السيرفر؛ الـhandler بتاع السيرفر بس هو اللي بيغيّر.
- **الويب للدخول والقراءة وتغيير كلمة السر.** `public/index.html` بيعمل بالظبط 3 POSTs، `/api/v1/auth/login` و`/api/v1/auth/change-password` و`/api/v1/auth/logout`، وبيقرا المهام والموافقات والوكلاء والأقسام والمستخدم الحالي بـGET. كتاباته كلها POSTs مصادقة، ومفيش ولا واحدة منهم بتنشئ أو تعدّل أو تحذف مهمة أو وكيل أو قسم.

**ضمانات**

- كل تحديث لمهمة أو لطلب موافقة شايل `version`؛ اللي بيقرا نسخة أقدم بياخد `409` بدل ما يغطي على الأحدث بصمت ([docs/DATABASE.md](docs/DATABASE.md)).
- أي تغيير في حساب أو وكيل أو قسم أو مهمة أو موافقة بيكتب سطر أوديت فيه `actor` و`action` و`entity` وتفاصيل `before`/`after` والوقت، والطلب المرفوض بيكتب سطر كمان.
- مرآة الدليل اختيارية وقراءة بس: بتفضل مقفولة لحد ما `DIRECTORY_BASE_URL` والدور المقيّد بتاعها يتظبطوا، والدور ده ممنوع من كل جدول في المنجر ([docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)).

الموديل في [docs/DATABASE.md](docs/DATABASE.md): المهمة بمسؤول ومخرج مطلوب ومعايير قبول وأولوية وموعد تسليم؛ والقسم فيه ناس ووكلاء ومهام؛ والوكيل بسجل فيه المزوّد والدور والقدرات وحالة الاتصال.

### مسار الطلب

```mermaid
flowchart TD
  R[طلب] --> T{"توكن Bearer صالح؟"}
  T -- لأ --> X1["401"]
  T -- نعم --> U{"الحساب نشط؟"}
  U -- لأ --> X2["403"]
  U -- نعم --> V{"إصدار التوكن حالي؟"}
  V -- لأ --> X3["401"]
  V -- نعم --> P{"الصلاحية ممنوحة<br/>للمسار ده؟"}
  P -- لأ --> X4["403 + سطر أوديت authz.denied"]
  P -- نعم --> H[الـhandler بيشتغل]
  H --> AU["سطر أوديت بيتكتب"]
```

المصفوفة نفسها في [docs/RBAC.md](docs/RBAC.md): المسار، والصلاحية، والأدوار.

### الـAPI

المخطط التفاعلي: `GET /api/openapi.json` (OpenAPI 3، متولّد من `api/openapi.ts`).

| المسار | البوابة |
| --- | --- |
| `GET /api/health` | مفيش |
| `GET /api/v1/me` | مصادقة بس |
| `GET /api/v1/tasks` | مصادقة؛ والقائمة متقيّدة بالمهام اللي المستخدم يقدر يشوفها |
| `POST`, `PATCH /api/v1/tasks` | `tasks.manage` |
| `DELETE /api/v1/tasks` | `tasks.archive` |
| `GET /api/v1/approvals` | مصادقة؛ ومتقيّدة بمهام المستخدم |
| `POST /api/v1/approvals` | `approvals.request` |
| `PATCH /api/v1/approvals` | `approvals.decide` |
| `GET /api/v1/agents` | مصادقة؛ والوكيل الخاص بيتعرض للمالك بس |
| `POST`, `PATCH`, `DELETE /api/v1/agents` | `agents.manage` |
| `GET /api/v1/departments` | مصادقة بس |
| `POST /api/v1/departments` | `departments.create` |
| `PATCH /api/v1/departments` | `departments.update` |
| `DELETE /api/v1/departments` | `departments.delete` |
| `GET /api/v1/users` | `users.read` |
| `POST`, `PATCH`, `DELETE /api/v1/users` | `users.manage` |
| `GET /api/v1/audit` | `audit.read` |
| `GET /api/v1/integration/directory`, `POST ?mode=sync` | `OWNER` أو `COORDINATOR`، متفحصة في الـhandler؛ و`mode=reveal` لـ`OWNER` بس |
| `POST /api/v1/auth/login`, `refresh`, `logout`, `change-password` | عام / ذاتي |

أي مسار مكتوب عليه «مصادقة» لسه بيتقيّد في الـservice: قائمة المهام وقائمة الموافقات والوكلاء الخاصين بيتفلتروا حسب المستخدم، مش حسب العميل. وأسماء الصلاحيات اللي فوق هي اللي الـhandler بيطلبها من RBAC، والرفض هناك بيكتب سطر `authz.denied`.

### صور الشاشات

<p align="center">
<img src="docs/screenshots/office-phone.png" width="230" alt="شاشة مرآة الدليل">
<img src="docs/screenshots/task-detail.png" width="230" alt="تفاصيل مهمة بأزرار الحالة">
<img src="docs/screenshots/agents-full.png" width="230" alt="الوكلاء في كل قسم">
</p>

<p align="center"><sub>مرسومة باختبار الشاشات بتاع التطبيق نفسه في الـCI، ببيانات العيّنة بتاعة الـstarter.</sub></p>

### ملاحظات أمان

- الأسرار من البيئة بس؛ `.env` و`.env.*` مستثنيين من git ما عدا ملف المثال.
- فشل الدخول مش بيتميز (إيميل مش موجود، كلمة سر غلط، حساب غير نشط) والإيميل غير الموجود بيدفع نفس تكلفة الهاش بتاع الإيميل الموجود.
- دور المرآة بتاع الدليل ممنوع من كل جدول في المنجر (`REVOKE ALL` في `db/directory-bridge/schema.sql`)؛ والموصّل بيقرا بس وبيلمس جدول المرآة بتاعته هو بس.
- الطلبات المرفوضة بتتسجل كـ`authz.denied` حتى لو الطلب نفسه فشل.
- لقيت ثغرة؟ بلّغ عنها بشكل خاص زي ما [SECURITY.md](SECURITY.md) بيقول؛ من فضلك ما تفتحش issue عام.

## شكل المستودع

| المسار | إيه هو |
| --- | --- |
| `api/` | السيرفر: الـhandlers (`api/v1/*`)، المصادقة والتوكنات، RBAC، خدمات ومستودعات المجال، ومرآة الدليل |
| `src/` | القواعد ونقطة الدخول: `src/core/` (سير عمل المهمة، الرؤية، سياسة الموافقة، الأنواع)، وحارس بيئة الإقلاع، و`src/server.ts` سيرفر Express اللي بيركّب نفس الـhandlers |
| `android/` | عميل الأندرويد: Kotlin وCompose، وعميل HTTP، وكاش Room، وعامل مزامنة WorkManager |
| `public/` | صفحة الويب: `index.html` ستاتيك واحدة، JavaScript عادي، بتتقدم من السيرفر ومن Vercel |
| `prisma/` | مخطط PostgreSQL ومهاجرات Prisma |
| `db/directory-bridge/` | SQL بتاع جداول المرآة للقراءة فقط والدور المقيّد |
| `config/` | الأقسام والوكلاء اللي الـseed بينشئهم |
| `scripts/` | الـseed وناشر تحديث الـAPK |
| `tests/` | مجموعة الاختبارات اللي ورا `npm test` |
| `docs/` | ملاحظات المعمارية والمصادقة وRBAC وقاعدة البيانات، وصور الشاشات |
| `docker-compose.yml` | PostgreSQL 16 مع صورة التطبيق؛ قاعدة البيانات مفتوحة على `127.0.0.1:5432` بس، والتطبيق على `:3000` |

## تدفق المصادقة

```mermaid
sequenceDiagram
  autonumber
  participant C as العميل
  participant A as الـAPI
  participant D as قاعدة البيانات
  C->>A: POST /api/v1/auth/login {email, password}
  A->>D: تحميل المستخدم والتحقق من هاش scrypt
  A-->>C: توكن وصول (15-30 دقيقة) + توكن تحديث (30 يوم)
  C->>A: GET /api/v1/tasks · Authorization: Bearer …
  A->>A: التحقق من التوقيع وتحميل المستخدم وفحص الصلاحية
  A-->>C: 200
  Note over C,A: توكن الوصول انتهى
  C->>A: POST /api/v1/auth/refresh {refreshToken}
  A->>D: البحث بهاش التوكن وتدويره
  A-->>C: توكن وصول جديد + توكن تحديث جديد
  Note over A,D: إعادة استخدام توكن تحديث مُدار بتلغي كل توكنات التحديث الحية للحساب
  C->>A: POST /api/v1/auth/logout · Bearer access token
  A->>D: الـjti بتاع التوكن بيتحط في denylist لحد الـexp بتاعه
  A-->>C: 200 { revoked }
```

حسابات محلية بس: هاشات كلمات سر بـscrypt، وتوكنات وصول HS256 السيرفر بيقصّر عمرها على 15-30 دقيقة، وتوكنات تحديث بتتدوّر ومحفوظ منها هاش SHA-256 بس. توكن التحديث بيعيش 30 يوم افتراضيًا، والسيرفر بيقصّر القيمة المضبوطة على 1-90.

**صفحة الويب استثناء:** بتبعت `X-Client-Type: web` وقت الدخول عشان تاخد توكن وصول بس؛ وأي عميل تاني (أندرويد، curl) بياخد توكن تحديث. مفيش طريقة عند الصفحة تلغي توكن تحديث، فمش بتاخده أصلًا — وبالتالي سكريبت على الصفحة مش هيقدر ياخد جلسة ٣٠ يوم — والمستخدم بيسجّل دخول تاني لما توكن الوصول ينتهي. قيمة الهيدر بتتقارن بعد trim وتحويل لحروف صغيرة، فـ`Web` بتتحسب ويب. وكل تسجيل دخول بيصدر توكن تحديث بيكتب سطر لوج واحد فيه قيمة الهيدر (أو `missing`)، فالصفحة اللي تنسى الهيدر تبان مش تعدّي في صمت.

تسجيل الخروج بينهي توكن الوصول نفسه: السيرفر بيحط الـ`jti` بتاعه في denylist لحد اللحظة اللي كان هينتهي فيها، فالتوكن بيبطّل يشتغل على طول بدل ما يستنى الـ15-30 دقيقة بتوعه. وأي عميل بيحتفظ بتوكن تحديث، زي تطبيق الأندرويد، بيبعته في الـbody والسيرفر بيلغيه هو كمان. والصفحة بتمسح نسختها المحلية الأول في الحالتين، فأي نداء بيفشل ما بيسيبهاش داخلة.

الدخول بيتقفل 15 دقيقة بعد 5 كلمات سر غلط. الحساب المقفول بيرد نفس الـ`401` العام لأي حد ما يعرفش كلمة السر، واللي بيدخل كلمة السر الصح بس هو اللي بيشوف `429 LOCKED`. ولما القفل ينتهي العدّاد يبدأ من الأول، فأول غلطة بعده ما بتقفلش الحساب تاني. والـrate limiter اللي قدامه بيعتمد على عنوان الاتصال نفسه، مش على `X-Forwarded-For` إلا لو `TRUST_PROXY` بيقول إن فيه proxy بيحط الهيدر ده.

تغيير كلمة السر بيلغي كل توكنات التحديث بتاعة الحساب وبيزوّد إصدار التوكن، فكل توكن وصول اتطلع قبله بيموت.

## متغيرات البيئة

مفيش سر في المستودع. الأسماء بس، في `.env.example`:

| المتغير | الغرض |
| --- | --- |
| `POSTGRES_USER`, `POSTGRES_DB` | مستخدم قاعدة البيانات واسمها في `docker-compose.yml`. الافتراضي `teamops` و`team_ops_manager` |
| `POSTGRES_PASSWORD` | كلمة سر قاعدة البيانات في `docker-compose.yml`. مطلوبة، ومن غير قيمة افتراضية. حروف وأرقام بس، لأنها بتدخل في URL الاتصال. ولو فيه `db-data` موجود، لازم تكون نفس كلمة السر اللي الـvolume اتعمل بيها |
| `POSTGRES_PORT` | بورت الجهاز اللي قاعدة البيانات بتتفتح عليه، افتراضيًا `5432`، ومربوط على `127.0.0.1` بس |
| `DATABASE_URL` | اتصال PostgreSQL المجمّع اللي الـAPI بيستخدمه |
| `DATABASE_URL_UNPOOLED` | اتصال مباشر بتستخدمه مهاجرات Prisma |
| `AUTH_JWT_SECRET` | مفتاح توقيع HS256، 32 حرف على الأقل. مطلوب |
| `AUTH_ACCESS_TOKEN_TTL_SECONDS` | عمر توكن الوصول، بيتقصّر على 900-1800 |
| `AUTH_REFRESH_TOKEN_TTL_DAYS` | عمر توكن التحديث، بيتقصّر على 1-90 |
| `OWNER_EMAIL`, `OWNER_DISPLAY_NAME`, `OWNER_PASSWORD` | تأسيس أول حساب مالك. `OWNER_PASSWORD` مطلوبة وبتُستخدم وقت إنشاء الحساب، وعند إعادة التشغيل بس مع `OWNER_PASSWORD_RESET=true` |
| `OWNER_PASSWORD_RESET` | `true` لتشغيل واحد بس: بيعيد كتابة كلمة سر المالك من `OWNER_PASSWORD` وبينهي كل الجلسات المفتوحة. ولو `false`، إعادة التشغيل بتسيب كلمة السر اللي اتغيرت من جوه التطبيق زي ما هي |
| `SEED_ON_START` | `true` افتراضيًا في `docker-compose.yml`: الكونتينر بيشغّل الـseed عند الإقلاع |
| `APP_BASE_URL` | العنوان العام الأساسي اللي بيستخدمه manifest التحديث واللينكات اللي بيرجّعها |
| `PORT` | بورت الجهاز اللي التطبيق بيتفتح عليه، افتراضيًا `3000` |
| `APP_ENV`, `NODE_ENV` | `production` بتخلي فحص الإقلاع صارم؛ وأي اسم منهم بيقول production بيتحسب. وستاك الـcompose بيحط الاتنين `development` |
| `LOG_LEVEL` | مستوى اللوج. افتراضيًا `info` في production و`debug` غير كده |
| `TRUST_PROXY` | `true` ورا proxy بيحط `X-Forwarded-For`، فالـrate limiter يعتمد على عنوان العميل بدل عنوان الاتصال. مقفول افتراضيًا: الهيدر غير كده قيمة الكاتب بيكتبها |
| `DIRECTORY_BASE_URL`, `DIRECTORY_INTEGRATION_KEY` | موصّل الدليل الاختياري: مصدر اللقطة |
| `DIRECTORY_SYNC_PASSWORD`, `DIRECTORY_SYNC_DATABASE_URL` | بيانات الدور المقيّد اللي بيملك جداول المرآة |
| `DIRECTORY_PRIVATE_AGENTS`, `AVATAR_TOKEN_SECRET`, `INIT_TOKEN` | الأعضاء الخاصين، ولينكات الصور الموقّعة، وحارس التشغيل الواحد على وضعي `migrate` و`verify` بتوع الدليل |
| `UPDATE_VERSION_CODE`, `UPDATE_VERSION_NAME`, `UPDATE_APK_FILE`, `UPDATE_APK_SHA256` | بيكتبها `scripts/publish-update.mjs`، وبيقراها manifest التحديث |

## مشاكل أول تشغيل

أول تشغيل بيفشل بصوت عالي بالقصد: أي إعداد ناقص بيوقف السيرفر بدل ما يشتغل نصّ نص. دي الرسايل اللي غالبًا هتقابلها.

| العرض | السبب والحل |
| --- | --- |
| `Environment variable not found: DATABASE_URL` | Prisma بيقرا `.env` من جذر المستودع. اعمل `cp .env.example .env` الأول. |
| `Error: P1001: Can't reach database server` | `DATABASE_URL` بيشاور على حاجة مش موجودة. شغّل PostgreSQL واتأكد من الهوست والبورت والبيانات. |
| `Error: P3005: The database schema is not empty` | `migrate dev` على قاعدة فيها جداول بالفعل. استخدم `npx prisma migrate deploy`، أو صفّر قاعدة throwaway بـ`npx prisma migrate reset`. |
| `docker compose up` بيقف بـ`set POSTGRES_PASSWORD in .env` | ملف الـcompose مبيجيبش كلمة سر افتراضية. حط `POSTGRES_PASSWORD` في `.env`؛ ولو فيه volume قديم، حط كلمة السر اللي الـvolume اتعمل بيها. |
| الدخول بيرد `503 Authentication service is not configured.` | `AUTH_JWT_SECRET` ناقص أو أقل من 32 حرف. سيرفر Express بيرفض يقلع لو ناقص، وبيحذّر لو قصير، وبعدها كل دخول بيترفض بالـ503 ده. ولّد مفتاح بـ`openssl rand -hex 32`. |
| كلمة السر اللي اتغيرت من جوه التطبيق بترفض بعد إعادة التشغيل | نسخة قديمة كانت بتعيد كتابة كلمة السر من `OWNER_PASSWORD` كل تشغيل. النسخة دي بتعمل كده بس مع `OWNER_PASSWORD_RESET=true`؛ ادخل بكلمة السر اللي اتحطت من جوه التطبيق. |
| `npm run seed` بيطبع `no owner credentials in env; skipped owner provisioning` | `OWNER_EMAIL` أو `OWNER_PASSWORD` فاضيين. الـseed بيقرا `.env`، فاملأهم هناك وشغّله تاني. |
| الدخول بيرد `401 Invalid email or password.` للحساب اللي لسه عامل له seed | المالك مااتعملش (السطر اللي فوق)، أو الإيميل مختلف في الحروف الكبيرة/الصغيرة أو فيه مسافات. |
| `npm test` بيتخطى اختبارات التكامل | محتاجة نشر شغال: اضبط `API_BASE_URL` و`API_OWNER_EMAIL` و`API_OWNER_PASSWORD`. |
| أندرويد: `SDK location not found` | اضبط `ANDROID_HOME`، أو ضيف `sdk.dir=...` في `android/local.properties` وهو مستثنى من git. |
| تطبيق الأندرويد مش بيفتح، أو الاتصال بيترفض | `API_BASE_URL` لسه بيشاور على هوست المثال. ابني بـ`-Papp.apiBaseUrl=http://<your-host>:3000`، وهو الخاصية اللي `android/app/build.gradle.kts` بيقراها، أو غيّر الافتراضي هناك. |
| `/app-update.json` بيرد `503` | `UPDATE_VERSION_CODE` و`UPDATE_VERSION_NAME` و`UPDATE_APK_FILE` و`UPDATE_APK_SHA256` مش مضبوطين في البيئة دي. |
| نشر Vercel على خطة Hobby بيقف عند حد الـfunctions | `api/` فيه 15 ملف route وVercel بيعمل function لكل ملف؛ وخطة Hobby بتسمح بـ12 في النشر الواحد. النشر هنا محتاج إما تخطيط function واحد (مثلًا Express كـhandler واحد) أو هوست تاني. |

## الترخيص

MIT. شوف [LICENSE](LICENSE). المساهمات: [CONTRIBUTING.md](CONTRIBUTING.md)، تحت [Code of Conduct](CODE_OF_CONDUCT.md).
