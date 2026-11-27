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
    ];
    for (const p of permKeys)
        await prisma.permission.upsert({ where: { key: p.key }, update: {}, create: p });
    // roles
    const roleNames = ["Super Admin", "Restaurant Owner", "Branch Manager", "Cashier", "Waiter", "Kitchen Staff", "Inventory Manager", "Accountant"];
    const roles = {};
    for (const name of roleNames) {
        roles[name] = await prisma.role.upsert({ where: { name }, update: {}, create: { name, description: name } });
    }
    // grant all perms to super admin & owner
    const allPerms = await prisma.permission.findMany();
    for (const rname of ["Super Admin", "Restaurant Owner"]) {
        for (const p of allPerms) {
            await prisma.rolePermission.upsert({ where: { roleId_permissionId: { roleId: roles[rname].id, permissionId: p.id } }, update: {}, create: { roleId: roles[rname].id, permissionId: p.id } });
        }
    }
    // restaurant
    let restaurant = await prisma.restaurant.findFirst();
    if (!restaurant)
        restaurant = await prisma.restaurant.create({ data: { name: "The Skyview Rooftop", address: "Chennai, India", phone: "9876543210", gstin: "33ABCDE1234F1Z5" } });
    // branch
    let branch = await prisma.branch.findFirst();
    if (!branch)
        branch = await prisma.branch.create({ data: { restaurantId: restaurant.id, name: "Main Branch", code: "MAIN" } });
    // floors
    let floor = await prisma.floor.findFirst({ where: { branchId: branch.id } });
    if (!floor)
        floor = await prisma.floor.create({ data: { branchId: branch.id, name: "Ground Floor", sortOrder: 0 } });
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
    const cats = [];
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
    const users = [
        { email: "admin@pos.com", name: "Admin User", role: adminRole, branch: null },
        { email: "manager@pos.com", name: "Branch Manager", role: managerRole, branch },
        { email: "cashier@pos.com", name: "Cashier", role: cashierRole, branch },
        { email: "waiter@pos.com", name: "Waiter", role: waiterRole, branch },
        { email: "kitchen@pos.com", name: "Kitchen Staff", role: kitchenRole, branch },
        { email: "inventory@pos.com", name: "Inventory Manager", role: invRole, branch },
    ];
    for (const u of users) {
        await prisma.user.upsert({
            where: { email: u.email },
            update: {},
            create: { email: u.email, name: u.name, passwordHash: await hashPassword("password123"), roleId: u.role.id, branchId: u.branch?.id },
        });
    }
    // settings
    await prisma.setting.upsert({ where: { key: "currency" }, update: {}, create: { key: "currency", value: "INR" } });
    await prisma.setting.upsert({ where: { key: "restaurant_name" }, update: {}, create: { key: "restaurant_name", value: "The Skyview Rooftop" } });
    // customer sample
    await prisma.customer.upsert({ where: { phone: "9999999999" }, update: {}, create: { name: "Sample Customer", phone: "9999999999", email: "cust@example.com" } });
    console.log("Seed complete. Login: admin@pos.com / password123");
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
