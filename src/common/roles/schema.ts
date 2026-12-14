import { z } from "zod";
import { AGENT_EFFORTS, AGENT_MODELS, ROLE_MODES } from "./roles";

export const ROLE_TEXT_LIMIT = 4000;

export const roleSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/).max(40),
  name: z.string().min(1).max(40),
  persona: z.string().max(ROLE_TEXT_LIMIT),
  harness: z.string().max(ROLE_TEXT_LIMIT),
  skills: z.array(z.string().regex(/^[A-Za-z0-9:_-]+$/).max(80)).max(20),
  model: z.enum(AGENT_MODELS),
  effort: z.enum(AGENT_EFFORTS),
  mode: z.enum(ROLE_MODES),
});

export const rolesSchema = z.array(roleSchema).min(1).max(40);
