import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { actionRequestSchema, invalidActionMessage, type ActionResponse, type TerminalKey, type VoiceReadResponse, type VoiceToggleResponse } from "@/common/actions/schema";
import { services } from "@/server/container";
import { actionText } from "@/common/a2ui/actionText";

const execFileAsync = promisify(execFile);

const KEY_SEQUENCE: Record<TerminalKey, string> = { up: "\x1b[A", down: "\x1b[B", enter: "\r", escape: "\x1b" };
const KEY_GAP_MS = 40;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function resolveTarget(target: string): Promise<string> {
  if (/^https?:\/\//.test(target)) return target;
  if (!path.isAbsolute(target)) throw new Error("target must be an absolute path or http(s) URL");
  const info = await stat(target);
  if (!info.isFile()) throw new Error("target is not a file");
  return target;
}

/** Runs a close and adds the closed sessions' tokens to the ledger; a ledger failure never fails the close. */
async function closeAndTally(handles: readonly string[], close: () => Promise<readonly string[]>): Promise<void> {
  const { runner, tokens } = services();
  const before = await runner.list().catch((error: unknown) => {
    console.error("[tokens] session list failed", error);
    return [];
  });
  const closed = new Set(await close());
  const sessions = before.filter((session) => handles.includes(session.id) && closed.has(session.id));
  await tokens.recordCloses(sessions).catch((error: unknown) =>
    console.error("[tokens] tally failed", error),
  );
}

export async function POST(request: Request) {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = actionRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ ok: false, error: invalidActionMessage(raw) } satisfies ActionResponse, {
      status: 400,
    });
  }
  const body = parsed.data;
  const { runner, worktrees } = services();

  if (body.type === "toggle-voice") {
    try {
      const result = await services().voice.toggle(body.terminalHandle, body.intent);
      return Response.json({ ok: true, ...result } satisfies VoiceToggleResponse);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("[actions]", body.type, message);
      return Response.json({ ok: false, error: message } satisfies VoiceToggleResponse, { status: 500 });
    }
  }

  if (body.type === "read-voice") {
    try {
      const voice = await services().voice.read(body.terminalHandle);
      return Response.json({ ok: true, ...voice } satisfies VoiceReadResponse);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("[actions]", body.type, message);
      return Response.json({ ok: false, error: message } satisfies VoiceReadResponse, { status: 500 });
    }
  }

  try {
    if (body.type === "open-artifact") {
      await execFileAsync("open", [await resolveTarget(body.target)]);
    } else if (body.type === "open-source-link") {
      await services().sourceLinks.open(body.url);
    } else if (body.type === "reveal-in-finder") {
      await stat(body.target);
      await execFileAsync("open", ["-R", body.target]);
    } else if (body.type === "close-terminal") {
      await closeAndTally([body.terminalHandle], async () => {
        await runner.close(body.terminalHandle);
        return [body.terminalHandle];
      });
      await services().terminalAliases.forget([body.terminalHandle]);
    } else if (body.type === "close-terminals") {
      const results: PromiseSettledResult<void>[] = [];
      await closeAndTally(body.terminalHandles, async () => {
        results.push(...(await Promise.allSettled(body.terminalHandles.map((handle) => runner.close(handle)))));
        return body.terminalHandles.filter((_, index) => results[index]?.status === "fulfilled");
      });
      await services().terminalAliases.forget(body.terminalHandles.filter((_, index) => results[index]?.status === "fulfilled"));
      const failed = results.filter((result) => result.status === "rejected").length;
      if (failed > 0) throw new Error(`세션 ${body.terminalHandles.length}개 중 ${failed}개를 닫지 못했어요`);
    } else if (body.type === "answer-permission") {
      await runner.answerPermission(body.terminalHandle, body.requestId, body.answer);
    } else if (body.type === "hand-off-session") {
      await runner.startHandoff(body.terminalHandle);
    } else if (body.type === "interrupt-session") {
      await runner.input(body.terminalHandle, { text: "\x1b", raw: true });
    } else if (body.type === "press-keys") {
      // One write per key: Claude Code's terminal UI can misread an arrow and a carriage return arriving in one chunk.
      for (const key of body.keys) {
        await runner.input(body.terminalHandle, { text: KEY_SEQUENCE[key], raw: true });
        await wait(KEY_GAP_MS);
      }
    } else if (body.type === "set-model") {
      await runner.input(body.terminalHandle, { text: `/model ${body.model}`, submit: true });
    } else if (body.type === "set-effort") {
      await runner.input(body.terminalHandle, { text: `/effort ${body.effort}`, submit: true });
    } else if (body.type === "send-prompt") {
      await runner.input(body.terminalHandle, { text: body.text, submit: true });
    } else if (body.type === "a2ui-action") {
      await runner.input(body.terminalHandle, { text: actionText({ surfaceId: body.surfaceId, name: body.name, context: body.context }), submit: true });
    } else if (body.type === "launch-agent") {
      const prompt = body.prompt.trim();
      const session = await runner.launch({ cwd: body.worktreePath, ...(prompt ? { prompt } : {}) });
      if (body.link) await runner.connect(body.link.from, session.id, body.link.kind, null);
    } else if (body.type === "launch-conductor") {
      await services().conductors.launch(body);
    } else if (body.type === "answer-worktree-request") {
      await services().conductors.answerWorktreeRequest(body.terminalHandle, body.requestId, body.approve);
    } else if (body.type === "answer-project-request") {
      await services().conductors.answerProjectRequest(body.terminalHandle, body.requestId, body.approve);
    } else if (body.type === "connect-sessions") {
      await runner.connect(body.from, body.to, body.kind, body.prompt?.trim() || null);
    } else if (body.type === "unlink-sessions") {
      await runner.unlink(body.linkId);
    } else if (body.type === "edit-link") {
      await runner.editLink(body.linkId, body.prompt?.trim() || null);
    } else if (body.type === "resume-link") {
      await runner.resumeLink(body.linkId);
    } else if (body.type === "open-terminal") {
      await services().terminals.open(body);
    } else if (body.type === "run-project-command") {
      const command = (await services().projects.commandsOf(body.projectPath)).find((saved) => saved.name === body.name);
      if (!command) throw new Error(`등록된 명령이 아니에요: ${body.name}`);
      await services().appStatus.runInShell(body.worktreePath, command.command);
    } else if (body.type === "remove-worktree") {
      await worktrees.remove(body.worktreePath, body.force);
    } else if (body.type === "rename-worktree") {
      await worktrees.rename(body.worktreePath, body.name);
    } else if (body.type === "import-project") {
      await services().projects.add(body.path);
    } else if (body.type === "remove-project") {
      await services().projects.remove(body.repo);
    } else if (body.type === "stop-dev-port") {
      await services().devPorts.stop(body.pid, body.port);
    } else if (body.type === "rename-terminal") {
      await services().terminalAliases.rename(body.terminalHandle, body.title.replace(/\s+/g, " ").trim());
    } else if (body.type === "rename-session") {
      await services().sessionTitles.rename(body.sessionId, body.title.trim());
    } else if (body.type === "bookmark-session") {
      await services().bookmarks.save({ sessionId: body.sessionId, name: body.name.trim(), cwd: body.cwd, memo: body.memo.trim() });
    } else if (body.type === "unbookmark-session") {
      await services().bookmarks.remove(body.sessionId);
    } else {
      const info = await stat(body.cwd);
      if (!info.isDirectory()) throw new Error("session folder no longer exists");
      await runner.launch({ cwd: body.cwd, resumeSessionId: body.sessionId });
    }
    return Response.json({ ok: true } satisfies ActionResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[actions]", body.type, message);
    return Response.json({ ok: false, error: message } satisfies ActionResponse, {
      status: 500,
    });
  }
}
