import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { DEFAULT_ROLES, type AgentRole } from "@/common/roles/roles";
import { rolesSchema } from "@/common/roles/schema";
import { isMissing, parseJson, type Report } from "../shared/fallback";

export const ROLES_FILE = process.env.ROLES_FILE ?? path.join(homedir(), ".local", "share", "agent-control", "roles.json");

/** The canvas agents' roles for the whole app, edited in 설정 → 역할. */
export class RoleStore {
  constructor(
    private readonly file: string,
    private readonly warn: Report,
  ) {}

  async read(): Promise<AgentRole[]> {
    const text = await readFile(this.file, "utf8").catch((error: unknown) => {
      if (isMissing(error)) return null;
      throw error;
    });
    if (text === null) return [...DEFAULT_ROLES];
    const parsed = rolesSchema.safeParse(parseJson(text));
    if (parsed.success) return parsed.data;
    this.warn("roles", new Error("roles file was unreadable; using the defaults"));
    return [...DEFAULT_ROLES];
  }

  async write(roles: AgentRole[]): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    await writeFile(tmp, `${JSON.stringify(roles, null, 2)}\n`);
    await rename(tmp, this.file);
  }
}
