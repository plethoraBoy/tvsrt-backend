-- PostgreSQL migration: monthly staff salary for payroll reporting.

-- AlterTable
ALTER TABLE "User" ADD COLUMN "monthlySalary" DECIMAL(12,2) NOT NULL DEFAULT 0;
