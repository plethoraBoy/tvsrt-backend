import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/utils/password.js";

const prisma = new PrismaClient();

async function main() {
  // permissions
  const permKeys = [
    { key: "manage_menu", label: "Manage Menu" },
    { key: "manage_orders", label: "Manage Orders" },
    { key: "manage_tables", label: "Manage Tables" },
    { key: "manage_inventory", label: "Manage Inventory" },
    { key: "manage_staff", label: "Manage Staff" },
    { key: "manage_customers", label: "Manage Customers" },
    { key: "view_reports", label: "View Reports" },
    { key: "process_refunds", label: "Process Refunds" },
    { key: "manage_settings", label: "Manage Settings" },
    { key: "staff.view", label: "View Staff" },
    { key: "staff.create", label: "Create Staff" },
    { key: "staff.update", label: "Edit Staff" },
    { key: "staff.delete", label: "Delete Staff" },
    { key: "roles.view", label: "View Roles" },
    { key: "roles.create", label: "Create Roles" },
    { key: "roles.update", label: "Edit Roles" },
    { key: "roles.delete", label: "Delete Roles" },
    { key: "permissions.view", label: "View Permissions" },
    // Page-level access management keys. Superadmins already hold them through
    // the wildcard; seeding the rows keeps new keys grantable in Role Management.
    { key: "access.view", label: "View Page Access" },
    { key: "access.assign", label: "Assign Page Access" },
    { key: "access.revoke", label: "Revoke Page Access" },
    { key: "access.export", label: "Export Page Access" },
    // Automation approval decisions are enforced by the backend. This key is
    // deliberately not part of the shared UI permission vocabulary yet.
    { key: "approvals.manage", label: "Decide Approval Requests" },
  ];
  // Reconcile labels so existing databases receive new permissions on reseed.
  for (const p of permKeys) {
    await prisma.permission.upsert({ where: { key: p.key }, update: { label: p.label }, create: p });
  }

  // roles
  const roleNames = ["Super Admin", "Restaurant Owner", "Branch Manager", "Cashier", "Waiter", "Kitchen Staff", "Inventory Manager", "Accountant"];
  const roles: Record<string, any> = {};
  for (const name of roleNames) {
    roles[name] = await prisma.role.upsert({ where: { name }, update: { description: name }, create: { name, description: name } });
  }
  // Superadmin alone receives role/permission administration keys. Restaurant
  // Owner keeps every operational permission but cannot manage roles.
  const adminOnly = new Set(["roles.view", "roles.create", "roles.update", "roles.delete", "permissions.view"]);
  const allPerms = await prisma.permission.findMany();
  const grants: Array<[string, string]> = [];
  for (const p of allPerms) {
    grants.push(["Super Admin", p.key]);
    if (!adminOnly.has(p.key)) grants.push(["Restaurant Owner", p.key]);
  }
  for (const [rname, key] of grants) {
    const permission = allPerms.find((p) => p.key === key);
    if (!permission) continue;
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: roles[rname].id, permissionId: permission.id } },
      update: {},
      create: { roleId: roles[rname].id, permissionId: permission.id },
    });
  }
  // Approval decisions are registered in the backend permission matrix and
  // granted explicitly to owner/manager roles. Superadmin also resolves them
  // through its wildcard; cashiers and other operational roles do not.
  const approvalPermission = allPerms.find((p) => p.key === "approvals.manage");
  if (approvalPermission) {
    for (const roleName of ["Restaurant Owner", "Branch Manager"]) {
      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: { roleId: roles[roleName].id, permissionId: approvalPermission.id },
        },
        update: {},
        create: { roleId: roles[roleName].id, permissionId: approvalPermission.id },
      });
    }
  }

  // restaurant
  let restaurant = await prisma.restaurant.findFirst();
  if (!restaurant) restaurant = await prisma.restaurant.create({ data: { name: "The Skyview Rooftop", address: "Chennai, India", phone: "9876543210", gstin: "33ABCDE1234F1Z5" } });

  // branch
  let branch = await prisma.branch.findFirst();
  if (!branch) branch = await prisma.branch.create({ data: { restaurantId: restaurant.id, name: "Main Branch", code: "MAIN" } });

  // floors
  let floor = await prisma.floor.findFirst({ where: { branchId: branch.id } });
  if (!floor) floor = await prisma.floor.create({ data: { branchId: branch.id, name: "Ground Floor", sortOrder: 0 } });
  const floor2 = await prisma.floor.findFirst({ where: { branchId: branch.id, name: "Rooftop" } }) || await prisma.floor.create({ data: { branchId: branch.id, name: "Rooftop", sortOrder: 1 } });

  // tables
  const tableCount = await prisma.diningTable.count({ where: { floorId: floor.id } });
  if (tableCount === 0) {
    for (let i = 1; i <= 8; i++) {
      await prisma.diningTable.create({ data: { floorId: floor.id, number: String(i), capacity: 4, posX: (i - 1) % 4 * 120, posY: Math.floor((i - 1) / 4) * 120 } });
    }
    for (let i = 9; i <= 12; i++) {
      await prisma.diningTable.create({ data: { floorId: floor2.id, number: String(i), capacity: 6, posX: (i - 9) % 4 * 120, posY: 0 } });
    }
  }

  // categories
  const catData = [
    { name: "Starters", nameTa: "தொடக்க உணவுகள்" },
    { name: "Main Course", nameTa: "முக்கிய உணவு" },
    { name: "Biryani", nameTa: "பிரியாணி" },
    { name: "Beverages", nameTa: "பானங்கள்" },
    { name: "Desserts", nameTa: "இனிப்புகள்" },
  ];
  const cats: any[] = [];
  for (let i = 0; i < catData.length; i++) {
    const c = await prisma.menuCategory.upsert({ where: { id: `cat-${i}` }, update: {}, create: { id: `cat-${i}`, name: catData[i].name, nameTa: catData[i].nameTa, sortOrder: i } });
    cats.push(c);
  }

  // menu items
  const items = [
    { name: "Chicken 65", nameTa: "சிக்கன் 65", cat: 0, price: 220, veg: false, best: true, station: "MAIN" },
    { name: "Paneer Tikka", nameTa: "பனீர் திக்கா", cat: 0, price: 180, veg: true, best: false, station: "GRILL" },
    { name: "Butter Chicken", nameTa: "பட்டர் சிக்கன்", cat: 1, price: 320, veg: false, best: true, station: "MAIN" },
    { name: "Dal Makhani", nameTa: "தால் மக்கானி", cat: 1, price: 200, veg: true, best: false, station: "MAIN" },
    { name: "Chicken Biryani", nameTa: "சிக்கன் பிரியாணி", cat: 2, price: 280, veg: false, best: true, station: "MAIN" },
    { name: "Veg Biryani", nameTa: "வெஜ் பிரியாணி", cat: 2, price: 220, veg: true, best: false, station: "MAIN" },
    { name: "Mango Lassi", nameTa: "மாம்பழ லஸ்ஸி", cat: 3, price: 90, veg: true, best: false, station: "BEVERAGES" },
    { name: "Cold Coffee", nameTa: "குளிர் காபி", cat: 3, price: 120, veg: true, best: false, station: "BEVERAGES" },
    { name: "Gulab Jamun", nameTa: "குலாப் ஜாமுன்", cat: 4, price: 80, veg: true, best: false, station: "DESSERTS" },
  ];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    await prisma.menuItem.upsert({
      where: { id: `item-${i}` },
      update: {},
      create: {
        id: `item-${i}`,
        categoryId: cats[it.cat].id,
        name: it.name,
        nameTa: it.nameTa,
        price: it.price,
        cost: it.price * 0.4,
        isVeg: it.veg,
        isBestseller: it.best,
        taxRate: 5,
        station: it.station,
        description: `Delicious ${it.name}`,
      },
    });
  }

  // addon group
  const ag = await prisma.addonGroup.upsert({ where: { id: "ag-spice" }, update: {}, create: { id: "ag-spice", name: "Spice Level", nameTa: "காரம்", required: true, maxSelect: 1 } });
  for (const a of [{ name: "Mild", nameTa: "மிதமான", price: 0 }, { name: "Medium", nameTa: "நடுத்தர", price: 0 }, { name: "Spicy", nameTa: "காரம்", price: 10 }]) {
    await prisma.addon.upsert({ where: { id: `addon-${a.name}` }, update: {}, create: { id: `addon-${a.name}`, groupId: ag.id, name: a.name, nameTa: a.nameTa, price: a.price } });
  }
  await prisma.menuItemAddonGroup.upsert({ where: { menuItemId_addonGroupId: { menuItemId: "item-4", addonGroupId: ag.id } }, update: {}, create: { menuItemId: "item-4", addonGroupId: ag.id } });

  // ingredients
  const ingData = [
    { name: "Chicken", nameTa: "சிக்கன்", unit: "kg", minStock: 5, costPerUnit: 200 },
    { name: "Rice", nameTa: "அரிசி", unit: "kg", minStock: 10, costPerUnit: 60 },
    { name: "Paneer", nameTa: "பனீர்", unit: "kg", minStock: 3, costPerUnit: 300 },
    { name: "Onion", nameTa: "வெங்காயம்", unit: "kg", minStock: 5, costPerUnit: 40 },
    { name: "Tomato", nameTa: "தக்காளி", unit: "kg", minStock: 5, costPerUnit: 30 },
  ];
  for (let i = 0; i < ingData.length; i++) {
    const ing = ingData[i];
    const ingredient = await prisma.ingredient.upsert({ where: { id: `ing-${i}` }, update: {}, create: { id: `ing-${i}`, ...ing } });
    await prisma.inventory.upsert({ where: { branchId_ingredientId: { branchId: branch.id, ingredientId: ingredient.id } }, update: {}, create: { branchId: branch.id, ingredientId: ingredient.id, quantity: 20 } });
  }

  // recipe for Chicken Biryani
  const recipe = await prisma.recipe.upsert({ where: { id: "recipe-biryani" }, update: {}, create: { id: "recipe-biryani", menuItemId: "item-4", name: "Chicken Biryani Recipe" } });
  await prisma.recipeItem.upsert({ where: { id: "ri-1" }, update: {}, create: { id: "ri-1", recipeId: recipe.id, ingredientId: "ing-0", quantity: 0.25, unit: "kg" } });
  await prisma.recipeItem.upsert({ where: { id: "ri-2" }, update: {}, create: { id: "ri-2", recipeId: recipe.id, ingredientId: "ing-1", quantity: 0.2, unit: "kg" } });

  // tax config
  await prisma.taxConfig.upsert({ where: { id: "tax-1" }, update: {}, create: { id: "tax-1", name: "GST 5%", cgst: 2.5, sgst: 2.5, igst: 0, serviceCharge: 0, active: true } });

  // discounts
  await prisma.discount.upsert({ where: { id: "disc-1" }, update: {}, create: { id: "disc-1", name: "10% Off", type: "PERCENT", value: 10, active: true } });

  // users
  const adminRole = roles["Super Admin"];
  const managerRole = roles["Branch Manager"];
  const cashierRole = roles["Cashier"];
  const waiterRole = roles["Waiter"];
  const kitchenRole = roles["Kitchen Staff"];
  const invRole = roles["Inventory Manager"];

  // Development-only mobile PIN. Deliberately never printed to stdout/logs.
  const devPinHash = await hashPassword("1234");
  const users = [
    { email: "admin@pos.com", username: "admin", name: "Admin User", role: adminRole, branch: null, monthlySalary: 90000 },
    { email: "manager@pos.com", username: "manager", name: "Branch Manager", role: managerRole, branch, monthlySalary: 70000 },
    { email: "cashier@pos.com", username: "cashier", name: "Cashier", role: cashierRole, branch, monthlySalary: 35000 },
    { email: "waiter@pos.com", username: "waiter", name: "Waiter", role: waiterRole, branch, monthlySalary: 30000 },
    { email: "kitchen@pos.com", username: "kitchen", name: "Kitchen Staff", role: kitchenRole, branch, monthlySalary: 32000 },
    { email: "inventory@pos.com", username: "inventory", name: "Inventory Manager", role: invRole, branch, monthlySalary: 38000 },
  ];
  for (const u of users) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: { email: u.email, username: u.username, name: u.name, monthlySalary: u.monthlySalary, passwordHash: await hashPassword("password123"), pinHash: devPinHash, roleId: u.role.id, branchId: u.branch?.id },
    });
    // Keep usernames, default salaries and the dev PIN on accounts created
    // before those columns existed, without overwriting customised values.
    if (!user.username || Number(user.monthlySalary) === 0 || !user.pinHash) {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          ...(!user.username ? { username: u.username } : {}),
          ...(Number(user.monthlySalary) === 0 ? { monthlySalary: u.monthlySalary } : {}),
          ...(!user.pinHash ? { pinHash: devPinHash } : {}),
        },
      });
    }
  }

  // settings
  await prisma.setting.upsert({ where: { key: "currency" }, update: {}, create: { key: "currency", value: "INR" } });
  await prisma.setting.upsert({ where: { key: "restaurant_name" }, update: {}, create: { key: "restaurant_name", value: "The Skyview Rooftop" } });

  // customer sample
  await prisma.customer.upsert({ where: { phone: "9999999999" }, update: {}, create: { name: "Sample Customer", phone: "9999999999", email: "cust@example.com" } });

  console.log("Seed complete. Login: admin@pos.com / password123 (dev PIN available in seed.ts)");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());