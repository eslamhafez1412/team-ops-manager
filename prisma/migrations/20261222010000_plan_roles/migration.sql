-- Phase 1.2: the three roles the plan names, added to the existing enum.
-- The four existing roles are untouched.
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'AUDITOR';
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'DEPARTMENT_MANAGER';
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'MANAGER';
