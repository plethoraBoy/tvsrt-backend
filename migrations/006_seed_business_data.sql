-- 006_seed_business_data.sql — MANUAL APPLICATION ONLY.
-- Additive demo data for empty POS tables. No DELETE / TRUNCATE / UPDATE of
-- existing rows. Every insert uses ON CONFLICT DO NOTHING so re-running is safe.
-- Tables holding real data (User, Role, Permission, RolePermission, Branch,
-- Restaurant, PageAccessGrant, RefreshToken, PasswordResetOtp, AuditLog,
-- IdempotencyKey) are deliberately left alone.
-- Apply 005_additive_schema.sql first if the enterprise/KOT tables are missing.

-- Core catalogue -----------------------------------------------------------
INSERT INTO "MenuCategory" ("id", "name", "nameTa", "sortOrder", "updatedAt") VALUES
    ('seed-cat-starters', 'Starters', 'தொடக்க உணவுகள்', 0, NOW()),
    ('seed-cat-mains', 'Main Course', 'முக்கிய உணவு', 1, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "MenuItem" ("id", "categoryId", "name", "nameTa", "price", "cost", "available", "updatedAt") VALUES
    ('seed-item-paneer', 'seed-cat-starters', 'Paneer Tikka', 'பேனர் டிக்கா', 320, 140, true, NOW()),
    ('seed-item-biryani', 'seed-cat-mains', 'Chicken Biryani', 'சிக்கன் பிரியாணி', 480, 220, true, NOW()),
    ('seed-item-dosa', 'seed-cat-mains', 'Masala Dosa', 'மசாலா தோசை', 180, 70, true, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "MenuVariant" ("id", "menuItemId", "name", "priceDelta", "available") VALUES
    ('seed-variant-large', 'seed-item-biryani', 'Large', 120, true)
ON CONFLICT DO NOTHING;

INSERT INTO "Ingredient" ("id", "name", "unit", "minStock", "costPerUnit", "updatedAt") VALUES
    ('seed-ing-rice', 'Rice', 'kg', 10, 60, NOW()),
    ('seed-ing-paneer', 'Paneer', 'kg', 5, 240, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "Inventory" ("id", "ingredientId", "branchId", "quantity", "updatedAt")
SELECT 'seed-inv-rice', 'seed-ing-rice', id, 25, NOW() FROM "Branch" ORDER BY "createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "Inventory" ("id", "ingredientId", "branchId", "quantity", "updatedAt")
SELECT 'seed-inv-paneer', 'seed-ing-paneer', id, 3, NOW() FROM "Branch" ORDER BY "createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "Supplier" ("id", "name", "contact", "phone", "updatedAt") VALUES
    ('seed-sup-local', 'Chennai Supplies', 'Ravi', '9876543211', NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "PurchaseOrder" ("id", "supplierId", "branchId", "status", "total", "updatedAt")
SELECT 'seed-po-1', 'seed-sup-local', id, 'RECEIVED', 6000, NOW() FROM "Branch" ORDER BY "createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "Customer" ("id", "name", "phone", "loyaltyPoints", "updatedAt") VALUES
    ('seed-cust-1', 'Arjun', '9000000001', 120, NOW()),
    ('seed-cust-2', 'Meera', '9000000002', 40, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "Floor" ("id", "branchId", "name", "sortOrder")
SELECT 'seed-floor-ground', id, 'Ground Floor', 0 FROM "Branch" ORDER BY "createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "Floor" ("id", "branchId", "name", "sortOrder")
SELECT 'seed-floor-rooftop', id, 'Rooftop', 1 FROM "Branch" ORDER BY "createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "DiningTable" ("id", "floorId", "number", "capacity", "status", "posX", "posY") VALUES
    ('seed-table-1', 'seed-floor-ground', '101', 4, 'AVAILABLE', 40, 40),
    ('seed-table-2', 'seed-floor-ground', '102', 4, 'AVAILABLE', 180, 40),
    ('seed-table-3', 'seed-floor-rooftop', '201', 6, 'AVAILABLE', 40, 40)
ON CONFLICT DO NOTHING;

-- Orders, billing and kitchen ----------------------------------------------
INSERT INTO "Order" ("id", "orderNumber", "branchId", "tableId", "type", "status", "subtotal", "tax", "total", "updatedAt")
SELECT 'seed-order-1', 'ORD-SEED-1001', b.id, 'seed-table-1', 'DINE_IN', 'COMPLETED', 800, 40, 840, NOW()
FROM "Branch" b ORDER BY b."createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "OrderItem" ("id", "orderId", "menuItemId", "quantity", "unitPrice", "total", "status") VALUES
    ('seed-oi-1', 'seed-order-1', 'seed-item-biryani', 1, 480, 480, 'SERVED'),
    ('seed-oi-2', 'seed-order-1', 'seed-item-paneer', 1, 320, 320, 'SERVED')
ON CONFLICT DO NOTHING;

INSERT INTO "Payment" ("id", "orderId", "method", "amount", "status", "createdAt") VALUES
    ('seed-pay-1', 'seed-order-1', 'CASH', 840, 'SUCCESS', NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "Invoice" ("id", "orderId", "invoiceNumber", "cgst", "sgst", "subtotal", "total", "createdAt") VALUES
    ('seed-inv-1', 'seed-order-1', 'INV-SEED-1001', 20, 20, 800, 840, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "KitchenTicket" ("id", "orderId", "station", "status", "priority", "createdAt") VALUES
    ('seed-ticket-1', 'seed-order-1', 'MAIN', 'COMPLETED', 2, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "Refund" ("id", "orderId", "amount", "reason", "createdAt") VALUES
    ('seed-refund-1', 'seed-order-1', 100, 'Demo refund', NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "OrderItemAddon" ("id", "orderItemId", "addonName", "price", "quantity") VALUES
    ('seed-oia-1', 'seed-oi-1', 'Extra spice', 10, 1)
ON CONFLICT DO NOTHING;

INSERT INTO "OrderSplit" ("id", "orderId", "totalMinor", "splits", "createdAt", "updatedAt") VALUES
    ('seed-split-1', 'seed-order-1', 84000, '[{"method":"CASH","amount":84000}]'::jsonb, NOW(), NOW())
ON CONFLICT DO NOTHING;

-- Settings and configuration -----------------------------------------------
INSERT INTO "Setting" ("id", "key", "value") VALUES
    ('seed-setting-name', 'restaurantName', '"The Skyview Rooftop"'),
    ('seed-setting-hours', 'closingTime', '"02:00"')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "TaxConfig" ("id", "name", "cgst", "sgst", "igst", "serviceCharge", "active", "updatedAt") VALUES
    ('seed-tax-1', 'GST 5%', 2.5, 2.5, 0, 0, true, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "Discount" ("id", "name", "type", "value", "active") VALUES
    ('seed-disc-1', 'Opening Offer', 'PERCENT', 10, true)
ON CONFLICT DO NOTHING;

INSERT INTO "KitchenStation" ("id", "name", "code", "active", "sortOrder", "updatedAt") VALUES
    ('seed-station-main', 'Main Kitchen', 'MAIN', true, 0, NOW()),
    ('seed-station-tandoor', 'Tandoor', 'TANDOOR', true, 1, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "IntegrationConnection" ("id", "provider", "displayName", "enabled", "status", "branchId", "createdAt", "updatedAt")
SELECT 'seed-conn-1', 'WHATSAPP', 'WhatsApp', true, 'CONNECTED', b.id, NOW(), NOW()
FROM "Branch" b ORDER BY b."createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "LoyaltyProgramConfig" ("id", "restaurantId", "updatedAt") VALUES
    ('seed-loyalty-config', 'default', NOW())
ON CONFLICT DO NOTHING;

-- Add-ons and recipes -------------------------------------------------------
INSERT INTO "AddonGroup" ("id", "name", "nameTa", "required", "minSelect", "maxSelect") VALUES
    ('seed-addongroup-1', 'Extras', 'கூடுதல்கள்', false, 0, 2)
ON CONFLICT DO NOTHING;

INSERT INTO "Addon" ("id", "groupId", "name", "price", "available") VALUES
    ('seed-addon-1', 'seed-addongroup-1', 'Extra cheese', 40, true),
    ('seed-addon-2', 'seed-addongroup-1', 'Extra spice', 10, true)
ON CONFLICT DO NOTHING;

INSERT INTO "MenuItemAddonGroup" ("menuItemId", "addonGroupId") VALUES
    ('seed-item-paneer', 'seed-addongroup-1')
ON CONFLICT DO NOTHING;

INSERT INTO "Recipe" ("id", "menuItemId", "name") VALUES
    ('seed-recipe-1', 'seed-item-biryani', 'Biryani recipe')
ON CONFLICT DO NOTHING;

INSERT INTO "RecipeItem" ("id", "recipeId", "ingredientId", "quantity", "unit") VALUES
    ('seed-recipeitem-1', 'seed-recipe-1', 'seed-ing-rice', 0.3, 'kg')
ON CONFLICT DO NOTHING;

-- Inventory detail ----------------------------------------------------------
INSERT INTO "PurchaseOrderItem" ("id", "purchaseOrderId", "ingredientId", "quantity", "unitCost", "receivedQty") VALUES
    ('seed-poi-1', 'seed-po-1', 'seed-ing-rice', 100, 60, 100)
ON CONFLICT DO NOTHING;

INSERT INTO "IngredientBatch" ("id", "batchCode", "branchId", "ingredientId", "quantity", "expiryDate", "updatedAt")
SELECT 'seed-batch-1', 'B-001', b.id, 'seed-ing-rice', 25, NOW() + INTERVAL '90 days', NOW()
FROM "Branch" b ORDER BY b."createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "BatchUsage" ("id", "batchId", "quantity", "usageType", "reason") VALUES
    ('seed-batchusage-1', 'seed-batch-1', 1.5, 'USAGE', 'Demo order')
ON CONFLICT DO NOTHING;

INSERT INTO "StockAdjustment" ("id", "branchId", "ingredientId", "type", "quantity", "reason")
SELECT 'seed-adjust-1', b.id, 'seed-ing-rice', 'ADD', 5, 'Demo correction'
FROM "Branch" b ORDER BY b."createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "WasteRecord" ("id", "branchId", "ingredientId", "quantity", "reason")
SELECT 'seed-waste-1', b.id, 'seed-ing-paneer', 0.5, 'SPOILAGE'
FROM "Branch" b ORDER BY b."createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "MenuAvailabilitySchedule" ("id", "menuItemId", "branchId", "dayOfWeek", "startMinute", "endMinute", "updatedAt")
SELECT 'seed-schedule-1', 'seed-item-dosa', b.id, 1, 480, 1320, NOW()
FROM "Branch" b ORDER BY b."createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "BranchMenuPrice" ("id", "branchId", "menuItemId", "price", "updatedAt")
SELECT 'seed-branchprice-1', b.id, 'seed-item-biryani', 499, NOW()
FROM "Branch" b ORDER BY b."createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

-- Customers, staff and operations -------------------------------------------
INSERT INTO "Feedback" ("id", "customerId", "orderId", "rating", "comment") VALUES
    ('seed-feedback-1', 'seed-cust-1', 'seed-order-1', 5, 'Great service')
ON CONFLICT DO NOTHING;

INSERT INTO "Shift" ("id", "userId", "branchId", "startTime", "status")
SELECT 'seed-shift-1', u.id, b.id, NOW(), 'OPEN'
FROM (SELECT id FROM "User" ORDER BY "createdAt" LIMIT 1) u
CROSS JOIN (SELECT id FROM "Branch" ORDER BY "createdAt" LIMIT 1) b
ON CONFLICT DO NOTHING;

INSERT INTO "Attendance" ("id", "userId", "clockIn", "date")
SELECT 'seed-attendance-1', id, NOW(), CURRENT_DATE FROM "User" ORDER BY "createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "Reservation" ("id", "tableId", "customerName", "phone", "partySize", "time", "status") VALUES
    ('seed-res-1', 'seed-table-1', 'Kavya', '9000000003', 4, NOW() + INTERVAL '2 hours', 'PENDING')
ON CONFLICT DO NOTHING;

INSERT INTO "LoyaltyTransaction" ("id", "customerId", "points", "type") VALUES
    ('seed-loyalty-1', 'seed-cust-1', 120, 'EARN')
ON CONFLICT DO NOTHING;

INSERT INTO "PosDraft" ("id", "userId", "key", "payload", "branchId", "updatedAt")
SELECT 'seed-draft-1', u.id, 'draft-seed-table-1', '{"items":[]}', b.id, NOW()
FROM (SELECT id FROM "User" ORDER BY "createdAt" LIMIT 1) u
CROSS JOIN (SELECT id FROM "Branch" ORDER BY "createdAt" LIMIT 1) b
ON CONFLICT DO NOTHING;

-- Automation and integrations ----------------------------------------------
INSERT INTO "WorkflowRule" ("id", "name", "description", "trigger", "conditions", "actions", "enabled", "branchId", "updatedAt")
SELECT 'seed-rule-1', 'Low stock alert', 'Notifies managers when stock is low', 'INVENTORY_LOW', '[]'::jsonb, '[]'::jsonb, true, b.id, NOW()
FROM "Branch" b ORDER BY b."createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "ScheduledTask" ("id", "name", "ruleId", "cadence", "nextRunAt", "branchId", "updatedAt")
SELECT 'seed-task-1', 'Daily stock check', 'seed-rule-1', 'DAILY', NOW() + INTERVAL '1 day', b.id, NOW()
FROM "Branch" b ORDER BY b."createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "WorkflowRun" ("id", "ruleId", "branchId", "status", "matched", "details")
SELECT 'seed-run-1', 'seed-rule-1', b.id, 'SUCCESS', 1, '[]'
FROM "Branch" b ORDER BY b."createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO "WorkflowApproval" ("id", "title", "status", "payload", "updatedAt") VALUES
    ('seed-approval-1', 'Demo discount approval', 'PENDING', '{}'::jsonb, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "ApprovalRequest" ("id", "subject", "status", "requestedById", "branchId", "updatedAt")
SELECT 'seed-approvalreq-1', 'Demo refund approval', 'PENDING', u.id, b.id, NOW()
FROM (SELECT id FROM "User" ORDER BY "createdAt" LIMIT 1) u
CROSS JOIN (SELECT id FROM "Branch" ORDER BY "createdAt" LIMIT 1) b
ON CONFLICT DO NOTHING;

INSERT INTO "IntegrationLog" ("id", "provider", "event", "status", "message") VALUES
    ('seed-intlog-1', 'WHATSAPP', 'SEND_RECEIPT', 'SUCCESS', 'Demo receipt')
ON CONFLICT DO NOTHING;

-- Table floor management ----------------------------------------------------
INSERT INTO "TableMergeGroup" ("id", "branchId", "floorId", "tableIds", "primaryTableId", "createdAt")
SELECT 'seed-merge-1', b.id, 'seed-floor-ground', '["seed-table-1","seed-table-2"]'::jsonb, 'seed-table-1', NOW()
FROM "Branch" b ORDER BY b."createdAt" LIMIT 1
ON CONFLICT DO NOTHING;

-- Enterprise / subscription -------------------------------------------------
INSERT INTO "EnterpriseRecord" ("id", "key", "name", "status", "payload", "updatedAt") VALUES
    ('seed-enterprise-1', 'themeProfiles', 'Default theme', 'ACTIVE', '{"accent":"#f59e0b"}'::jsonb, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "Tenant" ("id", "slug", "name", "status", "updatedAt") VALUES
    ('seed-tenant-1', 'skyview', 'The Skyview Rooftop', 'ACTIVE', NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "Plan" ("id", "code", "name", "priceMinor", "currency", "interval", "active", "updatedAt") VALUES
    ('seed-plan-1', 'standard', 'Standard', 99900, 'INR', 'MONTHLY', true, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "PlanFeature" ("id", "planId", "featureKey", "limitValue", "updatedAt") VALUES
    ('seed-planfeature-1', 'seed-plan-1', 'orders', 5000, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "Subscription" ("id", "tenantId", "planId", "status", "updatedAt") VALUES
    ('seed-sub-1', 'seed-tenant-1', 'seed-plan-1', 'ACTIVE', NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "CreditBalance" ("id", "tenantId", "metric", "balance", "updatedAt") VALUES
    ('seed-credit-1', 'seed-tenant-1', 'orders', 100, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "FeatureGrant" ("id", "tenantId", "featureKey", "effect", "updatedAt") VALUES
    ('seed-feature-1', 'seed-tenant-1', 'reports', 'ALLOW', NOW())
ON CONFLICT DO NOTHING;

INSERT INTO "UsageRecord" ("id", "tenantId", "metric", "quantity", "idempotencyKey") VALUES
    ('seed-usage-1', 'seed-tenant-1', 'orders', 12, 'seed-usage-key-1')
ON CONFLICT DO NOTHING;

INSERT INTO "RegisteredDevice" ("id", "tenantId", "deviceId", "label", "role", "updatedAt") VALUES
    ('seed-device-1', 'seed-tenant-1', 'pos-terminal-1', 'POS Terminal 1', 'CASHIER', NOW())
ON CONFLICT DO NOTHING;
