-- جسر الدليل: ترقية آمنة (idempotent) لجداول المرآة — إضافات بس، مفيش DROP ولا تعديل لعمود موجود.
-- التعديل الوحيد عن نسخة الدليل: المعرّفات عندنا نص (cuid) مش uuid،
-- فـ target_id و manager_agent_id بقوا text (manager_agent_id بيشاور على "Agent"(id)).
-- أعمدة النسخة الأولى (role, department) بتفضل موجودة ومهملة — مفيش تعارض ومفيش مسح.

-- كلها إضافات: CREATE IF NOT EXISTS / ADD COLUMN IF NOT EXISTS. مفيش DROP ولا تعديل لأعمدة موجودة.

CREATE TABLE IF NOT EXISTS directory_link_log (
  id          bigserial PRIMARY KEY,
  directory_id   text NOT NULL,
  target_kind text NOT NULL DEFAULT 'user',
  target_id   text,
  method      text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE IF EXISTS directory_member
  ADD COLUMN IF NOT EXISTS kind              text,
  ADD COLUMN IF NOT EXISTS title             text,
  ADD COLUMN IF NOT EXISTS availability      text,
  ADD COLUMN IF NOT EXISTS avatar_version    text,
  ADD COLUMN IF NOT EXISTS manager_agent_id  text,
  ADD COLUMN IF NOT EXISTS link_method       text,
  ADD COLUMN IF NOT EXISTS linked_at         timestamptz;

ALTER TABLE IF EXISTS directory_member
  ADD COLUMN IF NOT EXISTS role_codes text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS dept_codes text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS is_private boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS revealed_at timestamptz,
  ADD COLUMN IF NOT EXISTS revealed_by text;

ALTER TABLE IF EXISTS directory_task
  ADD COLUMN IF NOT EXISTS project text,
  ADD COLUMN IF NOT EXISTS dept_codes text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS is_private boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS revealed_at timestamptz,
  ADD COLUMN IF NOT EXISTS revealed_by text;

CREATE OR REPLACE FUNCTION mq_norm_name(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT btrim(regexp_replace(
    lower(translate(regexp_replace(coalesce(t,''), '[ً-ٰٟـ]', '', 'g'), 'أإآٱىة', 'اااايه')),
    '\s+', ' ', 'g'));
$$;

GRANT SELECT, INSERT, UPDATE ON directory_snapshot, directory_member, directory_task, directory_link_log TO directory_sync;
GRANT USAGE, SELECT ON SEQUENCE directory_link_log_id_seq TO directory_sync;

-- فحص بعد التنفيذ:
-- SELECT column_name FROM information_schema.columns WHERE table_name='directory_member' ORDER BY 1;

-- الرجوع:
-- ALTER TABLE directory_member DROP COLUMN IF EXISTS kind, DROP COLUMN IF EXISTS title,
--   DROP COLUMN IF EXISTS availability, DROP COLUMN IF EXISTS avatar_version,
--   DROP COLUMN IF EXISTS manager_agent_id, DROP COLUMN IF EXISTS link_method,
--   DROP COLUMN IF EXISTS linked_at, DROP COLUMN IF EXISTS role_codes, DROP COLUMN IF EXISTS dept_codes;
-- ALTER TABLE directory_task DROP COLUMN IF EXISTS project;
-- ALTER TABLE directory_member DROP COLUMN IF EXISTS is_private, DROP COLUMN IF EXISTS revealed_at, DROP COLUMN IF EXISTS revealed_by;
-- ALTER TABLE directory_task DROP COLUMN IF EXISTS is_private, DROP COLUMN IF EXISTS revealed_at, DROP COLUMN IF EXISTS revealed_by;
-- DROP TABLE IF EXISTS directory_link_log;
-- DROP FUNCTION IF EXISTS mq_norm_name(text);
