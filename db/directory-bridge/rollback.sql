-- رجوع جسر الدليل: بيمسح جداول المرآة والدور بس. مفيش أي جدول من جداول التطبيق بيتلمس.
DROP TABLE IF EXISTS directory_task;
DROP TABLE IF EXISTS directory_member;
DROP TABLE IF EXISTS directory_snapshot;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directory_sync') THEN
    DROP ROLE directory_sync;
  END IF;
END $$;
