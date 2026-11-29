-- Small local dataset so the web app can be exercised against real rows.
INSERT INTO "MenuCategory" ("id", "name", "nameTa", "sortOrder", "updatedAt") VALUES
    ('cat-starters', 'Starters', 'தொடக்க உணவுகள்', 0, NOW()),
    ('cat-mains', 'Main Course', 'முக்கிய உணவு', 1, NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "MenuItem" ("id", "categoryId", "name", "nameTa", "price", "cost", "available", "updatedAt") VALUES
    ('item-paneer', 'cat-starters', 'Paneer Tikka', 'பேனர் டிக்கா', 320, 140, true, NOW()),
    ('item-biryani', 'cat-mains', 'Chicken Biryani', 'சிக்கன் பிரியாணி', 480, 220, true, NOW()),
    ('item-dosa', 'cat-mains', 'Masala Dosa', 'மசாலா தோசை', 180, 70, true, NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "MenuVariant" ("id", "menuItemId", "name", "priceDelta", "available") VALUES
    ('variant-large', 'item-biryani', 'Large', 120, true)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Ingredient" ("id", "name", "unit", "minStock", "costPerUnit", "updatedAt") VALUES
    ('ing-rice', 'Rice', 'kg', 10, 60, NOW()),
    ('ing-paneer', 'Paneer', 'kg', 5, 240, NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Inventory" ("id", "ingredientId", "branchId", "quantity", "updatedAt") VALUES
    ('inv-rice', 'ing-rice', 'branch-main', 25, NOW()),
    ('inv-paneer', 'ing-paneer', 'branch-main', 2, NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Supplier" ("id", "name", "contact", "phone", "updatedAt") VALUES
    ('sup-local', 'Chennai Supplies', 'Ravi', '9876543211', NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "PurchaseOrder" ("id", "supplierId", "branchId", "status", "total", "updatedAt") VALUES
    ('po-1', 'sup-local', 'branch-main', 'RECEIVED', 6000, NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Customer" ("id", "name", "phone", "loyaltyPoints", "updatedAt") VALUES
    ('cust-1', 'Arjun', '9000000001', 120, NOW()),
    ('cust-2', 'Meera', '9000000002', 40, NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Floor" ("id", "branchId", "name", "sortOrder") VALUES
    ('floor-ground', 'branch-main', 'Ground Floor', 0),
    ('floor-rooftop', 'branch-main', 'Rooftop', 1)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "DiningTable" ("id", "floorId", "number", "capacity", "status", "posX", "posY") VALUES
    ('table-1', 'floor-ground', '1', 4, 'AVAILABLE', 40, 40),
    ('table-2', 'floor-ground', '2', 4, 'OCCUPIED', 180, 40),
    ('table-3', 'floor-rooftop', '9', 6, 'AVAILABLE', 40, 40)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Order" ("id", "orderNumber", "branchId", "tableId", "type", "status", "subtotal", "tax", "total", "updatedAt") VALUES
    ('order-1', 'ORD-1001', 'branch-main', 'table-2', 'DINE_IN', 'PENDING', 800, 40, 840, NOW()),
    ('order-2', 'ORD-1002', 'branch-main', NULL, 'TAKEAWAY', 'COMPLETED', 480, 24, 504, NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "OrderItem" ("id", "orderId", "menuItemId", "quantity", "unitPrice", "total", "status") VALUES
    ('oi-1', 'order-1', 'item-biryani', 1, 480, 480, 'PENDING'),
    ('oi-2', 'order-1', 'item-paneer', 1, 320, 320, 'PENDING'),
    ('oi-3', 'order-2', 'item-biryani', 1, 480, 480, 'SERVED')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Payment" ("id", "orderId", "method", "amount", "status") VALUES
    ('pay-1', 'order-2', 'UPI', 504, 'SUCCESS')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Invoice" ("id", "orderId", "invoiceNumber", "cgst", "sgst", "subtotal", "total") VALUES
    ('inv-1', 'order-2', 'INV-1002', 12, 12, 480, 504)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "KitchenTicket" ("id", "orderId", "station", "status", "priority") VALUES
    ('ticket-1', 'order-1', 'MAIN', 'PENDING', 2)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Setting" ("id", "key", "value") VALUES
    ('setting-name', 'restaurantName', '"The Skyview Rooftop"'),
    ('setting-gst', 'gstin', '"33ABCDE1234F1Z5"')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "TaxConfig" ("id", "name", "cgst", "sgst", "igst", "serviceCharge", "active", "updatedAt") VALUES
    ('tax-1', 'GST 5%', 2.5, 2.5, 5, 0, true, NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Discount" ("id", "name", "type", "value", "active") VALUES
    ('disc-1', 'Opening Offer', 'PERCENT', 10, true)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "AuditLog" ("id", "userId", "action", "entity", "entityId", "createdAt") VALUES
    ('audit-1', 'user-admin', 'LOGIN', 'User', 'user-admin', NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Shift" ("id", "userId", "branchId", "startTime", "status") VALUES
    ('shift-1', 'user-admin', 'branch-main', NOW(), 'OPEN')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Attendance" ("id", "userId", "clockIn", "date") VALUES
    ('att-1', 'user-admin', NOW(), CURRENT_DATE)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Reservation" ("id", "tableId", "customerName", "phone", "partySize", "time", "status") VALUES
    ('res-1', 'table-1', 'Kavya', '9000000003', 4, NOW() + INTERVAL '2 hours', 'PENDING')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "WorkflowRule" ("id", "name", "description", "trigger", "conditions", "actions", "enabled", "branchId", "updatedAt") VALUES
    ('rule-1', 'Low stock alert', 'Notifies managers when stock is low', 'INVENTORY_LOW', '[]'::jsonb, '[]'::jsonb, true, 'branch-main', NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "IntegrationConnection" ("id", "provider", "displayName", "enabled", "status", "branchId", "createdAt", "updatedAt") VALUES
    ('conn-1', 'WHATSAPP', 'WhatsApp', true, 'CONNECTED', 'branch-main', NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "EnterpriseRecord" ("id", "key", "name", "status", "payload", "updatedAt") VALUES
    ('theme-1', 'themeProfiles', 'Default theme', 'ACTIVE', '{"accent":"#f59e0b"}'::jsonb, NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "WasteRecord" ("id", "branchId", "ingredientId", "quantity", "reason") VALUES
    ('waste-1', 'branch-main', 'ing-paneer', 0.5, 'SPOILAGE')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "LoyaltyTransaction" ("id", "customerId", "points", "type") VALUES
    ('loyalty-1', 'cust-1', 120, 'EARN')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "PosDraft" ("id", "userId", "key", "payload", "branchId", "updatedAt") VALUES
    ('draft-1', 'user-admin', 'draft-table-2', '{"items":[]}'::jsonb, 'branch-main', NOW())
ON CONFLICT ("id") DO NOTHING;
