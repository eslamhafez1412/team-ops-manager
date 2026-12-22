# منجر فريق العمل — Team Ops Manager

العربية · [English](README.md)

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
npm test          # بناء + اختبارات وحدة وعقد
npm run typecheck
npm run db:validate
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
| `OWNER_EMAIL` / `OWNER_DISPLAY_NAME` / `OWNER_PASSWORD` | إنشاء أول مالك مرة واحدة |
| `APP_BASE_URL` | العنوان العام اللي بيستخدمه manifest التحديث |
| `PORT` / `APP_ENV` / `LOG_LEVEL` | إعدادات تشغيل |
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

`API_BASE_URL` وعنوان manifest التحديث في `android/app/build.gradle.kts`، وتوقيع الإصدار بيقرا مسار keystore من البيئة، فمفيش توقيع بيحصل بالغلط في CI.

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

## الترخيص

MIT — شوف [LICENSE](LICENSE). للمساهمة: [CONTRIBUTING.md](CONTRIBUTING.md).
