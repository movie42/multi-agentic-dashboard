import { z } from "zod";
import { tooLongMessage } from "@/common/actions/limits";
import type { AskThreadsResponse } from "@/common/intentDiff/types";
import { deviceIdSchema, isAndroidId, type SimulatorCaptureResponse } from "@/common/simulator/types";
import { services } from "@/server/container";
import { answerStream, type PreparedAsk } from "../answerStream";

const refused = (error: string, status: number) => Response.json({ ok: false, error } satisfies AskThreadsResponse, { status });
const failure = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error("[simulator-agent]", message);
  return refused(message, 500);
};

type Handler = (request: Request, params: Record<string, string>) => Promise<Response>;

const onDevice =
  (work: (id: string, request: Request) => Promise<Response>): Handler =>
  async (request, params) => {
    const id = deviceIdSchema.safeParse(params.id);
    return id.success ? work(id.data, request).catch(failure) : refused("invalid simulator", 400);
  };

/** The conversations about one device. */
export const GET = onDevice(async (id) => {
  const { askStore, deviceAgent } = services();
  return Response.json({ ok: true, threads: await askStore.list(await deviceAgent.folder(id)) } satisfies AskThreadsResponse);
});

const questionSchema = z.object({ question: z.string().trim().min(1), threadId: z.string().optional() });

/** Asks the device's agent; the answer streams like one about code. */
export const POST = onDevice(async (id, request) => {
  const body = questionSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return refused("질문이 비었어요", 400);
  const { question, threadId } = body.data;
  const problem = tooLongMessage(question.length);
  if (problem) return refused(problem, 400);

  const { askRunner, askStore, deviceAgent } = services();
  const device = await deviceAgent.device(id);
  if (!device) return refused(isAndroidId(id) ? "이 맥에 없는 에뮬레이터예요" : "이 맥에 없는 시뮬레이터예요", 404);
  const folder = await deviceAgent.folder(id);
  // The agent runs on this Mac and comes back to the server that was asked.
  const toolsUrl = `${new URL(request.url).origin}/api/simulators/${encodeURIComponent(id)}/agent/tools`;
  const setup = deviceAgent.setup(device, toolsUrl);
  const answer = (prepared: PreparedAsk) => {
    const release = deviceAgent.claim(id);
    if (!release) return refused("에이전트가 이 기기에서 아직 일하고 있어요. 끝나면 다시 보내 주세요.", 409);
    return answerStream({ run: (asked, emit) => askRunner.run(asked, emit).finally(release) }, prepared);
  };
  if (threadId === undefined) {
    const input = { worktreePath: folder, anchor: null, context: null, writerSessionId: null, chosenFresh: true, question };
    return answer(await askRunner.prepareNewThread(input, setup));
  }
  const thread = await askStore.get(threadId);
  if (!thread || thread.worktreePath !== folder) return refused("대화를 찾지 못했어요", 400);
  return answer(askRunner.prepareFollowUp(thread, question, [], setup));
});

/** The tools of the device's agent, as an MCP server. */
export const TOOLS = onDevice(async (id, request) => {
  const reply = await services().deviceAgent.answer(id, await request.json().catch(() => null));
  return reply ? Response.json(reply) : new Response(null, { status: 202 });
});

/** An MCP client asks for a stream of messages first; there is none. */
export const NO_STREAM = (): Response => new Response(null, { status: 405, headers: { Allow: "POST" } });

/** The screen a person looks at while they ask, as a file. */
export const CAPTURE = onDevice(async (id) => Response.json({ ok: true, path: await services().deviceAgent.picture(id) } satisfies SimulatorCaptureResponse));
