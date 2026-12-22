-- جسر الدليل → التطبيق: جداول المرآة، إضافية بالكامل.
-- مفيش ALTER ولا DROP على أي جدول موجود. الرجوع في rollback.sql.

CREATE TABLE IF NOT EXISTS directory_snapshot (
  id          int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  rev         int NOT NULL,
  schema      text NOT NULL,
  payload     jsonb NOT NULL,
  fetched_at  timestamptz NOT NULL DEFAULT now()
);

-- manager_user_id مربوط بـ"User" عندنا: المفتاح نص (cuid) مش uuid،
-- والربط يدوي بس — المزامنة عمرها ما بتنشئ حساب.
CREATE TABLE IF NOT EXISTS directory_member (
  directory_id       text PRIMARY KEY,
  name            text NOT NULL,
  role            text,
  department      text,
  active          boolean NOT NULL DEFAULT true,
  manager_user_id text REFERENCES "User"(id) ON DELETE SET NULL,
  synced_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS directory_task (
  directory_id          text PRIMARY KEY,
  title              text NOT NULL,
  status             text,
  status_code        text NOT NULL,
  assignee_directory_id text,
  assignee_name      text,
  department         text,
  due_at             date,
  updated_at         timestamptz,
  gone               boolean NOT NULL DEFAULT false,
  synced_at          timestamptz NOT NULL DEFAULT now()
);

-- دور المزامنة: يقدر يكتب في المرآة بس، وممنوع من جداول التطبيق الأصلية.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directory_sync') THEN
    CREATE ROLE directory_sync NOLOGIN;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO directory_sync;
GRANT SELECT, INSERT, UPDATE ON directory_snapshot, directory_member, directory_task TO directory_sync;
REVOKE ALL ON "User", "ApprovalRequest", "AuditEvent", "Task", "Department", "Agent" FROM directory_sync;
