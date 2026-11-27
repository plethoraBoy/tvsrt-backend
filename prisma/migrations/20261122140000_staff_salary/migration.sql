-- SQLite migration: monthly staff salary for payroll reporting.

-- AlterTable
ALTER TABLE "User" ADD COLUMN "monthlySalary" REAL NOT NULL DEFAULT 0;
