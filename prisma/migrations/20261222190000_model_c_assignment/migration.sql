-- Model C (assignment, visibility, accountability)
--
-- 1. A task may be assigned to a person only, an agent only, or both.
--    The agent column therefore has to accept NULL.
-- 2. A department manager is linked to the department they manage, so task
--    visibility can be scoped to that department instead of "everything".

ALTER TABLE "Task" ALTER COLUMN "assigneeAgentId" DROP NOT NULL;

ALTER TABLE "User" ADD COLUMN "departmentId" TEXT;

ALTER TABLE "User"
  ADD CONSTRAINT "User_departmentId_fkey"
  FOREIGN KEY ("departmentId") REFERENCES "Department"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "User_departmentId_idx" ON "User"("departmentId");
