-- Phase 4.2: indexes on the fields every list and filter actually uses.
CREATE INDEX IF NOT EXISTS "Task_status_idx" ON "Task"("status");
CREATE INDEX IF NOT EXISTS "Task_departmentId_idx" ON "Task"("departmentId");
CREATE INDEX IF NOT EXISTS "Task_assigneeAgentId_idx" ON "Task"("assigneeAgentId");
CREATE INDEX IF NOT EXISTS "Task_assignedUserId_idx" ON "Task"("assignedUserId");
CREATE INDEX IF NOT EXISTS "Task_createdAt_idx" ON "Task"("createdAt" DESC);
CREATE INDEX IF NOT EXISTS "ApprovalRequest_status_idx" ON "ApprovalRequest"("status");
CREATE INDEX IF NOT EXISTS "ApprovalRequest_taskId_idx" ON "ApprovalRequest"("taskId");
CREATE INDEX IF NOT EXISTS "Agent_departmentId_idx" ON "Agent"("departmentId");
