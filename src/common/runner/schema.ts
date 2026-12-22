import { z } from "zod";
import { HANDOFF_FAILURES } from "../handoff/worker";
import { CONDUCTOR_SCOPE_KINDS, LINK_KINDS } from "../orchestration/types";

const orchestrationSchema = z.object({
  conductor: z
    .object({
      scope: z.object({
        kind: z.enum(CONDUCTOR_SCOPE_KINDS),
        root: z.string(),
        paths: z.array(z.string()),
        projects: z.array(z.string()).catch([]),
      }),
      worktreeRequest: z
        .object({ id: z.string(), project: z.string().nullable().catch(null), branch: z.string(), base: z.string().nullable(), reason: z.string(), prompt: z.string().nullable().optional().transform((value) => value ?? null), requestedAt: z.number() })
        .nullable(),
      knownProjects: z.array(z.string()).catch([]),
      projectRequest: z.object({ id: z.string(), path: z.string(), reason: z.string(), requestedAt: z.number() }).nullable().catch(null),
      bot: z.string().nullable().catch(null).default(null),
      cardId: z.string().optional().catch(undefined),
    })
    .nullable(),
  parentId: z.string().nullable(),
  links: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(LINK_KINDS),
      from: z.string(),
      to: z.string(),
      prompt: z.string().nullable(),
      trips: z.number(),
      paused: z.boolean(),
      createdAt: z.number(),
    }),
  ),
});

export const runnerSessionSchema = z.object({
  id: z.string(),
  cwd: z.string(),
  kind: z.enum(["claude", "shell"]),
  status: z.enum(["idle", "working", "waiting", "exited"]),
  prompted: z.boolean(),
  interrupted: z.boolean().default(false),
  startedAt: z.number(),
  updatedAt: z.number(),
  exitCode: z.number().nullable(),
  model: z.string().nullable().catch(null),
  context: z.object({ percent: z.number(), tokens: z.number().nullable(), windowSize: z.number().nullable() }).nullable().catch(null),
  effort: z.string().nullable().catch(null),
  permissionMode: z.string().nullable().catch(null),
  conversationId: z.string().nullable().catch(null),
  permission: z
    .object({
      id: z.string(),
      receivedAt: z.number(),
      toolName: z.string(),
      toolInput: z.record(z.string(), z.unknown()),
      suggestions: z.array(z.record(z.string(), z.unknown())),
    })
    .nullable()
    .catch(null),
  orchestration: orchestrationSchema.nullable().catch(null),
  shell: z
    .object({
      integrated: z.boolean(),
      running: z.object({ command: z.string(), since: z.number() }).nullable(),
      lastExit: z.object({ command: z.string(), code: z.number(), at: z.number() }).nullable(),
      ports: z.array(z.number()),
    })
    .nullable()
    .catch(null),
  modelId: z.string().nullable().catch(null).default(null),
  handoff: z
    .discriminatedUnion("phase", [z.object({ phase: z.literal("handing-off") }), z.object({ phase: z.literal("failed"), reason: z.enum(HANDOFF_FAILURES) })])
    .nullable()
    .catch(null)
    .default(null),
  handedOverFrom: z.string().nullable().catch(null).default(null),
});

export const runnerResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  session: runnerSessionSchema.optional(),
  sessions: z.array(runnerSessionSchema).optional(),
  lines: z.array(z.string()).optional(),
});
