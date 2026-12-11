import { z } from "zod";

const absolutePath = z.string().refine((value) => value.startsWith("/"), "absolute path required");
const refName = z.string().min(1).max(200).refine((value) => !value.startsWith("-") && !/[\s\0]/.test(value));
const sha = z.string().regex(/^[0-9a-f]{7,40}$/);

export const switchBranchSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("local"), worktreePath: absolutePath, branch: refName }),
  z.object({ kind: z.literal("remote"), worktreePath: absolutePath, remoteBranch: refName }),
  z.object({ kind: z.literal("new"), worktreePath: absolutePath, name: refName, from: sha }),
]);

export type SwitchBranchRequest = z.infer<typeof switchBranchSchema>;

export const syncBranchSchema = z.object({ worktreePath: absolutePath, remoteBranch: refName });

export type SyncBranchRequest = z.infer<typeof syncBranchSchema>;

export const SHA_PATTERN = /^[0-9a-f]{7,40}$/;

export const stageSchema = z.object({
  worktreePath: absolutePath,
  action: z.enum(["stage", "unstage"]),
  files: z.array(z.string().min(1).refine((value) => !value.startsWith("-") && !value.includes("\0"))).min(1).max(500),
});

export type StageRequest = z.infer<typeof stageSchema>;
