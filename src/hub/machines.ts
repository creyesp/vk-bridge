import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { MachineMode } from "../types.ts";

export type Machine = { name: string; tokenHash: string; revoked: boolean; mode: MachineMode; lastSeen?: string };

export const newToken = (): string => "vkm_" + randomBytes(32).toString("base64url");
export const hashToken = (t: string): string => createHash("sha256").update(t).digest("hex");

export function machineForToken(machines: Machine[], token: string): Machine | undefined {
  if (!token) return undefined;
  const h = Buffer.from(hashToken(token), "hex");
  return machines.find((m) => {
    const mh = Buffer.from(String(m.tokenHash ?? ""), "hex");
    return !m.revoked && mh.length === h.length && timingSafeEqual(mh, h);
  });
}
