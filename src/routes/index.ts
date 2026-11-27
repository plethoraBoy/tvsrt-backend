import type { Express } from "express";
import auth from "./auth.js";
import branches from "./branches.js";
import floors from "./floors.js";
import categories from "./categories.js";
import menuItems from "./menuItems.js";
import ingredients from "./ingredients.js";
import customers from "./customers.js";
import users from "./users.js";
import orders from "./orders.js";
import kitchen from "./kitchen.js";
import payments from "./payments.js";
import reports from "./reports.js";
import reservations from "./reservations.js";

export function registerRoutes(app: Express) {
  app.use("/api/auth", auth);
  app.use("/api/branches", branches);
  app.use("/api/floors", floors);
  app.use("/api/categories", categories);
  app.use("/api/menu-items", menuItems);
  app.use("/api/ingredients", ingredients);
  app.use("/api/customers", customers);
  app.use("/api/users", users);
  app.use("/api/orders", orders);
  app.use("/api/kitchen", kitchen);
  app.use("/api/payments", payments);
  app.use("/api/reports", reports);
  app.use("/api/reservations", reservations);
}