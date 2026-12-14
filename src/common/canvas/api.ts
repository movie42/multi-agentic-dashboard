import { z } from "zod";
import { rolesSchema } from "@/common/roles/schema";
import type { AgentRole } from "@/common/roles/roles";
import { secretKeySchema, sketchItemsSchema } from "@/common/sketch/schema";

export const canvasStartSchema = z.object({ items: sketchItemsSchema, itemId: z.string().min(1) });
/** Each started canvas agent's session id, by item id. */
export type CanvasStartResponse = { ok: true; started: Record<string, string>; error?: string } | { ok: false; error: string };

export const canvasHandoffSchema = z.object({ from: z.string().min(1).max(100), to: z.string().min(1).max(100) });
export type CanvasHandoffResponse = { ok: true } | { ok: false; error: string };

export const rolesPutSchema = z.object({ roles: rolesSchema });
export type RolesResponse = { ok: true; roles: AgentRole[] } | { ok: false; error: string };

export const SECRET_VALUE_LIMIT = 4096;
const secretRefSchema = z.object({ item: z.string().min(1).max(100), key: secretKeySchema });
export const secretPutSchema = secretRefSchema.extend({ value: z.string().min(1).max(SECRET_VALUE_LIMIT) });
export const secretDeleteSchema = secretRefSchema;
/** Which of the asked keys hold a value; values never leave the server. */
export type SecretsResponse = { ok: true; saved: string[] } | { ok: false; error: string };
