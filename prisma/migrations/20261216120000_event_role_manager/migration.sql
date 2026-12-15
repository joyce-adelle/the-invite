-- "Admin" now means the platform's own administrators (users.role = 'super_admin').
-- The people who run one event are managers, so the event role ADMIN becomes
-- MANAGER and the guest flag created_by_admin becomes created_by_manager. Only
-- names change: every row keeps what it had, and no trigger or constraint
-- mentions either name.
ALTER TYPE "EventRole" RENAME VALUE 'ADMIN' TO 'MANAGER';
ALTER TABLE "guests" RENAME COLUMN "created_by_admin" TO "created_by_manager";
