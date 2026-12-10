import { describe, expect, it } from "vitest";
import { BOT_PRESETS } from "./presets";
import { newSiaOf } from "./newSia";

const compose = BOT_PRESETS.find((preset) => preset.id === "compose-front") ?? null;

describe("newSiaOf", () => {
  it("names an unnamed sia from the first line of her task and gives her the next free id", () => {
    const sia = newSiaOf({ preset: null, name: "  ", task: "환불 버그 봐 줘\n자세한 건 카드에", projects: [], takenIds: ["sia-1"], now: 5 });
    expect(sia).toMatchObject({ id: "sia-2", name: "환불 버그 봐 줘", scopeProjects: [], presetId: null, createdAt: 5 });
  });

  it("cuts a long task to a short name", () => {
    expect(newSiaOf({ preset: null, name: "", task: "관리자 웹 주문 목록 화면에서 필터가 안 먹는 문제 보기", projects: [], takenIds: [], now: 0 }).name).toBe("관리자 웹 주문 목록 화면…");
  });

  it("falls back to 시아 when neither name nor task says anything", () => {
    expect(newSiaOf({ preset: null, name: "", task: " ", projects: [], takenIds: [], now: 0 })).toMatchObject({ id: "sia-1", name: "시아" });
  });

  it("fills a preset's area, scope and id, numbering the id when it is taken", () => {
    const sia = newSiaOf({ preset: compose, name: "", task: "", projects: ["/code/compose_mobile_order", "/code/other"], takenIds: ["compose"], now: 0 });
    expect(sia).toMatchObject({ id: "compose-2", name: "컴포즈", presetId: "compose-front", scopeProjects: ["/code/compose_mobile_order"] });
    expect(sia.role).toContain("컴포즈");
  });

  it("remembers the project she was made from, or none", () => {
    expect(newSiaOf({ preset: null, name: "", task: "x", projects: [], takenIds: [], now: 0, originProject: "/code/shop" }).originProject).toBe("/code/shop");
    expect(newSiaOf({ preset: null, name: "", task: "x", projects: [], takenIds: [], now: 0 }).originProject).toBeNull();
  });

  it("keeps a name the person typed over the preset's", () => {
    expect(newSiaOf({ preset: compose, name: "주문 담당", task: "", projects: [], takenIds: [], now: 0 }).name).toBe("주문 담당");
  });
});
