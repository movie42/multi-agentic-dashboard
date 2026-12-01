import { readFileSync, realpathSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { appendSiaAnswer, CALLS, SESSION_ID, SIA_SESSION_ID, WORKTREE } from "./fixtures";

interface RunnerCall {
  method: string;
  url: string;
  body: unknown;
}

function runnerCalls(): RunnerCall[] {
  return readFileSync(CALLS, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as RunnerCall);
}

async function openAgent(page: Page) {
  await page.goto("/");
  await page.locator("button[aria-expanded]", { hasText: "E2E 마지막 답변" }).click();
}

test("board shows the session the runner daemon holds", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "내 차례 1" })).toBeVisible();
  await expect(page.getByRole("button", { name: /e2e-repo \/ e2e-worktree E2E 마지막 답변/ })).toBeVisible();
});

test("quick reply sends the prompt to the agent's session", async ({ page }) => {
  await openAgent(page);
  const reply = page.locator("textarea[data-quick-reply]").first();
  await reply.fill("E2E 답장");
  await page.getByRole("button", { name: "보내기" }).first().click();
  await expect
    .poll(() => runnerCalls().find((call) => call.url.endsWith("/input")))
    .toEqual({ method: "POST", url: `/sessions/${SESSION_ID}/input`, body: { text: "E2E 답장", submit: true } });
});

test("the card shows the conversation as a chat with the session's model and context", async ({ page }) => {
  await openAgent(page);
  const chat = page.locator("[data-chat]").first();
  await expect(chat.getByText("E2E 고정 프롬프트")).toBeVisible();
  await expect(chat.getByText("E2E 마지막 답변")).toBeVisible();
  await expect(page.locator("[data-context-percent]").first()).toHaveText("컨텍스트 34%");
  const picker = page.locator("[data-model-picker]").first();
  await picker.scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await picker.click();
  await page.getByRole("menuitem", { name: "sonnet" }).click();
  await expect
    .poll(() => runnerCalls().find((call) => JSON.stringify(call.body).includes("/model")))
    .toEqual({ method: "POST", url: `/sessions/${SESSION_ID}/input`, body: { text: "/model sonnet", submit: true } });
});

test("a held permission request is answered from the chat", async ({ page }) => {
  await openAgent(page);
  const prompt = page.locator("[data-permission-prompt]").first();
  await expect(prompt.getByText("Bash 실행 허락이 필요해요")).toBeVisible();
  await expect(prompt.getByText("rm -rf dist")).toBeVisible();
  await prompt.getByRole("button", { name: "허용" }).click();
  await expect
    .poll(() => runnerCalls().find((call) => call.url.endsWith("/permission")))
    .toEqual({
      method: "POST",
      url: `/sessions/${SESSION_ID}/permission`,
      body: { requestId: "p1", answer: { behavior: "allow", suggestionIndex: null } },
    });
});

test("the card switches between chat, terminal and the earlier conversation", async ({ page }) => {
  await openAgent(page);
  await expect(page.locator("[data-chat]").first()).toBeVisible();
  await page.locator("[data-card-view=terminal]").first().click();
  await expect(page.locator("[data-chat]")).toHaveCount(0);
  await page.locator("[data-card-view=chat]").first().click();
  await expect(page.locator("[data-chat]").first()).toBeVisible();
  await page.locator("[data-card-view=history]").first().click();
  const history = page.locator("[data-conversation-history]").first();
  await expect(history.locator("summary", { hasText: "E2E 고정 프롬프트" })).toBeVisible();
  await expect(page.locator("[data-permission-prompt]").first()).toBeVisible();
});

test("the project view shows a worktree's sessions as tabs and opens a shell from the worktree menu", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "이동 →" }).first().click();
  const tabs = page.locator("[data-session-tabs]").first();
  await expect(tabs.locator(`[data-session-tab="${SESSION_ID}"]`)).toHaveAttribute("aria-selected", "true");
  await expect(tabs.locator("[data-chat]")).toBeVisible();
  await expect(page.locator("[data-sidebar-worktree][aria-current=page]")).toHaveCount(1);
  await tabs.locator("[data-new-session]").click();
  await expect
    .poll(() => runnerCalls().filter((call) => call.url === "/sessions" && call.method === "POST" && !JSON.stringify(call.body).includes("shell")).length)
    .toBe(1);
  await page.getByRole("button", { name: /워크트리 메뉴$/ }).first().click();
  await page.getByRole("menuitem", { name: /터미널/ }).click();
  await expect
    .poll(() => runnerCalls().find((call) => call.url === "/sessions" && JSON.stringify(call.body).includes("shell")))
    .toMatchObject({ method: "POST", body: { kind: "shell" } });
});

test("a permission hook left installed gets an empty answer, so Claude asks in its own terminal", async ({ request }) => {
  const response = await request.post("/api/hooks/permission", {
    data: { hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "rm -rf dist" } },
  });
  expect(await response.json()).toEqual({});
});

test("a session's terminal on the project view fits the window under the sticky header, so only the terminal scrolls", async ({ page }) => {
  const worktree = realpathSync(WORKTREE);
  await page.addInitScript((id) => localStorage.setItem("agent-control:selected-repo", JSON.stringify(["e2e-repo", id])), worktree);
  await page.goto("/");
  const tabs = page.locator("[data-session-tabs]").first();
  await expect(tabs.locator("[data-chat]")).toBeVisible();
  await tabs.locator("[data-card-view=terminal]").click();
  const card = tabs.locator("[data-card]");
  await expect(card.locator(".xterm")).toBeVisible();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const box = await card.evaluate((article) => {
    const header = article.querySelector("header")!.getBoundingClientRect();
    const terminal = article.querySelector(".xterm")!.getBoundingClientRect();
    return { headerBottom: header.bottom, terminalTop: terminal.top, terminalBottom: terminal.bottom, viewport: window.innerHeight };
  });
  expect(box.terminalTop).toBeGreaterThanOrEqual(box.headerBottom - 1);
  expect(box.terminalBottom).toBeLessThanOrEqual(box.viewport + 1);
});

/** How far the card's visible bottom sits above the window's bottom edge with the page at its top, middle and end. */
async function cardBottomGaps(page: Page, card: Locator): Promise<Record<"top" | "middle" | "bottom", number>> {
  const gaps = { top: -1, middle: -1, bottom: -1 };
  for (const where of ["top", "middle", "bottom"] as const) {
    await page.evaluate((spot) => {
      const end = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, spot === "top" ? 0 : spot === "middle" ? end / 2 : end);
    }, where);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    gaps[where] = await card.evaluate((article) => {
      let composer = article.querySelector("[data-quick-reply]");
      while (composer && composer.parentElement !== article) composer = composer.parentElement;
      const bottom = (composer ?? article).getBoundingClientRect().bottom;
      return Math.round(window.innerHeight - Math.min(bottom, window.innerHeight));
    });
  }
  return gaps;
}

const FLUSH = { top: 0, middle: 0, bottom: 0 };

test("sia's chat card keeps its bottom on the window's bottom edge wherever the page is scrolled", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  await page.addInitScript(() => localStorage.setItem("agent-control:selected-repo", JSON.stringify(["@bot"])));
  await page.goto("/");
  const card = page.locator(`main [data-card-id]`).first();
  await expect(card.locator("[data-chat]").getByText("시아 답변 12")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(true);
  expect(await cardBottomGaps(page, card)).toEqual(FLUSH);
  await card.locator("[data-card-view=terminal]").click();
  await expect(card.locator(".xterm")).toBeVisible();
  expect(await cardBottomGaps(page, card)).toEqual(FLUSH);
});

test("a session card on the project view keeps its bottom on the window's bottom edge wherever the page is scrolled", async ({ page }) => {
  const worktree = realpathSync(WORKTREE);
  await page.setViewportSize({ width: 1280, height: 560 });
  await page.addInitScript((id) => localStorage.setItem("agent-control:selected-repo", JSON.stringify(["e2e-repo", id])), worktree);
  await page.goto("/");
  const tabs = page.locator("[data-session-tabs]").first();
  const card = tabs.locator("[data-card]");
  await expect(tabs.locator("[data-chat]")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(true);
  expect(await cardBottomGaps(page, card)).toEqual(FLUSH);
  await tabs.locator("[data-card-view=terminal]").click();
  await expect(card.locator(".xterm")).toBeVisible();
  expect(await cardBottomGaps(page, card)).toEqual(FLUSH);
});

type Scroller = "window" | "panel";

/** Where the chat's scroller stands: its offset and how far its end is below the visible bottom. */
async function scrollerState(page: Page, scroller: Scroller): Promise<{ top: number; fromEnd: number }> {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return page.evaluate((which) => {
    const box = which === "window" ? document.scrollingElement! : document.querySelector<HTMLElement>("[data-tab-panel]:not(.invisible)")!;
    return { top: Math.round(box.scrollTop), fromEnd: Math.round(box.scrollHeight - box.scrollTop - box.clientHeight) };
  }, scroller);
}

async function scrollerTo(page: Page, scroller: Scroller, top: number): Promise<void> {
  await page.evaluate(
    ([which, to]) => {
      const box = which === "window" ? document.scrollingElement! : document.querySelector<HTMLElement>("[data-tab-panel]:not(.invisible)")!;
      box.scrollTop = Number(to);
      box.dispatchEvent(new Event("scroll"));
      if (which === "window") window.dispatchEvent(new Event("scroll"));
    },
    [scroller, String(top)] as const,
  );
}

/** Reading above the end keeps its place when an answer comes in; the end follows only while the reader is there. */
async function expectReaderKeepsPlace(page: Page, scroller: Scroller, tag: string): Promise<void> {
  const chat = page.locator("[data-chat]").first();
  await expect(chat.getByText("시아 답변 12")).toBeVisible();
  await expect.poll(async () => (await scrollerState(page, scroller)).fromEnd).toBeLessThan(4);

  await scrollerTo(page, scroller, 300);
  const before = await scrollerState(page, scroller);
  const anchor = page.locator('[data-step="sia-a3:0"]');
  const anchorTop = await anchor.evaluate((row) => Math.round(row.getBoundingClientRect().top));
  appendSiaAnswer(`${tag}-1`, `${tag} 새 답변 하나`);
  await expect(chat.getByText(`${tag} 새 답변 하나`)).toBeAttached({ timeout: 15_000 });
  expect((await scrollerState(page, scroller)).top).toBe(before.top);
  expect(await anchor.evaluate((row) => Math.round(row.getBoundingClientRect().top))).toBe(anchorTop);

  await page.getByRole("button", { name: /새 메시지/ }).click();
  await expect.poll(async () => (await scrollerState(page, scroller)).fromEnd).toBeLessThan(4);
  await expect(page.getByRole("button", { name: /새 메시지/ })).toHaveCount(0);

  appendSiaAnswer(`${tag}-2`, `${tag} 새 답변 둘`);
  await expect(chat.getByText(`${tag} 새 답변 둘`)).toBeAttached({ timeout: 15_000 });
  await expect.poll(async () => (await scrollerState(page, scroller)).fromEnd).toBeLessThan(4);
}

test("sia's chat keeps the reader's place when an answer arrives above the end, and follows only at the end", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.addInitScript(() => localStorage.setItem("agent-control:selected-repo", JSON.stringify(["@bot"])));
  await page.goto("/");
  await expectReaderKeepsPlace(page, "window", "페이지");
});

test("a session window's chat keeps the reader's place in its own scroll box", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 640 });
  await page.goto(`/session?id=${SIA_SESSION_ID}`);
  await expectReaderKeepsPlace(page, "panel", "세션창");
});

