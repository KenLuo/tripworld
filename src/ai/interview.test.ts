import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type Actor, PermissionError } from "@/auth/permissions";
import type { Db } from "@/db/client";
import { aiCalls, usageEvents, users } from "@/db/schema";
import { createTestDatabase, testDatabaseUrl } from "@/test/db";

import { addDraftArrangements, answerDraftQuestion, createDraftShell, getDraft, nextDraftQuestion } from "./draft";
import { applyAnswer, describeInterview, INTERVIEW_MODEL, type InterviewModel, type InterviewOutput, type InterviewRound, interviewState } from "./interview";
import type { AiRequest } from "./claude";

const round = (question: string, answer: InterviewRound["answer"] = null): InterviewRound => ({ question, why: "", options: ["甲", "乙", "丙"], answer });

describe("提問的回答與狀態", () => {
  it("可以多選、自己寫或跳過；選項只接受題目給的；什麼都沒選要說明", () => {
    const rounds = [round("每天走多少？")];
    expect(applyAnswer(rounds, { chosen: ["甲", "丙", "不存在"], other: "看天氣" })[0].answer).toEqual({ chosen: ["甲", "丙"], other: "看天氣", skipped: false });
    expect(applyAnswer(rounds, { chosen: ["甲"], skipped: true })[0].answer).toEqual({ chosen: [], other: "", skipped: true });
    expect(() => applyAnswer(rounds, { chosen: [] })).toThrow("請至少選一個選項");
    expect(() => applyAnswer([round("x", { chosen: ["甲"], other: "", skipped: false })], { chosen: ["甲"] })).toThrow("目前沒有等待回答的題目");
  });

  it("每十題是一個確認點；跳過的題目不列入條件", () => {
    const answered = Array.from({ length: 10 }, (_, i) => round(`第 ${i + 1} 題`, { chosen: ["甲"], other: "", skipped: i === 1 }));
    expect(interviewState(answered)).toMatchObject({ answered: 10, pending: null, atCheckpoint: true });
    expect(interviewState([...answered, round("第 11 題")])).toMatchObject({ answered: 10, atCheckpoint: false });
    expect(interviewState(answered.slice(0, 9)).atCheckpoint).toBe(false);
    const text = describeInterview(answered.slice(0, 2));
    expect(text).toBe("- 問：第 1 題\n  答：甲");
  });
});

describe.skipIf(!testDatabaseUrl)("草案的提問", () => {
  let db: Db;
  let cleanup: () => Promise<void>;
  const owner: Actor = { kind: "user", userId: "owner", isAdmin: false };
  const other: Actor = { kind: "user", userId: "other", isAdmin: false };

  beforeAll(async () => {
    ({ db, cleanup } = await createTestDatabase());
    await db.insert(users).values([
      { id: "owner", name: "擁有者", email: "owner@example.com" },
      { id: "other", name: "別人", email: "other@example.com" },
    ]);
  });
  afterAll(async () => cleanup());

  function fakeModel(outputs: InterviewOutput[]) {
    const requests: AiRequest[] = [];
    const model: InterviewModel = {
      async ask(input) {
        requests.push(input);
        const next = outputs.shift();
        if (!next) throw new Error("替身沒有更多回答");
        return { output: next, usage: { model: INTERVIEW_MODEL, inputTokens: 2000, outputTokens: 300, cacheWriteTokens: 0, cacheReadTokens: 0 } };
      },
    };
    return { model, requests };
  }

  it("一次一題，依前面的回答出下一題；記下用量但不計入每日次數；AI 認為問完了就停", async () => {
    const id = await createDraftShell(db, owner, { destination: "葡萄牙", preferences: "喜歡市場", dates: { mode: "fixed", departDate: "2027-02-03", homeDate: "2027-02-14" } });
    await addDraftArrangements(db, owner, id, [{ kind: "lodging", title: "Hotel Avenida", startDate: "2027-02-04", endDate: "2027-02-09", city: "里斯本" }], "user");
    const { model, requests } = fakeModel([
      { done: false, question: "每天想走多少？", why: "決定每天排幾個點", options: ["慢慢走", "多看一點", "慢慢走"] },
      { done: false, question: "想住幾個城市？", why: "影響換住宿", options: ["兩個", "三個"] },
      { done: true, question: "", why: "", options: [] },
    ]);
    const first = await nextDraftQuestion(db, { model }, owner, id);
    expect(first).toMatchObject({ question: "每天想走多少？", options: ["慢慢走", "多看一點"] });
    expect(requests[0].request).toContain("喜歡市場");
    expect(requests[0].request).toContain("Hotel Avenida");
    expect(requests[0].request).toContain("還沒有問過任何題目");
    // 還沒回答時再要一次，回傳同一題，不呼叫 AI。
    expect(await nextDraftQuestion(db, { model }, owner, id)).toEqual(first);
    expect(requests).toHaveLength(1);

    await expect(answerDraftQuestion(db, other, id, { chosen: ["慢慢走"] })).rejects.toThrow(PermissionError);
    const state = await answerDraftQuestion(db, owner, id, { chosen: ["慢慢走"], other: "長輩同行" });
    expect(state).toMatchObject({ answered: 1, atCheckpoint: false });
    await nextDraftQuestion(db, { model }, owner, id);
    expect(requests[1].request).toContain("1. 每天想走多少？\n   選項：慢慢走／多看一點\n   回答：慢慢走；長輩同行");
    expect(requests[1].request).toContain("請問第 2 題");
    await answerDraftQuestion(db, owner, id, { chosen: [], skipped: true });
    expect(await nextDraftQuestion(db, { model }, owner, id)).toBeNull();

    const draft = await getDraft(db, owner, id);
    expect(draft.interview.map((r) => r.answer?.skipped)).toEqual([false, true]);
    expect(await db.select().from(usageEvents)).toHaveLength(0);
    const calls = await db.select().from(aiCalls);
    expect(calls.map((c) => [c.feature, c.model, c.draftId])).toEqual(Array(3).fill(["interview", INTERVIEW_MODEL, id]));
    expect(calls[0].costUsd).toBeCloseTo((2000 * 2 + 300 * 10) / 1_000_000, 8);
  });

  it("沒有設定 AI 服務時說明原因", async () => {
    const id = await createDraftShell(db, owner, { destination: "希臘", dates: { mode: "fixed", departDate: "2027-02-03", homeDate: "2027-02-14" } });
    await expect(nextDraftQuestion(db, { model: null }, owner, id)).rejects.toThrow("尚未設定 AI 服務");
  });
});
