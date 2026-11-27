import jwt from "jsonwebtoken";
import { config } from "../config.js";

export function signAccess(payload: object) {
  return jwt.sign(payload, config.jwtSecret, { expiresIn: "15m" });
}
export function signRefresh(payload: object) {
  return jwt.sign(payload, config.jwtRefreshSecret, { expiresIn: "7d" });
}
export function verifyAccess(token: string) {
  return jwt.verify(token, config.jwtSecret) as any;
}
export function verifyRefresh(token: string) {
  return jwt.verify(token, config.jwtRefreshSecret) as any;
}