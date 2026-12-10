import { z } from "zod";

const absolutePath = z.string().refine((value) => value.startsWith("/") && !value.includes("\0"), "absolute path required");

export const fileSaveSchema = z.object({
  path: absolutePath,
  content: z.string(),
  /** The mtime the editor opened; null overwrites whatever is on disk. */
  mtimeMs: z.number().nullable(),
});

export const fileOperationSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("create-file"), path: absolutePath }),
  z.object({ op: z.literal("create-dir"), path: absolutePath }),
  z.object({ op: z.literal("rename"), from: absolutePath, to: absolutePath }),
  z.object({ op: z.literal("remove"), path: absolutePath }),
]);
