/**
 * Canonical 164-item enterprise navigation and resource catalog.
 *
 * This file is the single source of truth for:
 *  - the recommended 13-section navigation structure,
 *  - route allocation (existing routes are reused; new routes are /enterprise/*),
 *  - required permission for every screen,
 *  - generic resource field schemas used by both the API and the web workspace,
 *  - workflow metadata for resources with real side effects.
 *
 * Do not duplicate this catalogue in page components. Backend owns an explicit
 * mirror registry for validation; a parity test compares the key sets.
 */

export const ENTERPRISE_SECTIONS = [
  { id: "overview", label: "OVERVIEW", labelKey: "app.groups.overview" },
  { id: "serviceOperations", label: "SERVICE OPERATIONS", labelKey: "app.groups.serviceOperations" },
  { id: "kitchenOperations", label: "KITCHEN OPERATIONS", labelKey: "app.groups.kitchen" },
  { id: "inventoryProcurement", label: "INVENTORY & PROCUREMENT", labelKey: "app.groups.inventory" },
  { id: "financeAccounting", label: "FINANCE & ACCOUNTING", labelKey: "app.groups.finance" },
  { id: "customerMarketing", label: "CUSTOMER & MARKETING", labelKey: "app.groups.customers" },
  { id: "workforce", label: "PEOPLE & WORKFORCE", labelKey: "app.groups.workforce" },
  { id: "multiBranch", label: "MULTI-BRANCH MANAGEMENT", labelKey: "app.groups.multiBranch" },
  { id: "reportsBi", label: "REPORTS & BUSINESS INTELLIGENCE", labelKey: "app.groups.reportsBi" },
  { id: "auditGovernance", label: "AUDIT & GOVERNANCE", labelKey: "app.groups.auditGovernance" },
  { id: "automationWorkflows", label: "AUTOMATION & WORKFLOWS", labelKey: "app.groups.automation" },
  { id: "integrationsConnectivity", label: "INTEGRATIONS & CONNECTIVITY", labelKey: "app.groups.integrations" },
  { id: "systemAdministration", label: "SYSTEM ADMINISTRATION", labelKey: "app.groups.system" },
] as const;

export type EnterpriseSectionId = (typeof ENTERPRISE_SECTIONS)[number]["id"];
export type EnterpriseSurface = "existing" | "resource" | "report" | "system" | "action";

export type EnterpriseFieldType =
  | "text"
  | "textarea"
  | "number"
  | "currency"
  | "date"
  | "datetime"
  | "select"
  | "boolean"
  | "json"
  | "branch"
  | "employee"
  | "customer"
  | "ingredient"
  | "menuItem";

export interface EnterpriseField {
  name: string;
  label: string;
  type: EnterpriseFieldType;
  required?: boolean;
  options?: readonly string[];
  source?: "branches" | "users" | "customers" | "ingredients" | "menuItems";
}

export interface EnterpriseNavItem {
  /** Stable key used in navigation, theming, API paths and i18n keys. */
  key: string;
  label: string;
  labelKey: string;
  descriptionKey: string;
  section: EnterpriseSectionId;
  surface: EnterpriseSurface;
  route: string;
  permission: string;
  fields: readonly EnterpriseField[];
  columns: readonly string[];
  workflow?: string;
  reportKind?: string;
  supportsRestore?: boolean;
  supportsDateRange?: boolean;
}

const f = (
  name: string,
  label: string,
  type: EnterpriseFieldType,
  options?: { required?: boolean; options?: readonly string[]; source?: EnterpriseField["source"] }
): EnterpriseField => ({
  name,
  label,
  type,
  ...(options?.required ? { required: true } : {}),
  ...(options?.options ? { options: options.options } : {}),
  ...(options?.source ? { source: options.source } : {}),
});

export const EF = {
  name: f("name", "Name", "text", { required: true }),
  code: f("code", "Code", "text"),
  title: f("title", "Title", "text", { required: true }),
  subject: f("subject", "Subject", "text", { required: true }),
  branchId: f("branchId", "Branch", "branch", { required: true }),
  fromBranchId: f("fromBranchId", "From branch", "branch", { required: true }),
  toBranchId: f("toBranchId", "To branch", "branch", { required: true }),
  employeeId: f("employeeId", "Employee", "employee"),
  customerId: f("customerId", "Customer", "customer"),
  ingredientId: f("ingredientId", "Ingredient", "ingredient"),
  menuItemId: f("menuItemId", "Menu item", "menuItem"),
  date: f("date", "Date", "date", { required: true }),
  startDate: f("startDate", "From", "date"),
  endDate: f("endDate", "To", "date"),
  dueDate: f("dueDate", "Due date", "date"),
  status: f("status", "Status", "select", {
    options: ["ACTIVE", "PENDING", "IN_PROGRESS", "COMPLETED", "CANCELLED", "ARCHIVED"],
  }),
  amount: f("amount", "Amount", "currency", { required: true }),
  quantity: f("quantity", "Quantity", "number", { required: true }),
  unit: f("unit", "Unit", "text"),
  method: f("method", "Method", "select", { options: ["CASH", "CARD", "UPI", "BANK", "OTHER"] }),
  category: f("category", "Category", "text"),
  priority: f("priority", "Priority", "select", { options: ["LOW", "NORMAL", "HIGH", "URGENT"] }),
  reference: f("reference", "Reference", "text"),
  reason: f("reason", "Reason", "textarea"),
  description: f("description", "Description", "textarea"),
  notes: f("notes", "Notes", "textarea"),
  enabled: f("enabled", "Enabled", "boolean"),
  trigger: f("trigger", "Trigger", "select", {
    options: ["LOW_STOCK", "EXPIRY_SOON", "KITCHEN_DELAY", "DRAFT_SYNC", "DAILY_CLOSING", "SCHEDULE"],
  }),
  cadence: f("cadence", "Cadence", "select", { options: ["HOURLY", "DAILY", "WEEKLY", "MONTHLY"] }),
  payload: f("payload", "Configuration (JSON)", "json"),
} as const;

const C = ["name", "status", "branchId", "createdAt"] as const;
const REPORT_FIELDS = [EF.branchId, EF.startDate, EF.endDate, EF.category] as const;
const REPORT_COLUMNS = ["metric", "value", "comparison"] as const;
const GENERIC_FIELDS = [EF.name, EF.branchId, EF.status, EF.description, EF.notes] as const;
const FINANCE_FIELDS = [EF.name, EF.branchId, EF.amount, EF.method, EF.date, EF.status, EF.reference, EF.notes] as const;
const INVENTORY_FIELDS = [EF.name, EF.branchId, EF.ingredientId, EF.quantity, EF.unit, EF.date, EF.status, EF.reference] as const;
const TRANSFER_FIELDS = [EF.name, EF.fromBranchId, EF.toBranchId, EF.ingredientId, EF.quantity, EF.unit, EF.date, EF.status] as const;
const CUSTOMER_FIELDS = [EF.name, EF.customerId, EF.branchId, EF.date, EF.amount, EF.status, EF.notes] as const;
const WORKFORCE_FIELDS = [EF.name, EF.employeeId, EF.branchId, EF.date, EF.status, EF.amount, EF.notes] as const;
const AUTOMATION_FIELDS = [EF.name, EF.trigger, EF.branchId, EF.enabled, EF.cadence, EF.status, EF.notes] as const;
const SYSTEM_FIELDS = [EF.name, EF.code, EF.status, EF.notes] as const;
const CONFIG_FIELDS = [EF.name, EF.code, EF.branchId, EF.payload, EF.status] as const;

let sequence = 0;
function define(
  key: string,
  label: string,
  section: EnterpriseSectionId,
  surface: EnterpriseSurface,
  permission: string,
  options: Partial<Omit<EnterpriseNavItem, "key" | "label" | "labelKey" | "descriptionKey" | "section" | "surface" | "permission" | "route" | "fields" | "columns">> & {
    route?: string;
    fields?: readonly EnterpriseField[];
    columns?: readonly string[];
  } = {}
): EnterpriseNavItem {
  sequence += 1;
  const route = options.route ?? (surface === "action" ? "" : `/enterprise/${key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`);
  const fields =
    options.fields ??
    (surface === "report"
      ? REPORT_FIELDS
      : surface === "system"
        ? SYSTEM_FIELDS
        : surface === "resource"
          ? GENERIC_FIELDS
          : []);
  return {
    key,
    label,
    labelKey: `nav.${key}`,
    descriptionKey: `enterprise.descriptions.${key}`,
    section,
    surface,
    route,
    permission,
    fields,
    columns: options.columns ?? (surface === "report" ? REPORT_COLUMNS : C),
    ...(options.workflow ? { workflow: options.workflow } : {}),
    ...(options.reportKind ? { reportKind: options.reportKind } : {}),
    ...(options.supportsRestore ? { supportsRestore: true } : {}),
    ...(options.supportsDateRange ? { supportsDateRange: true } : {}),
  };
}

export const ENTERPRISE_NAV_ITEMS: readonly EnterpriseNavItem[] = [
  // 01. OVERVIEW
  define("executiveDashboard", "Executive Dashboard", "overview", "existing", "dashboard.view", { route: "/" }),
  define("branchDashboard", "Branch Dashboard", "overview", "report", "branches.view", { reportKind: "branch-performance", supportsDateRange: true }),
  define("liveOperations", "Live Operations", "overview", "existing", "dashboard.view", { route: "/#live-operations" }),
  define("businessPerformance", "Business Performance", "overview", "existing", "reports.view", { route: "/analytics" }),
  define("alertsNotifications", "Alerts & Notifications", "overview", "action", "", { route: "" }),

  // 02. SERVICE OPERATIONS
  define("posTerminal", "POS Terminal", "serviceOperations", "existing", "orders.view", { route: "/pos" }),
  define("liveTableManagement", "Live Tables", "serviceOperations", "existing", "tables.view", { route: "/tables/live" }),
  define("orderManagement", "Order Management", "serviceOperations", "existing", "orders.view", { route: "/orders" }),
  define("orderTracking", "Order Tracking", "serviceOperations", "report", "orders.view", { reportKind: "order-tracking", supportsDateRange: true }),
  define("tableManagement", "Table Management", "serviceOperations", "existing", "tables.view", { route: "/tables" }),
  define("reservations", "Reservations", "serviceOperations", "existing", "reservations.view", { route: "/reservations" }),
  define("waitlistManagement", "Waitlist Management", "serviceOperations", "resource", "tables.view", { workflow: "waitlist" }),
  define("takeawayManagement", "Takeaway Management", "serviceOperations", "report", "orders.view", { reportKind: "takeaway", supportsDateRange: true }),
  define("deliveryManagement", "Delivery Management", "serviceOperations", "report", "orders.view", { reportKind: "delivery", supportsDateRange: true }),
  define("pendingOrders", "Pending Orders", "serviceOperations", "existing", "orders.view", { route: "/orders#PENDING" }),
  define("syncedDrafts", "Synced Drafts", "serviceOperations", "existing", "drafts.sync", { route: "/drafts" }),
  define("returnsCancellations", "Returns & Cancellations", "serviceOperations", "report", "payments.refund", { reportKind: "returns", supportsDateRange: true }),

  // 03. KITCHEN OPERATIONS
  define("kitchenDisplaySystem", "Kitchen Display System", "kitchenOperations", "existing", "kitchen.view", { route: "/kitchen" }),
  define("kitchenOrderQueue", "Kitchen Order Queue", "kitchenOperations", "existing", "kitchen.view", { route: "/kitchen#queue" }),
  define("preparingOrders", "Preparing Orders", "kitchenOperations", "existing", "orders.view", { route: "/orders#PREPARING" }),
  define("kitchenStations", "Kitchen Stations", "kitchenOperations", "existing", "stations.view", { route: "/stations" }),
  define("recipeManagement", "Recipe Management", "kitchenOperations", "existing", "recipes.view", { route: "/recipes" }),
  define("ingredientManagement", "Ingredient Management", "kitchenOperations", "existing", "inventory.view", { route: "/inventory#ingredients" }),
  define("menuEngineering", "Menu Engineering", "kitchenOperations", "report", "menu.view", { reportKind: "menu-engineering", supportsDateRange: true }),
  define("menuAvailability", "Menu Availability", "kitchenOperations", "resource", "menu.manage", { workflow: "menuAvailability", fields: [EF.menuItemId, EF.branchId, EF.date, EF.enabled, EF.status] }),
  define("foodPreparationTiming", "Food Preparation Timing", "kitchenOperations", "report", "menu.view", { reportKind: "prep-timing", supportsDateRange: true }),
  define("kitchenPerformance", "Kitchen Performance", "kitchenOperations", "report", "kitchen.view", { reportKind: "kitchen-performance", supportsDateRange: true }),
  define("foodQualityControl", "Food Quality Control", "kitchenOperations", "resource", "kitchen.update", { workflow: "qualityControl" }),

  // 04. INVENTORY & PROCUREMENT
  define("inventoryDashboard", "Inventory Dashboard", "inventoryProcurement", "existing", "inventory.view", { route: "/inventory" }),
  define("stockManagement", "Stock Management", "inventoryProcurement", "existing", "inventory.view", { route: "/inventory#stock" }),
  define("stockTransfers", "Stock Transfers", "inventoryProcurement", "resource", "inventory.manage", { workflow: "stockTransfer", fields: TRANSFER_FIELDS, columns: ["name", "fromBranchId", "toBranchId", "quantity", "status"] }),
  define("purchaseRequisitions", "Purchase Requisitions", "inventoryProcurement", "resource", "inventory.manage", { workflow: "requisition", fields: INVENTORY_FIELDS }),
  define("purchaseOrders", "Purchase Orders", "inventoryProcurement", "existing", "inventory.view", { route: "/purchase-orders" }),
  define("goodsReceiving", "Goods Receiving", "inventoryProcurement", "existing", "inventory.manage", { route: "/inventory#purchaseOrders" }),
  define("supplierManagement", "Supplier Management", "inventoryProcurement", "existing", "inventory.view", { route: "/inventory#suppliers" }),
  define("supplierPayments", "Supplier Payments", "inventoryProcurement", "resource", "inventory.manage", { workflow: "supplierPayment", fields: FINANCE_FIELDS }),
  define("batchManagement", "Batch Management", "inventoryProcurement", "existing", "inventory.view", { route: "/inventory#batches" }),
  define("expiryTracking", "Expiry Tracking", "inventoryProcurement", "existing", "inventory.view", { route: "/inventory#batches" }),
  define("wastageManagement", "Wastage Management", "inventoryProcurement", "existing", "waste.view", { route: "/waste" }),
  define("stockAdjustments", "Stock Adjustments", "inventoryProcurement", "resource", "inventory.manage", { workflow: "stockAdjustment", fields: INVENTORY_FIELDS }),
  define("physicalStockCounting", "Physical Stock Counting", "inventoryProcurement", "resource", "inventory.manage", { workflow: "stockCount", fields: INVENTORY_FIELDS }),
  define("inventoryValuation", "Inventory Valuation", "inventoryProcurement", "report", "inventory.view", { reportKind: "inventory-valuation", supportsDateRange: true }),
  define("reorderManagement", "Reorder Management", "inventoryProcurement", "resource", "inventory.view", { workflow: "reorder" }),

  // 05. FINANCE & ACCOUNTING
  define("financialDashboard", "Financial Dashboard", "financeAccounting", "report", "payments.view", { reportKind: "financial-dashboard", supportsDateRange: true }),
  define("cashRegister", "Cash Register", "financeAccounting", "resource", "payments.cashAdjust", { workflow: "cashRegister", fields: FINANCE_FIELDS }),
  define("cashDrawerManagement", "Cash Drawer Management", "financeAccounting", "resource", "payments.cashAdjust", { workflow: "cashDrawer", fields: FINANCE_FIELDS }),
  define("cashInOut", "Cash In / Out", "financeAccounting", "resource", "payments.cashAdjust", { workflow: "cashMovement", fields: FINANCE_FIELDS }),
  define("expenseManagement", "Expense Management", "financeAccounting", "resource", "payments.cashAdjust", { workflow: "expense", fields: FINANCE_FIELDS }),
  define("accountsPayable", "Accounts Payable", "financeAccounting", "report", "payments.view", { reportKind: "accounts-payable", supportsDateRange: true }),
  define("accountsReceivable", "Accounts Receivable", "financeAccounting", "report", "payments.view", { reportKind: "accounts-receivable", supportsDateRange: true }),
  define("paymentManagement", "Payment Management", "financeAccounting", "report", "payments.view", { reportKind: "payments", supportsDateRange: true }),
  define("paymentReconciliation", "Payment Reconciliation", "financeAccounting", "report", "payments.view", { reportKind: "reconciliation", supportsDateRange: true }),
  define("refundManagement", "Refund Management", "financeAccounting", "existing", "payments.refund", { route: "/refunds" }),
  define("taxGstManagement", "Tax / GST Management", "financeAccounting", "existing", "settings.manage", { route: "/taxes" }),
  define("invoiceManagement", "Invoice Management", "financeAccounting", "existing", "payments.view", { route: "/invoices" }),
  define("creditNotes", "Credit Notes", "financeAccounting", "resource", "payments.refund", { workflow: "creditNote", fields: FINANCE_FIELDS }),
  define("dayClosing", "Day Closing", "financeAccounting", "resource", "payments.cashAdjust", { workflow: "dayClosing", fields: [EF.name, EF.branchId, EF.date, EF.amount, EF.status, EF.notes] }),
  define("profitLoss", "Profit & Loss", "financeAccounting", "report", "reports.view", { reportKind: "profit-loss", supportsDateRange: true }),
  define("costManagement", "Cost Management", "financeAccounting", "report", "reports.view", { reportKind: "cost", supportsDateRange: true }),

  // 06. CUSTOMER & MARKETING
  define("customerCrm", "Customer CRM", "customerMarketing", "existing", "customers.view", { route: "/customers" }),
  define("customerGroups", "Customer Groups", "customerMarketing", "resource", "customers.manage", { workflow: "customerGroup" }),
  define("loyaltyPrograms", "Loyalty Programs", "customerMarketing", "existing", "loyalty.view", { route: "/loyalty" }),
  define("membershipManagement", "Membership Management", "customerMarketing", "resource", "customers.manage", { workflow: "membership", fields: CUSTOMER_FIELDS }),
  define("rewardsCoupons", "Rewards & Coupons", "customerMarketing", "existing", "settings.manage", { route: "/discounts" }),
  define("campaignManagement", "Campaign Management", "customerMarketing", "resource", "customers.manage", { workflow: "campaign", fields: CUSTOMER_FIELDS }),
  define("giftCards", "Gift Cards", "customerMarketing", "resource", "customers.manage", { workflow: "giftCard", fields: [EF.code, EF.name, EF.customerId, EF.amount, EF.branchId, EF.status] }),
  define("customerFeedback", "Customer Feedback", "customerMarketing", "resource", "customers.view", { workflow: "feedback", fields: CUSTOMER_FIELDS }),
  define("complaintsManagement", "Complaints Management", "customerMarketing", "resource", "customers.manage", { workflow: "complaint", fields: CUSTOMER_FIELDS }),
  define("customerSegmentation", "Customer Segmentation", "customerMarketing", "report", "customers.view", { reportKind: "customer-segmentation", supportsDateRange: true }),

  // 07. PEOPLE & WORKFORCE
  define("staffManagement", "Staff Management", "workforce", "existing", "staff.view", { route: "/staff" }),
  define("userDirectory", "User Directory", "workforce", "resource", "staff.view", { workflow: "userDirectory", fields: [EF.name, EF.employeeId, EF.branchId, EF.status, EF.notes] }),
  define("attendance", "Attendance", "workforce", "resource", "staff.view", { workflow: "attendance", fields: WORKFORCE_FIELDS }),
  define("shiftScheduling", "Shift Scheduling", "workforce", "existing", "staff.view", { route: "/shifts" }),
  define("leaveManagement", "Leave Management", "workforce", "resource", "staff.manage", { workflow: "leave", fields: WORKFORCE_FIELDS }),
  define("payroll", "Payroll", "workforce", "resource", "staff.manage", { workflow: "payroll", fields: WORKFORCE_FIELDS }),
  define("staffPerformance", "Staff Performance", "workforce", "report", "staff.view", { reportKind: "staff-performance", supportsDateRange: true }),
  define("trainingCertification", "Training & Certification", "workforce", "resource", "staff.manage", { workflow: "training", fields: WORKFORCE_FIELDS }),
  define("employeeActivity", "Employee Activity", "workforce", "report", "audit.view", { reportKind: "employee-activity", supportsDateRange: true }),
  define("commissionManagement", "Commission Management", "workforce", "resource", "staff.manage", { workflow: "commission", fields: WORKFORCE_FIELDS }),

  // 08. MULTI-BRANCH MANAGEMENT
  define("branchOverview", "Branch Overview", "multiBranch", "existing", "branches.view", { route: "/branches" }),
  define("branchConfiguration", "Branch Configuration", "multiBranch", "existing", "branches.manage", { route: "/branches#configuration" }),
  define("branchPerformance", "Branch Performance", "multiBranch", "report", "branches.view", { reportKind: "branch-performance", supportsDateRange: true }),
  define("interBranchTransfers", "Inter-Branch Transfers", "multiBranch", "resource", "branches.manage", { workflow: "branchTransfer", fields: TRANSFER_FIELDS }),
  define("branchStockAllocation", "Branch Stock Allocation", "multiBranch", "resource", "branches.manage", { workflow: "branchAllocation", fields: TRANSFER_FIELDS }),
  define("branchPricing", "Branch Pricing", "multiBranch", "resource", "branches.manage", { workflow: "branchPricing", fields: [EF.menuItemId, EF.branchId, EF.amount, EF.status] }),
  define("branchTaxConfiguration", "Branch Tax Configuration", "multiBranch", "resource", "branches.manage", { workflow: "branchTax", fields: CONFIG_FIELDS }),
  define("branchUsers", "Branch Users", "multiBranch", "resource", "branches.view", { workflow: "branchUsers", fields: [EF.name, EF.employeeId, EF.branchId, EF.status] }),
  define("branchComparison", "Branch Comparison", "multiBranch", "report", "branches.view", { reportKind: "branch-comparison", supportsDateRange: true }),
  define("consolidatedReports", "Consolidated Reports", "multiBranch", "report", "reports.view", { reportKind: "consolidated", supportsDateRange: true }),

  // 09. REPORTS & BUSINESS INTELLIGENCE
  define("executiveReports", "Executive Reports", "reportsBi", "existing", "reports.view", { route: "/reports#summary" }),
  define("salesReports", "Sales Reports", "reportsBi", "existing", "reports.view", { route: "/reports" }),
  define("productReports", "Product Reports", "reportsBi", "existing", "reports.view", { route: "/analytics#products" }),
  define("financialReports", "Financial Reports", "reportsBi", "report", "reports.view", { reportKind: "financial", supportsDateRange: true }),
  define("inventoryReports", "Inventory Reports", "reportsBi", "report", "reports.view", { reportKind: "inventory", supportsDateRange: true }),
  define("purchaseReports", "Purchase Reports", "reportsBi", "report", "reports.view", { reportKind: "purchase", supportsDateRange: true }),
  define("customerReports", "Customer Reports", "reportsBi", "report", "customers.view", { reportKind: "customer", supportsDateRange: true }),
  define("staffReports", "Staff Reports", "reportsBi", "report", "staff.view", { reportKind: "staff", supportsDateRange: true }),
  define("kitchenReports", "Kitchen Reports", "reportsBi", "report", "kitchen.view", { reportKind: "kitchen", supportsDateRange: true }),
  define("taxReports", "Tax Reports", "reportsBi", "report", "reports.view", { reportKind: "tax", supportsDateRange: true }),
  define("profitabilityAnalysis", "Profitability Analysis", "reportsBi", "report", "reports.view", { reportKind: "profitability", supportsDateRange: true }),
  define("customReportBuilder", "Custom Report Builder", "reportsBi", "resource", "reports.export", { workflow: "customReport", fields: [EF.name, EF.code, EF.payload, EF.status], supportsRestore: true }),
  define("scheduledReports", "Scheduled Reports", "reportsBi", "resource", "reports.export", { workflow: "scheduledReport", fields: AUTOMATION_FIELDS }),

  // 10. AUDIT & GOVERNANCE
  define("auditDashboard", "Audit Dashboard", "auditGovernance", "existing", "audit.view", { route: "/audit" }),
  define("activityExplorer", "Activity Explorer", "auditGovernance", "existing", "audit.view", { route: "/audit#activity" }),
  define("createHistory", "Create History", "auditGovernance", "report", "audit.view", { reportKind: "audit-create", supportsDateRange: true }),
  define("updateHistory", "Update History", "auditGovernance", "report", "audit.view", { reportKind: "audit-update", supportsDateRange: true }),
  define("deleteHistory", "Delete History", "auditGovernance", "report", "audit.view", { reportKind: "audit-delete", supportsDateRange: true }),
  define("restoreHistory", "Restore History", "auditGovernance", "report", "audit.view", { reportKind: "audit-restore", supportsDateRange: true }),
  define("loginSessionHistory", "Login & Session History", "auditGovernance", "report", "audit.view", { reportKind: "audit-login", supportsDateRange: true }),
  define("accessControlHistory", "Access Control History", "auditGovernance", "report", "audit.view", { reportKind: "audit-access", supportsDateRange: true }),
  define("approvalHistory", "Approval History", "auditGovernance", "report", "audit.view", { reportKind: "audit-approval", supportsDateRange: true }),
  define("financialAudit", "Financial Audit", "auditGovernance", "report", "audit.view", { reportKind: "audit-financial", supportsDateRange: true }),
  define("inventoryAudit", "Inventory Audit", "auditGovernance", "report", "audit.view", { reportKind: "audit-inventory", supportsDateRange: true }),
  define("configurationAudit", "Configuration Audit", "auditGovernance", "report", "audit.view", { reportKind: "audit-config", supportsDateRange: true }),
  define("securityEvents", "Security Events", "auditGovernance", "report", "audit.view", { reportKind: "audit-security", supportsDateRange: true }),
  define("dataExportHistory", "Data Export History", "auditGovernance", "report", "audit.view", { reportKind: "audit-export", supportsDateRange: true }),
  define("recycleBin", "Recycle Bin", "auditGovernance", "resource", "audit.view", { workflow: "recycleBin", supportsRestore: true }),
  define("complianceReports", "Compliance Reports", "auditGovernance", "report", "audit.view", { reportKind: "compliance", supportsDateRange: true }),

  // 11. AUTOMATION & WORKFLOWS
  define("workflowDashboard", "Workflow Dashboard", "automationWorkflows", "existing", "automation.view", { route: "/automation" }),
  define("workflowBuilder", "Workflow Builder", "automationWorkflows", "existing", "automation.view", { route: "/automation#builder" }),
  define("approvalWorkflows", "Approval Workflows", "automationWorkflows", "existing", "approvals.manage", { route: "/automation#approvals" }),
  define("scheduledTasks", "Scheduled Tasks", "automationWorkflows", "existing", "automation.view", { route: "/automation#scheduled-tasks" }),
  define("automationRules", "Automation Rules", "automationWorkflows", "existing", "automation.view", { route: "/automation#rules" }),
  define("eventTriggers", "Event Triggers", "automationWorkflows", "existing", "automation.view", { route: "/automation#triggers" }),
  define("notificationRules", "Notification Rules", "automationWorkflows", "resource", "automation.manage", { workflow: "notificationRule", fields: AUTOMATION_FIELDS }),
  define("lowStockAutomation", "Low Stock Automation", "automationWorkflows", "report", "automation.view", { reportKind: "low-stock-automation", supportsDateRange: true }),
  define("expiryAlerts", "Expiry Alerts", "automationWorkflows", "report", "automation.view", { reportKind: "expiry-automation", supportsDateRange: true }),
  define("orderEscalations", "Order Escalations", "automationWorkflows", "report", "automation.view", { reportKind: "escalation-automation", supportsDateRange: true }),
  define("dailyClosingAutomation", "Daily Closing Automation", "automationWorkflows", "resource", "automation.manage", { workflow: "dailyClosing", fields: AUTOMATION_FIELDS }),
  define("backgroundJobs", "Background Jobs", "automationWorkflows", "existing", "automation.view", { route: "/automation#execution-history" }),
  define("executionHistory", "Execution History", "automationWorkflows", "existing", "automation.view", { route: "/automation#execution-history" }),
  define("failedJobRecovery", "Failed Job Recovery", "automationWorkflows", "existing", "automation.view", { route: "/automation#failed-jobs" }),

  // 12. INTEGRATIONS & CONNECTIVITY
  define("integrationDashboard", "Integration Dashboard", "integrationsConnectivity", "existing", "integrations.view", { route: "/integrations" }),
  define("paymentGateways", "Payment Gateways", "integrationsConnectivity", "existing", "integrations.view", { route: "/integrations#payment-gateways" }),
  define("onlineOrdering", "Online Ordering", "integrationsConnectivity", "existing", "integrations.view", { route: "/integrations#online-ordering" }),
  define("deliveryPlatforms", "Delivery Platforms", "integrationsConnectivity", "existing", "integrations.view", { route: "/integrations#delivery-platforms" }),
  define("accountingIntegrations", "Accounting Integrations", "integrationsConnectivity", "existing", "integrations.view", { route: "/integrations#accounting" }),
  define("taxIntegrations", "GST / Tax Integrations", "integrationsConnectivity", "existing", "integrations.view", { route: "/integrations#tax" }),
  define("emailSms", "Email & SMS", "integrationsConnectivity", "existing", "integrations.view", { route: "/integrations#messaging" }),
  define("whatsapp", "WhatsApp", "integrationsConnectivity", "existing", "integrations.view", { route: "/integrations#messaging" }),
  define("apiManagement", "API Management", "integrationsConnectivity", "existing", "integrations.view", { route: "/integrations#api-management" }),
  define("webhooks", "Webhooks", "integrationsConnectivity", "existing", "integrations.view", { route: "/integrations#webhooks" }),
  define("externalSync", "External Synchronization", "integrationsConnectivity", "existing", "integrations.view", { route: "/integrations#external-sync" }),
  define("integrationLogs", "Integration Logs", "integrationsConnectivity", "existing", "integrations.view", { route: "/integrations#logs" }),

  // 13. SYSTEM ADMINISTRATION
  define("organizationSettings", "Organization Settings", "systemAdministration", "existing", "settings.view", { route: "/business-settings" }),
  define("businessSettings", "Business Settings", "systemAdministration", "existing", "settings.view", { route: "/business-settings" }),
  define("userManagement", "User Management", "systemAdministration", "resource", "staff.manage", { workflow: "userManagement", fields: [EF.name, EF.employeeId, EF.branchId, EF.status, EF.notes] }),
  define("roleManagement", "Role Management", "systemAdministration", "existing", "superadmin", { route: "/admin" }),
  define("subscriptionManagement", "Subscription Management", "systemAdministration", "existing", "superadmin", { route: "/admin/subscriptions" }),
  define("permissionManagement", "Permission Management", "systemAdministration", "existing", "superadmin", { route: "/admin#permissions" }),
  define("approvalCenter", "Approval Center", "systemAdministration", "existing", "approvals.manage", { route: "/automation#approvals" }),
  define("applicationSettings", "Application Settings", "systemAdministration", "existing", "settings.view", { route: "/settings" }),
  define("themeAppearance", "Theme & Appearance", "systemAdministration", "existing", "settings.manage", { route: "/theme-designer" }),
  define("localization", "Localization", "systemAdministration", "resource", "settings.manage", { workflow: "localization", fields: CONFIG_FIELDS }),
  define("deviceManagement", "Device Management", "systemAdministration", "system", "settings.manage", { workflow: "device", fields: CONFIG_FIELDS }),
  define("mobileAppManagement", "Mobile App Management", "systemAdministration", "existing", "superadmin", { route: "/admin/mobile" }),
  define("desktopAppManagement", "Desktop App Management", "systemAdministration", "system", "settings.manage", { workflow: "desktopApp", fields: CONFIG_FIELDS }),
  define("websiteManagement", "Website Management", "systemAdministration", "system", "settings.manage", { workflow: "website", fields: CONFIG_FIELDS }),
  define("backendApiManagement", "Backend & API Management", "systemAdministration", "existing", "superadmin", { route: "/admin/backend" }),
  define("databaseManagement", "Database Management", "systemAdministration", "system", "superadmin", { workflow: "database" }),
  define("backupRecovery", "Backup & Recovery", "systemAdministration", "system", "superadmin", { workflow: "backup" }),
  define("systemHealth", "System Health", "systemAdministration", "system", "superadmin", { workflow: "health" }),
  define("errorMonitoring", "Error Monitoring", "systemAdministration", "system", "superadmin", { workflow: "error" }),
  define("securityCenter", "Security Center", "systemAdministration", "system", "superadmin", { workflow: "security" }),
  define("dataRetention", "Data Retention", "systemAdministration", "system", "superadmin", { workflow: "retention" }),
  define("systemLogs", "System Logs", "systemAdministration", "system", "superadmin", { workflow: "systemLog" }),
];

export const ENTERPRISE_NAV_KEYS = ENTERPRISE_NAV_ITEMS.map((item) => item.key) as readonly string[];
export const ENTERPRISE_RESOURCE_KEYS = ENTERPRISE_NAV_ITEMS.filter(
  (item) => item.surface === "resource"
).map((item) => item.key) as readonly string[];
export const ENTERPRISE_REPORT_KEYS = ENTERPRISE_NAV_ITEMS.filter(
  (item) => item.surface === "report"
).map((item) => item.key) as readonly string[];
export const ENTERPRISE_SYSTEM_KEYS = ENTERPRISE_NAV_ITEMS.filter(
  (item) => item.surface === "system"
).map((item) => item.key) as readonly string[];

export const ENTERPRISE_ITEM_BY_KEY: ReadonlyMap<string, EnterpriseNavItem> = new Map(
  ENTERPRISE_NAV_ITEMS.map((item) => [item.key, item])
);

/** Internal, non-navigable resource keys used by feature workspaces. */
export const INTERNAL_ENTERPRISE_RESOURCE_KEYS = ["themeProfiles"] as const;

export const INTERNAL_ENTERPRISE_RESOURCE_DESCRIPTORS = [
  define("themeProfiles", "Theme Profiles", "systemAdministration", "resource", "settings.manage", {
    fields: [EF.name, EF.code, EF.payload, EF.status],
    columns: ["name", "code", "status", "updatedAt"],
    supportsRestore: true,
  }),
] as const;

export const ENTERPRISE_ITEM_COUNT = ENTERPRISE_NAV_ITEMS.length;
