/**
 * Explicit backend mirror of packages/shared/src/enterpriseCatalog.ts.
 *
 * The backend intentionally has no dependency on the shared package. Every key,
 * permission, workflow, report kind and field/column definition below is a
 * literal duplicate; tests compare the key sets for parity. Never widen this
 * registry from request data — unknown keys must fail with 404.
 */
export type EnterpriseSurface = "existing" | "resource" | "report" | "system" | "action";

export interface EnterpriseFieldDescriptor {
  name: string;
  label: string;
  type: string;
  required?: boolean;
  options?: readonly string[];
  source?: string;
}

export interface EnterpriseDescriptor {
  key: string;
  label: string;
  section: string;
  surface: EnterpriseSurface;
  route: string;
  permission: string;
  fields: readonly EnterpriseFieldDescriptor[];
  columns: readonly string[];
  workflow?: string;
  reportKind?: string;
  supportsRestore?: boolean;
  supportsDateRange?: boolean;
}

export const ENTERPRISE_DESCRIPTORS: readonly EnterpriseDescriptor[] = [
  {
    "key": "executiveDashboard",
    "label": "Executive Dashboard",
    "section": "overview",
    "surface": "existing",
    "route": "/",
    "permission": "dashboard.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "branchDashboard",
    "label": "Branch Dashboard",
    "section": "overview",
    "surface": "report",
    "route": "/enterprise/branch-dashboard",
    "permission": "branches.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "branch-performance",
    "supportsDateRange": true
  },
  {
    "key": "liveOperations",
    "label": "Live Operations",
    "section": "overview",
    "surface": "existing",
    "route": "/#live-operations",
    "permission": "dashboard.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "businessPerformance",
    "label": "Business Performance",
    "section": "overview",
    "surface": "existing",
    "route": "/analytics",
    "permission": "reports.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "alertsNotifications",
    "label": "Alerts & Notifications",
    "section": "overview",
    "surface": "action",
    "route": "",
    "permission": "",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "posTerminal",
    "label": "POS Terminal",
    "section": "serviceOperations",
    "surface": "existing",
    "route": "/pos",
    "permission": "orders.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "liveTableManagement",
    "label": "Live Tables",
    "section": "serviceOperations",
    "surface": "existing",
    "route": "/tables/live",
    "permission": "tables.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "orderManagement",
    "label": "Order Management",
    "section": "serviceOperations",
    "surface": "existing",
    "route": "/orders",
    "permission": "orders.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "orderTracking",
    "label": "Order Tracking",
    "section": "serviceOperations",
    "surface": "report",
    "route": "/enterprise/order-tracking",
    "permission": "orders.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "order-tracking",
    "supportsDateRange": true
  },
  {
    "key": "tableManagement",
    "label": "Table Management",
    "section": "serviceOperations",
    "surface": "existing",
    "route": "/tables",
    "permission": "tables.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "reservations",
    "label": "Reservations",
    "section": "serviceOperations",
    "surface": "existing",
    "route": "/reservations",
    "permission": "reservations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "waitlistManagement",
    "label": "Waitlist Management",
    "section": "serviceOperations",
    "surface": "resource",
    "route": "/enterprise/waitlist-management",
    "permission": "tables.view",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "description",
        "label": "Description",
        "type": "textarea"
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "waitlist"
  },
  {
    "key": "takeawayManagement",
    "label": "Takeaway Management",
    "section": "serviceOperations",
    "surface": "report",
    "route": "/enterprise/takeaway-management",
    "permission": "orders.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "takeaway",
    "supportsDateRange": true
  },
  {
    "key": "deliveryManagement",
    "label": "Delivery Management",
    "section": "serviceOperations",
    "surface": "report",
    "route": "/enterprise/delivery-management",
    "permission": "orders.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "delivery",
    "supportsDateRange": true
  },
  {
    "key": "pendingOrders",
    "label": "Pending Orders",
    "section": "serviceOperations",
    "surface": "existing",
    "route": "/orders#PENDING",
    "permission": "orders.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "syncedDrafts",
    "label": "Synced Drafts",
    "section": "serviceOperations",
    "surface": "existing",
    "route": "/drafts",
    "permission": "drafts.sync",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "returnsCancellations",
    "label": "Returns & Cancellations",
    "section": "serviceOperations",
    "surface": "report",
    "route": "/enterprise/returns-cancellations",
    "permission": "payments.refund",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "returns",
    "supportsDateRange": true
  },
  {
    "key": "kitchenDisplaySystem",
    "label": "Kitchen Display System",
    "section": "kitchenOperations",
    "surface": "existing",
    "route": "/kitchen",
    "permission": "kitchen.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "kitchenOrderQueue",
    "label": "Kitchen Order Queue",
    "section": "kitchenOperations",
    "surface": "existing",
    "route": "/kitchen#queue",
    "permission": "kitchen.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "preparingOrders",
    "label": "Preparing Orders",
    "section": "kitchenOperations",
    "surface": "existing",
    "route": "/orders#PREPARING",
    "permission": "orders.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "kitchenStations",
    "label": "Kitchen Stations",
    "section": "kitchenOperations",
    "surface": "existing",
    "route": "/stations",
    "permission": "stations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "recipeManagement",
    "label": "Recipe Management",
    "section": "kitchenOperations",
    "surface": "existing",
    "route": "/recipes",
    "permission": "recipes.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "ingredientManagement",
    "label": "Ingredient Management",
    "section": "kitchenOperations",
    "surface": "existing",
    "route": "/inventory#ingredients",
    "permission": "inventory.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "menuEngineering",
    "label": "Menu Engineering",
    "section": "kitchenOperations",
    "surface": "report",
    "route": "/enterprise/menu-engineering",
    "permission": "menu.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "menu-engineering",
    "supportsDateRange": true
  },
  {
    "key": "menuAvailability",
    "label": "Menu Availability",
    "section": "kitchenOperations",
    "surface": "resource",
    "route": "/enterprise/menu-availability",
    "permission": "menu.manage",
    "fields": [
      {
        "name": "menuItemId",
        "label": "Menu item",
        "type": "menuItem"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "enabled",
        "label": "Enabled",
        "type": "boolean"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "menuAvailability"
  },
  {
    "key": "foodPreparationTiming",
    "label": "Food Preparation Timing",
    "section": "kitchenOperations",
    "surface": "report",
    "route": "/enterprise/food-preparation-timing",
    "permission": "menu.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "prep-timing",
    "supportsDateRange": true
  },
  {
    "key": "kitchenPerformance",
    "label": "Kitchen Performance",
    "section": "kitchenOperations",
    "surface": "report",
    "route": "/enterprise/kitchen-performance",
    "permission": "kitchen.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "kitchen-performance",
    "supportsDateRange": true
  },
  {
    "key": "foodQualityControl",
    "label": "Food Quality Control",
    "section": "kitchenOperations",
    "surface": "resource",
    "route": "/enterprise/food-quality-control",
    "permission": "kitchen.update",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "description",
        "label": "Description",
        "type": "textarea"
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "qualityControl"
  },
  {
    "key": "inventoryDashboard",
    "label": "Inventory Dashboard",
    "section": "inventoryProcurement",
    "surface": "existing",
    "route": "/inventory",
    "permission": "inventory.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "stockManagement",
    "label": "Stock Management",
    "section": "inventoryProcurement",
    "surface": "existing",
    "route": "/inventory#stock",
    "permission": "inventory.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "stockTransfers",
    "label": "Stock Transfers",
    "section": "inventoryProcurement",
    "surface": "resource",
    "route": "/enterprise/stock-transfers",
    "permission": "inventory.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "fromBranchId",
        "label": "From branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "toBranchId",
        "label": "To branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "ingredientId",
        "label": "Ingredient",
        "type": "ingredient"
      },
      {
        "name": "quantity",
        "label": "Quantity",
        "type": "number",
        "required": true
      },
      {
        "name": "unit",
        "label": "Unit",
        "type": "text"
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "fromBranchId",
      "toBranchId",
      "quantity",
      "status"
    ],
    "workflow": "stockTransfer"
  },
  {
    "key": "purchaseRequisitions",
    "label": "Purchase Requisitions",
    "section": "inventoryProcurement",
    "surface": "resource",
    "route": "/enterprise/purchase-requisitions",
    "permission": "inventory.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "ingredientId",
        "label": "Ingredient",
        "type": "ingredient"
      },
      {
        "name": "quantity",
        "label": "Quantity",
        "type": "number",
        "required": true
      },
      {
        "name": "unit",
        "label": "Unit",
        "type": "text"
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "reference",
        "label": "Reference",
        "type": "text"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "requisition"
  },
  {
    "key": "purchaseOrders",
    "label": "Purchase Orders",
    "section": "inventoryProcurement",
    "surface": "existing",
    "route": "/purchase-orders",
    "permission": "inventory.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "goodsReceiving",
    "label": "Goods Receiving",
    "section": "inventoryProcurement",
    "surface": "existing",
    "route": "/inventory#purchaseOrders",
    "permission": "inventory.manage",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "supplierManagement",
    "label": "Supplier Management",
    "section": "inventoryProcurement",
    "surface": "existing",
    "route": "/inventory#suppliers",
    "permission": "inventory.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "supplierPayments",
    "label": "Supplier Payments",
    "section": "inventoryProcurement",
    "surface": "resource",
    "route": "/enterprise/supplier-payments",
    "permission": "inventory.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "method",
        "label": "Method",
        "type": "select",
        "options": [
          "CASH",
          "CARD",
          "UPI",
          "BANK",
          "OTHER"
        ]
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "reference",
        "label": "Reference",
        "type": "text"
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "supplierPayment"
  },
  {
    "key": "batchManagement",
    "label": "Batch Management",
    "section": "inventoryProcurement",
    "surface": "existing",
    "route": "/inventory#batches",
    "permission": "inventory.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "expiryTracking",
    "label": "Expiry Tracking",
    "section": "inventoryProcurement",
    "surface": "existing",
    "route": "/inventory#batches",
    "permission": "inventory.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "wastageManagement",
    "label": "Wastage Management",
    "section": "inventoryProcurement",
    "surface": "existing",
    "route": "/waste",
    "permission": "waste.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "stockAdjustments",
    "label": "Stock Adjustments",
    "section": "inventoryProcurement",
    "surface": "resource",
    "route": "/enterprise/stock-adjustments",
    "permission": "inventory.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "ingredientId",
        "label": "Ingredient",
        "type": "ingredient"
      },
      {
        "name": "quantity",
        "label": "Quantity",
        "type": "number",
        "required": true
      },
      {
        "name": "unit",
        "label": "Unit",
        "type": "text"
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "reference",
        "label": "Reference",
        "type": "text"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "stockAdjustment"
  },
  {
    "key": "physicalStockCounting",
    "label": "Physical Stock Counting",
    "section": "inventoryProcurement",
    "surface": "resource",
    "route": "/enterprise/physical-stock-counting",
    "permission": "inventory.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "ingredientId",
        "label": "Ingredient",
        "type": "ingredient"
      },
      {
        "name": "quantity",
        "label": "Quantity",
        "type": "number",
        "required": true
      },
      {
        "name": "unit",
        "label": "Unit",
        "type": "text"
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "reference",
        "label": "Reference",
        "type": "text"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "stockCount"
  },
  {
    "key": "inventoryValuation",
    "label": "Inventory Valuation",
    "section": "inventoryProcurement",
    "surface": "report",
    "route": "/enterprise/inventory-valuation",
    "permission": "inventory.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "inventory-valuation",
    "supportsDateRange": true
  },
  {
    "key": "reorderManagement",
    "label": "Reorder Management",
    "section": "inventoryProcurement",
    "surface": "resource",
    "route": "/enterprise/reorder-management",
    "permission": "inventory.view",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "description",
        "label": "Description",
        "type": "textarea"
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "reorder"
  },
  {
    "key": "financialDashboard",
    "label": "Financial Dashboard",
    "section": "financeAccounting",
    "surface": "report",
    "route": "/enterprise/financial-dashboard",
    "permission": "payments.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "financial-dashboard",
    "supportsDateRange": true
  },
  {
    "key": "cashRegister",
    "label": "Cash Register",
    "section": "financeAccounting",
    "surface": "resource",
    "route": "/enterprise/cash-register",
    "permission": "payments.cashAdjust",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "method",
        "label": "Method",
        "type": "select",
        "options": [
          "CASH",
          "CARD",
          "UPI",
          "BANK",
          "OTHER"
        ]
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "reference",
        "label": "Reference",
        "type": "text"
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "cashRegister"
  },
  {
    "key": "cashDrawerManagement",
    "label": "Cash Drawer Management",
    "section": "financeAccounting",
    "surface": "resource",
    "route": "/enterprise/cash-drawer-management",
    "permission": "payments.cashAdjust",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "method",
        "label": "Method",
        "type": "select",
        "options": [
          "CASH",
          "CARD",
          "UPI",
          "BANK",
          "OTHER"
        ]
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "reference",
        "label": "Reference",
        "type": "text"
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "cashDrawer"
  },
  {
    "key": "cashInOut",
    "label": "Cash In / Out",
    "section": "financeAccounting",
    "surface": "resource",
    "route": "/enterprise/cash-in-out",
    "permission": "payments.cashAdjust",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "method",
        "label": "Method",
        "type": "select",
        "options": [
          "CASH",
          "CARD",
          "UPI",
          "BANK",
          "OTHER"
        ]
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "reference",
        "label": "Reference",
        "type": "text"
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "cashMovement"
  },
  {
    "key": "expenseManagement",
    "label": "Expense Management",
    "section": "financeAccounting",
    "surface": "resource",
    "route": "/enterprise/expense-management",
    "permission": "payments.cashAdjust",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "method",
        "label": "Method",
        "type": "select",
        "options": [
          "CASH",
          "CARD",
          "UPI",
          "BANK",
          "OTHER"
        ]
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "reference",
        "label": "Reference",
        "type": "text"
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "expense"
  },
  {
    "key": "accountsPayable",
    "label": "Accounts Payable",
    "section": "financeAccounting",
    "surface": "report",
    "route": "/enterprise/accounts-payable",
    "permission": "payments.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "accounts-payable",
    "supportsDateRange": true
  },
  {
    "key": "accountsReceivable",
    "label": "Accounts Receivable",
    "section": "financeAccounting",
    "surface": "report",
    "route": "/enterprise/accounts-receivable",
    "permission": "payments.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "accounts-receivable",
    "supportsDateRange": true
  },
  {
    "key": "paymentManagement",
    "label": "Payment Management",
    "section": "financeAccounting",
    "surface": "report",
    "route": "/enterprise/payment-management",
    "permission": "payments.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "payments",
    "supportsDateRange": true
  },
  {
    "key": "paymentReconciliation",
    "label": "Payment Reconciliation",
    "section": "financeAccounting",
    "surface": "report",
    "route": "/enterprise/payment-reconciliation",
    "permission": "payments.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "reconciliation",
    "supportsDateRange": true
  },
  {
    "key": "refundManagement",
    "label": "Refund Management",
    "section": "financeAccounting",
    "surface": "existing",
    "route": "/refunds",
    "permission": "payments.refund",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "taxGstManagement",
    "label": "Tax / GST Management",
    "section": "financeAccounting",
    "surface": "existing",
    "route": "/taxes",
    "permission": "settings.manage",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "invoiceManagement",
    "label": "Invoice Management",
    "section": "financeAccounting",
    "surface": "existing",
    "route": "/invoices",
    "permission": "payments.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "creditNotes",
    "label": "Credit Notes",
    "section": "financeAccounting",
    "surface": "resource",
    "route": "/enterprise/credit-notes",
    "permission": "payments.refund",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "method",
        "label": "Method",
        "type": "select",
        "options": [
          "CASH",
          "CARD",
          "UPI",
          "BANK",
          "OTHER"
        ]
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "reference",
        "label": "Reference",
        "type": "text"
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "creditNote"
  },
  {
    "key": "dayClosing",
    "label": "Day Closing",
    "section": "financeAccounting",
    "surface": "resource",
    "route": "/enterprise/day-closing",
    "permission": "payments.cashAdjust",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "dayClosing"
  },
  {
    "key": "profitLoss",
    "label": "Profit & Loss",
    "section": "financeAccounting",
    "surface": "report",
    "route": "/enterprise/profit-loss",
    "permission": "reports.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "profit-loss",
    "supportsDateRange": true
  },
  {
    "key": "costManagement",
    "label": "Cost Management",
    "section": "financeAccounting",
    "surface": "report",
    "route": "/enterprise/cost-management",
    "permission": "reports.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "cost",
    "supportsDateRange": true
  },
  {
    "key": "customerCrm",
    "label": "Customer CRM",
    "section": "customerMarketing",
    "surface": "existing",
    "route": "/customers",
    "permission": "customers.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "customerGroups",
    "label": "Customer Groups",
    "section": "customerMarketing",
    "surface": "resource",
    "route": "/enterprise/customer-groups",
    "permission": "customers.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "description",
        "label": "Description",
        "type": "textarea"
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "customerGroup"
  },
  {
    "key": "loyaltyPrograms",
    "label": "Loyalty Programs",
    "section": "customerMarketing",
    "surface": "existing",
    "route": "/loyalty",
    "permission": "loyalty.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "membershipManagement",
    "label": "Membership Management",
    "section": "customerMarketing",
    "surface": "resource",
    "route": "/enterprise/membership-management",
    "permission": "customers.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "customerId",
        "label": "Customer",
        "type": "customer"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "membership"
  },
  {
    "key": "rewardsCoupons",
    "label": "Rewards & Coupons",
    "section": "customerMarketing",
    "surface": "existing",
    "route": "/discounts",
    "permission": "settings.manage",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "campaignManagement",
    "label": "Campaign Management",
    "section": "customerMarketing",
    "surface": "resource",
    "route": "/enterprise/campaign-management",
    "permission": "customers.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "customerId",
        "label": "Customer",
        "type": "customer"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "campaign"
  },
  {
    "key": "giftCards",
    "label": "Gift Cards",
    "section": "customerMarketing",
    "surface": "resource",
    "route": "/enterprise/gift-cards",
    "permission": "customers.manage",
    "fields": [
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "customerId",
        "label": "Customer",
        "type": "customer"
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "giftCard"
  },
  {
    "key": "customerFeedback",
    "label": "Customer Feedback",
    "section": "customerMarketing",
    "surface": "resource",
    "route": "/enterprise/customer-feedback",
    "permission": "customers.view",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "customerId",
        "label": "Customer",
        "type": "customer"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "feedback"
  },
  {
    "key": "complaintsManagement",
    "label": "Complaints Management",
    "section": "customerMarketing",
    "surface": "resource",
    "route": "/enterprise/complaints-management",
    "permission": "customers.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "customerId",
        "label": "Customer",
        "type": "customer"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "complaint"
  },
  {
    "key": "customerSegmentation",
    "label": "Customer Segmentation",
    "section": "customerMarketing",
    "surface": "report",
    "route": "/enterprise/customer-segmentation",
    "permission": "customers.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "customer-segmentation",
    "supportsDateRange": true
  },
  {
    "key": "staffManagement",
    "label": "Staff Management",
    "section": "workforce",
    "surface": "existing",
    "route": "/staff",
    "permission": "staff.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "userDirectory",
    "label": "User Directory",
    "section": "workforce",
    "surface": "resource",
    "route": "/enterprise/user-directory",
    "permission": "staff.view",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "employeeId",
        "label": "Employee",
        "type": "employee"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "userDirectory"
  },
  {
    "key": "attendance",
    "label": "Attendance",
    "section": "workforce",
    "surface": "resource",
    "route": "/enterprise/attendance",
    "permission": "staff.view",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "employeeId",
        "label": "Employee",
        "type": "employee"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "attendance"
  },
  {
    "key": "shiftScheduling",
    "label": "Shift Scheduling",
    "section": "workforce",
    "surface": "existing",
    "route": "/shifts",
    "permission": "staff.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "leaveManagement",
    "label": "Leave Management",
    "section": "workforce",
    "surface": "resource",
    "route": "/enterprise/leave-management",
    "permission": "staff.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "employeeId",
        "label": "Employee",
        "type": "employee"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "leave"
  },
  {
    "key": "payroll",
    "label": "Payroll",
    "section": "workforce",
    "surface": "resource",
    "route": "/enterprise/payroll",
    "permission": "staff.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "employeeId",
        "label": "Employee",
        "type": "employee"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "payroll"
  },
  {
    "key": "staffPerformance",
    "label": "Staff Performance",
    "section": "workforce",
    "surface": "report",
    "route": "/enterprise/staff-performance",
    "permission": "staff.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "staff-performance",
    "supportsDateRange": true
  },
  {
    "key": "trainingCertification",
    "label": "Training & Certification",
    "section": "workforce",
    "surface": "resource",
    "route": "/enterprise/training-certification",
    "permission": "staff.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "employeeId",
        "label": "Employee",
        "type": "employee"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "training"
  },
  {
    "key": "employeeActivity",
    "label": "Employee Activity",
    "section": "workforce",
    "surface": "report",
    "route": "/enterprise/employee-activity",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "employee-activity",
    "supportsDateRange": true
  },
  {
    "key": "commissionManagement",
    "label": "Commission Management",
    "section": "workforce",
    "surface": "resource",
    "route": "/enterprise/commission-management",
    "permission": "staff.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "employeeId",
        "label": "Employee",
        "type": "employee"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "commission"
  },
  {
    "key": "branchOverview",
    "label": "Branch Overview",
    "section": "multiBranch",
    "surface": "existing",
    "route": "/branches",
    "permission": "branches.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "branchConfiguration",
    "label": "Branch Configuration",
    "section": "multiBranch",
    "surface": "existing",
    "route": "/branches#configuration",
    "permission": "branches.manage",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "branchPerformance",
    "label": "Branch Performance",
    "section": "multiBranch",
    "surface": "report",
    "route": "/enterprise/branch-performance",
    "permission": "branches.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "branch-performance",
    "supportsDateRange": true
  },
  {
    "key": "interBranchTransfers",
    "label": "Inter-Branch Transfers",
    "section": "multiBranch",
    "surface": "resource",
    "route": "/enterprise/inter-branch-transfers",
    "permission": "branches.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "fromBranchId",
        "label": "From branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "toBranchId",
        "label": "To branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "ingredientId",
        "label": "Ingredient",
        "type": "ingredient"
      },
      {
        "name": "quantity",
        "label": "Quantity",
        "type": "number",
        "required": true
      },
      {
        "name": "unit",
        "label": "Unit",
        "type": "text"
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "branchTransfer"
  },
  {
    "key": "branchStockAllocation",
    "label": "Branch Stock Allocation",
    "section": "multiBranch",
    "surface": "resource",
    "route": "/enterprise/branch-stock-allocation",
    "permission": "branches.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "fromBranchId",
        "label": "From branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "toBranchId",
        "label": "To branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "ingredientId",
        "label": "Ingredient",
        "type": "ingredient"
      },
      {
        "name": "quantity",
        "label": "Quantity",
        "type": "number",
        "required": true
      },
      {
        "name": "unit",
        "label": "Unit",
        "type": "text"
      },
      {
        "name": "date",
        "label": "Date",
        "type": "date",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "branchAllocation"
  },
  {
    "key": "branchPricing",
    "label": "Branch Pricing",
    "section": "multiBranch",
    "surface": "resource",
    "route": "/enterprise/branch-pricing",
    "permission": "branches.manage",
    "fields": [
      {
        "name": "menuItemId",
        "label": "Menu item",
        "type": "menuItem"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "amount",
        "label": "Amount",
        "type": "currency",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "branchPricing"
  },
  {
    "key": "branchTaxConfiguration",
    "label": "Branch Tax Configuration",
    "section": "multiBranch",
    "surface": "resource",
    "route": "/enterprise/branch-tax-configuration",
    "permission": "branches.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "payload",
        "label": "Configuration (JSON)",
        "type": "json"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "branchTax"
  },
  {
    "key": "branchUsers",
    "label": "Branch Users",
    "section": "multiBranch",
    "surface": "resource",
    "route": "/enterprise/branch-users",
    "permission": "branches.view",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "employeeId",
        "label": "Employee",
        "type": "employee"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "branchUsers"
  },
  {
    "key": "branchComparison",
    "label": "Branch Comparison",
    "section": "multiBranch",
    "surface": "report",
    "route": "/enterprise/branch-comparison",
    "permission": "branches.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "branch-comparison",
    "supportsDateRange": true
  },
  {
    "key": "consolidatedReports",
    "label": "Consolidated Reports",
    "section": "multiBranch",
    "surface": "report",
    "route": "/enterprise/consolidated-reports",
    "permission": "reports.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "consolidated",
    "supportsDateRange": true
  },
  {
    "key": "executiveReports",
    "label": "Executive Reports",
    "section": "reportsBi",
    "surface": "existing",
    "route": "/reports#summary",
    "permission": "reports.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "salesReports",
    "label": "Sales Reports",
    "section": "reportsBi",
    "surface": "existing",
    "route": "/reports",
    "permission": "reports.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "productReports",
    "label": "Product Reports",
    "section": "reportsBi",
    "surface": "existing",
    "route": "/analytics#products",
    "permission": "reports.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "financialReports",
    "label": "Financial Reports",
    "section": "reportsBi",
    "surface": "report",
    "route": "/enterprise/financial-reports",
    "permission": "reports.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "financial",
    "supportsDateRange": true
  },
  {
    "key": "inventoryReports",
    "label": "Inventory Reports",
    "section": "reportsBi",
    "surface": "report",
    "route": "/enterprise/inventory-reports",
    "permission": "reports.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "inventory",
    "supportsDateRange": true
  },
  {
    "key": "purchaseReports",
    "label": "Purchase Reports",
    "section": "reportsBi",
    "surface": "report",
    "route": "/enterprise/purchase-reports",
    "permission": "reports.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "purchase",
    "supportsDateRange": true
  },
  {
    "key": "customerReports",
    "label": "Customer Reports",
    "section": "reportsBi",
    "surface": "report",
    "route": "/enterprise/customer-reports",
    "permission": "customers.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "customer",
    "supportsDateRange": true
  },
  {
    "key": "staffReports",
    "label": "Staff Reports",
    "section": "reportsBi",
    "surface": "report",
    "route": "/enterprise/staff-reports",
    "permission": "staff.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "staff",
    "supportsDateRange": true
  },
  {
    "key": "kitchenReports",
    "label": "Kitchen Reports",
    "section": "reportsBi",
    "surface": "report",
    "route": "/enterprise/kitchen-reports",
    "permission": "kitchen.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "kitchen",
    "supportsDateRange": true
  },
  {
    "key": "taxReports",
    "label": "Tax Reports",
    "section": "reportsBi",
    "surface": "report",
    "route": "/enterprise/tax-reports",
    "permission": "reports.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "tax",
    "supportsDateRange": true
  },
  {
    "key": "profitabilityAnalysis",
    "label": "Profitability Analysis",
    "section": "reportsBi",
    "surface": "report",
    "route": "/enterprise/profitability-analysis",
    "permission": "reports.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "profitability",
    "supportsDateRange": true
  },
  {
    "key": "customReportBuilder",
    "label": "Custom Report Builder",
    "section": "reportsBi",
    "surface": "resource",
    "route": "/enterprise/custom-report-builder",
    "permission": "reports.export",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "payload",
        "label": "Configuration (JSON)",
        "type": "json"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "customReport",
    "supportsRestore": true
  },
  {
    "key": "scheduledReports",
    "label": "Scheduled Reports",
    "section": "reportsBi",
    "surface": "resource",
    "route": "/enterprise/scheduled-reports",
    "permission": "reports.export",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "trigger",
        "label": "Trigger",
        "type": "select",
        "options": [
          "LOW_STOCK",
          "EXPIRY_SOON",
          "KITCHEN_DELAY",
          "DRAFT_SYNC",
          "DAILY_CLOSING",
          "SCHEDULE"
        ]
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "enabled",
        "label": "Enabled",
        "type": "boolean"
      },
      {
        "name": "cadence",
        "label": "Cadence",
        "type": "select",
        "options": [
          "HOURLY",
          "DAILY",
          "WEEKLY",
          "MONTHLY"
        ]
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "scheduledReport"
  },
  {
    "key": "auditDashboard",
    "label": "Audit Dashboard",
    "section": "auditGovernance",
    "surface": "existing",
    "route": "/audit",
    "permission": "audit.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "activityExplorer",
    "label": "Activity Explorer",
    "section": "auditGovernance",
    "surface": "existing",
    "route": "/audit#activity",
    "permission": "audit.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "createHistory",
    "label": "Create History",
    "section": "auditGovernance",
    "surface": "report",
    "route": "/enterprise/create-history",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "audit-create",
    "supportsDateRange": true
  },
  {
    "key": "updateHistory",
    "label": "Update History",
    "section": "auditGovernance",
    "surface": "report",
    "route": "/enterprise/update-history",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "audit-update",
    "supportsDateRange": true
  },
  {
    "key": "deleteHistory",
    "label": "Delete History",
    "section": "auditGovernance",
    "surface": "report",
    "route": "/enterprise/delete-history",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "audit-delete",
    "supportsDateRange": true
  },
  {
    "key": "restoreHistory",
    "label": "Restore History",
    "section": "auditGovernance",
    "surface": "report",
    "route": "/enterprise/restore-history",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "audit-restore",
    "supportsDateRange": true
  },
  {
    "key": "loginSessionHistory",
    "label": "Login & Session History",
    "section": "auditGovernance",
    "surface": "report",
    "route": "/enterprise/login-session-history",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "audit-login",
    "supportsDateRange": true
  },
  {
    "key": "accessControlHistory",
    "label": "Access Control History",
    "section": "auditGovernance",
    "surface": "report",
    "route": "/enterprise/access-control-history",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "audit-access",
    "supportsDateRange": true
  },
  {
    "key": "approvalHistory",
    "label": "Approval History",
    "section": "auditGovernance",
    "surface": "report",
    "route": "/enterprise/approval-history",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "audit-approval",
    "supportsDateRange": true
  },
  {
    "key": "financialAudit",
    "label": "Financial Audit",
    "section": "auditGovernance",
    "surface": "report",
    "route": "/enterprise/financial-audit",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "audit-financial",
    "supportsDateRange": true
  },
  {
    "key": "inventoryAudit",
    "label": "Inventory Audit",
    "section": "auditGovernance",
    "surface": "report",
    "route": "/enterprise/inventory-audit",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "audit-inventory",
    "supportsDateRange": true
  },
  {
    "key": "configurationAudit",
    "label": "Configuration Audit",
    "section": "auditGovernance",
    "surface": "report",
    "route": "/enterprise/configuration-audit",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "audit-config",
    "supportsDateRange": true
  },
  {
    "key": "securityEvents",
    "label": "Security Events",
    "section": "auditGovernance",
    "surface": "report",
    "route": "/enterprise/security-events",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "audit-security",
    "supportsDateRange": true
  },
  {
    "key": "dataExportHistory",
    "label": "Data Export History",
    "section": "auditGovernance",
    "surface": "report",
    "route": "/enterprise/data-export-history",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "audit-export",
    "supportsDateRange": true
  },
  {
    "key": "recycleBin",
    "label": "Recycle Bin",
    "section": "auditGovernance",
    "surface": "resource",
    "route": "/enterprise/recycle-bin",
    "permission": "audit.view",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "description",
        "label": "Description",
        "type": "textarea"
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "recycleBin",
    "supportsRestore": true
  },
  {
    "key": "complianceReports",
    "label": "Compliance Reports",
    "section": "auditGovernance",
    "surface": "report",
    "route": "/enterprise/compliance-reports",
    "permission": "audit.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "compliance",
    "supportsDateRange": true
  },
  {
    "key": "workflowDashboard",
    "label": "Workflow Dashboard",
    "section": "automationWorkflows",
    "surface": "existing",
    "route": "/automation",
    "permission": "automation.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "workflowBuilder",
    "label": "Workflow Builder",
    "section": "automationWorkflows",
    "surface": "existing",
    "route": "/automation#builder",
    "permission": "automation.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "approvalWorkflows",
    "label": "Approval Workflows",
    "section": "automationWorkflows",
    "surface": "existing",
    "route": "/automation#approvals",
    "permission": "approvals.manage",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "scheduledTasks",
    "label": "Scheduled Tasks",
    "section": "automationWorkflows",
    "surface": "existing",
    "route": "/automation#scheduled-tasks",
    "permission": "automation.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "automationRules",
    "label": "Automation Rules",
    "section": "automationWorkflows",
    "surface": "existing",
    "route": "/automation#rules",
    "permission": "automation.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "eventTriggers",
    "label": "Event Triggers",
    "section": "automationWorkflows",
    "surface": "existing",
    "route": "/automation#triggers",
    "permission": "automation.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "notificationRules",
    "label": "Notification Rules",
    "section": "automationWorkflows",
    "surface": "resource",
    "route": "/enterprise/notification-rules",
    "permission": "automation.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "trigger",
        "label": "Trigger",
        "type": "select",
        "options": [
          "LOW_STOCK",
          "EXPIRY_SOON",
          "KITCHEN_DELAY",
          "DRAFT_SYNC",
          "DAILY_CLOSING",
          "SCHEDULE"
        ]
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "enabled",
        "label": "Enabled",
        "type": "boolean"
      },
      {
        "name": "cadence",
        "label": "Cadence",
        "type": "select",
        "options": [
          "HOURLY",
          "DAILY",
          "WEEKLY",
          "MONTHLY"
        ]
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "notificationRule"
  },
  {
    "key": "lowStockAutomation",
    "label": "Low Stock Automation",
    "section": "automationWorkflows",
    "surface": "report",
    "route": "/enterprise/low-stock-automation",
    "permission": "automation.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "low-stock-automation",
    "supportsDateRange": true
  },
  {
    "key": "expiryAlerts",
    "label": "Expiry Alerts",
    "section": "automationWorkflows",
    "surface": "report",
    "route": "/enterprise/expiry-alerts",
    "permission": "automation.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "expiry-automation",
    "supportsDateRange": true
  },
  {
    "key": "orderEscalations",
    "label": "Order Escalations",
    "section": "automationWorkflows",
    "surface": "report",
    "route": "/enterprise/order-escalations",
    "permission": "automation.view",
    "fields": [
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "startDate",
        "label": "From",
        "type": "date"
      },
      {
        "name": "endDate",
        "label": "To",
        "type": "date"
      },
      {
        "name": "category",
        "label": "Category",
        "type": "text"
      }
    ],
    "columns": [
      "metric",
      "value",
      "comparison"
    ],
    "reportKind": "escalation-automation",
    "supportsDateRange": true
  },
  {
    "key": "dailyClosingAutomation",
    "label": "Daily Closing Automation",
    "section": "automationWorkflows",
    "surface": "resource",
    "route": "/enterprise/daily-closing-automation",
    "permission": "automation.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "trigger",
        "label": "Trigger",
        "type": "select",
        "options": [
          "LOW_STOCK",
          "EXPIRY_SOON",
          "KITCHEN_DELAY",
          "DRAFT_SYNC",
          "DAILY_CLOSING",
          "SCHEDULE"
        ]
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "enabled",
        "label": "Enabled",
        "type": "boolean"
      },
      {
        "name": "cadence",
        "label": "Cadence",
        "type": "select",
        "options": [
          "HOURLY",
          "DAILY",
          "WEEKLY",
          "MONTHLY"
        ]
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "dailyClosing"
  },
  {
    "key": "backgroundJobs",
    "label": "Background Jobs",
    "section": "automationWorkflows",
    "surface": "existing",
    "route": "/automation#execution-history",
    "permission": "automation.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "executionHistory",
    "label": "Execution History",
    "section": "automationWorkflows",
    "surface": "existing",
    "route": "/automation#execution-history",
    "permission": "automation.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "failedJobRecovery",
    "label": "Failed Job Recovery",
    "section": "automationWorkflows",
    "surface": "existing",
    "route": "/automation#failed-jobs",
    "permission": "automation.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "integrationDashboard",
    "label": "Integration Dashboard",
    "section": "integrationsConnectivity",
    "surface": "existing",
    "route": "/integrations",
    "permission": "integrations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "paymentGateways",
    "label": "Payment Gateways",
    "section": "integrationsConnectivity",
    "surface": "existing",
    "route": "/integrations#payment-gateways",
    "permission": "integrations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "onlineOrdering",
    "label": "Online Ordering",
    "section": "integrationsConnectivity",
    "surface": "existing",
    "route": "/integrations#online-ordering",
    "permission": "integrations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "deliveryPlatforms",
    "label": "Delivery Platforms",
    "section": "integrationsConnectivity",
    "surface": "existing",
    "route": "/integrations#delivery-platforms",
    "permission": "integrations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "accountingIntegrations",
    "label": "Accounting Integrations",
    "section": "integrationsConnectivity",
    "surface": "existing",
    "route": "/integrations#accounting",
    "permission": "integrations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "taxIntegrations",
    "label": "GST / Tax Integrations",
    "section": "integrationsConnectivity",
    "surface": "existing",
    "route": "/integrations#tax",
    "permission": "integrations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "emailSms",
    "label": "Email & SMS",
    "section": "integrationsConnectivity",
    "surface": "existing",
    "route": "/integrations#messaging",
    "permission": "integrations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "whatsapp",
    "label": "WhatsApp",
    "section": "integrationsConnectivity",
    "surface": "existing",
    "route": "/integrations#messaging",
    "permission": "integrations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "apiManagement",
    "label": "API Management",
    "section": "integrationsConnectivity",
    "surface": "existing",
    "route": "/integrations#api-management",
    "permission": "integrations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "webhooks",
    "label": "Webhooks",
    "section": "integrationsConnectivity",
    "surface": "existing",
    "route": "/integrations#webhooks",
    "permission": "integrations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "externalSync",
    "label": "External Synchronization",
    "section": "integrationsConnectivity",
    "surface": "existing",
    "route": "/integrations#external-sync",
    "permission": "integrations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "integrationLogs",
    "label": "Integration Logs",
    "section": "integrationsConnectivity",
    "surface": "existing",
    "route": "/integrations#logs",
    "permission": "integrations.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "organizationSettings",
    "label": "Organization Settings",
    "section": "systemAdministration",
    "surface": "existing",
    "route": "/business-settings",
    "permission": "settings.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "businessSettings",
    "label": "Business Settings",
    "section": "systemAdministration",
    "surface": "existing",
    "route": "/business-settings",
    "permission": "settings.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "userManagement",
    "label": "User Management",
    "section": "systemAdministration",
    "surface": "resource",
    "route": "/enterprise/user-management",
    "permission": "staff.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "employeeId",
        "label": "Employee",
        "type": "employee"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "userManagement"
  },
  {
    "key": "roleManagement",
    "label": "Role Management",
    "section": "systemAdministration",
    "surface": "existing",
    "route": "/admin",
    "permission": "superadmin",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "permissionManagement",
    "label": "Permission Management",
    "section": "systemAdministration",
    "surface": "existing",
    "route": "/admin#permissions",
    "permission": "superadmin",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "approvalCenter",
    "label": "Approval Center",
    "section": "systemAdministration",
    "surface": "existing",
    "route": "/automation#approvals",
    "permission": "approvals.manage",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "applicationSettings",
    "label": "Application Settings",
    "section": "systemAdministration",
    "surface": "existing",
    "route": "/settings",
    "permission": "settings.view",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "themeAppearance",
    "label": "Theme & Appearance",
    "section": "systemAdministration",
    "surface": "existing",
    "route": "/theme-designer",
    "permission": "settings.manage",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "localization",
    "label": "Localization",
    "section": "systemAdministration",
    "surface": "resource",
    "route": "/enterprise/localization",
    "permission": "settings.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "payload",
        "label": "Configuration (JSON)",
        "type": "json"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "localization"
  },
  {
    "key": "deviceManagement",
    "label": "Device Management",
    "section": "systemAdministration",
    "surface": "system",
    "route": "/enterprise/device-management",
    "permission": "settings.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "payload",
        "label": "Configuration (JSON)",
        "type": "json"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "device"
  },
  {
    "key": "mobileAppManagement",
    "label": "Mobile App Management",
    "section": "systemAdministration",
    "surface": "existing",
    "route": "/admin/mobile",
    "permission": "superadmin",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "desktopAppManagement",
    "label": "Desktop App Management",
    "section": "systemAdministration",
    "surface": "system",
    "route": "/enterprise/desktop-app-management",
    "permission": "settings.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "payload",
        "label": "Configuration (JSON)",
        "type": "json"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "desktopApp"
  },
  {
    "key": "websiteManagement",
    "label": "Website Management",
    "section": "systemAdministration",
    "surface": "system",
    "route": "/enterprise/website-management",
    "permission": "settings.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "branchId",
        "label": "Branch",
        "type": "branch",
        "required": true
      },
      {
        "name": "payload",
        "label": "Configuration (JSON)",
        "type": "json"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "website"
  },
  {
    "key": "backendApiManagement",
    "label": "Backend & API Management",
    "section": "systemAdministration",
    "surface": "existing",
    "route": "/admin/backend",
    "permission": "superadmin",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  },
  {
    "key": "databaseManagement",
    "label": "Database Management",
    "section": "systemAdministration",
    "surface": "system",
    "route": "/enterprise/database-management",
    "permission": "superadmin",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "database"
  },
  {
    "key": "backupRecovery",
    "label": "Backup & Recovery",
    "section": "systemAdministration",
    "surface": "system",
    "route": "/enterprise/backup-recovery",
    "permission": "superadmin",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "backup"
  },
  {
    "key": "systemHealth",
    "label": "System Health",
    "section": "systemAdministration",
    "surface": "system",
    "route": "/enterprise/system-health",
    "permission": "superadmin",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "health"
  },
  {
    "key": "errorMonitoring",
    "label": "Error Monitoring",
    "section": "systemAdministration",
    "surface": "system",
    "route": "/enterprise/error-monitoring",
    "permission": "superadmin",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "error"
  },
  {
    "key": "securityCenter",
    "label": "Security Center",
    "section": "systemAdministration",
    "surface": "system",
    "route": "/enterprise/security-center",
    "permission": "superadmin",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "security"
  },
  {
    "key": "dataRetention",
    "label": "Data Retention",
    "section": "systemAdministration",
    "surface": "system",
    "route": "/enterprise/data-retention",
    "permission": "superadmin",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "retention"
  },
  {
    "key": "systemLogs",
    "label": "System Logs",
    "section": "systemAdministration",
    "surface": "system",
    "route": "/enterprise/system-logs",
    "permission": "superadmin",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      },
      {
        "name": "notes",
        "label": "Notes",
        "type": "textarea"
      }
    ],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ],
    "workflow": "systemLog"
  },
  {
    "key": "themeProfiles",
    "label": "Theme Profiles",
    "section": "systemAdministration",
    "surface": "resource",
    "route": "/enterprise/theme-profiles",
    "permission": "settings.manage",
    "fields": [
      {
        "name": "name",
        "label": "Name",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "label": "Code",
        "type": "text"
      },
      {
        "name": "payload",
        "label": "Configuration (JSON)",
        "type": "json"
      },
      {
        "name": "status",
        "label": "Status",
        "type": "select",
        "options": [
          "ACTIVE",
          "PENDING",
          "IN_PROGRESS",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED"
        ]
      }
    ],
    "columns": [
      "name",
      "code",
      "status",
      "updatedAt"
    ],
    "supportsRestore": true
  },
  {
    "key": "subscriptionManagement",
    "label": "Subscription Management",
    "section": "systemAdministration",
    "surface": "existing",
    "route": "/admin/subscriptions",
    "permission": "superadmin",
    "fields": [],
    "columns": [
      "name",
      "status",
      "branchId",
      "createdAt"
    ]
  }
];

export const ENTERPRISE_DESCRIPTOR_BY_KEY: ReadonlyMap<string, EnterpriseDescriptor> = new Map(
  ENTERPRISE_DESCRIPTORS.map((descriptor) => [descriptor.key, descriptor]),
);

export const ENTERPRISE_REGISTRY_KEYS: readonly string[] = ENTERPRISE_DESCRIPTORS.map((item) => item.key);

export const ENTERPRISE_RESOURCE_DESCRIPTORS: readonly EnterpriseDescriptor[] = ENTERPRISE_DESCRIPTORS.filter(
  (item) => item.surface === "resource",
);

export const ENTERPRISE_REPORT_DESCRIPTORS: readonly EnterpriseDescriptor[] = ENTERPRISE_DESCRIPTORS.filter(
  (item) => item.surface === "report",
);

export const ENTERPRISE_SYSTEM_DESCRIPTORS: readonly EnterpriseDescriptor[] = ENTERPRISE_DESCRIPTORS.filter(
  (item) => item.surface === "system",
);

/** Keys whose workflow handlers persist real side effects in transactional code. */
export const ENTERPRISE_TRANSACTIONAL_WORKFLOWS: ReadonlySet<string> = new Set([
  "stockTransfer",
  "stockCount",
  "cashMovement",
  "cashRegister",
  "cashDrawer",
  "expense",
  "supplierPayment",
  "creditNote",
  "dayClosing",
  "dailyClosing",
]);

/** Finance workflows persisted as EnterpriseRecord rows and consumed by reports. */
export const ENTERPRISE_FINANCE_WORKFLOWS: readonly string[] = [
  "cashMovement",
  "cashRegister",
  "cashDrawer",
  "expense",
  "supplierPayment",
  "creditNote",
  "dayClosing",
  "dailyClosing",
];

/** Resolve the allowlisted resource keys that implement one or more workflows. */
export function enterpriseKeysForWorkflows(...workflows: string[]): string[] {
  const wanted = new Set(workflows);
  return ENTERPRISE_DESCRIPTORS.filter((descriptor) => descriptor.workflow && wanted.has(descriptor.workflow)).map(
    (descriptor) => descriptor.key
  );
}

export function findEnterpriseDescriptor(key: string, surface?: EnterpriseSurface): EnterpriseDescriptor | undefined {
  const descriptor = ENTERPRISE_DESCRIPTOR_BY_KEY.get(key);
  return descriptor && (!surface || descriptor.surface === surface) ? descriptor : undefined;
}
