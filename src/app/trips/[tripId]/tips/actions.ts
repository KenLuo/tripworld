"use server";

import { z } from "zod";

import { getDb } from "@/db/client";
import { addTipSection, moveTipSection, removeTipSection, TripRuleError, updateTipSection } from "@/trip/core";

import { authorize, run } from "../../action-utils";

// 行程資訊（T21）的編輯。權限：trip.edit；修改一律經 src/trip/core.ts。
// 行程資訊不在還原快照內，修改不寫入修改紀錄（與交通路線、景點卡相同）。

const short = (max: number) => z.string().trim().max(max);

const sectionInput = z.object({
  title: short(60).min(1, "請填寫標題"),
  localTitle: short(60),
  lead: short(1000),
  items: z.array(z.object({ label: short(40), text: short(1000) })).max(30),
});

export type TipSectionInput = z.infer<typeof sectionInput>;

function clean(input: TipSectionInput) {
  const parsed = sectionInput.safeParse(input);
  if (!parsed.success) throw new TripRuleError(parsed.error.issues[0]?.message ?? "行程資訊的格式不正確");
  const { title, localTitle, lead, items } = parsed.data;
  return {
    title,
    localTitle: localTitle || null,
    lead: lead || null,
    // 空白的條目略過；沒有小標題的條目只存內文。
    items: items.filter((i) => i.text).map((i) => (i.label ? { label: i.label, text: i.text } : { text: i.text })),
  };
}

export async function addTipSectionAction(tripId: string, input: TipSectionInput) {
  return run(async () => {
    await authorize(tripId, "trip.edit");
    await addTipSection(getDb(), tripId, clean(input));
    return "已新增";
  });
}

export async function updateTipSectionAction(tripId: string, sectionId: string, input: TipSectionInput) {
  return run(async () => {
    await authorize(tripId, "trip.edit");
    await updateTipSection(getDb(), tripId, sectionId, clean(input));
    return "已儲存";
  });
}

export async function removeTipSectionAction(tripId: string, sectionId: string) {
  return run(async () => {
    await authorize(tripId, "trip.edit");
    await removeTipSection(getDb(), tripId, sectionId);
    return "已刪除";
  });
}

export async function moveTipSectionAction(tripId: string, sectionId: string, direction: -1 | 1) {
  return run(async () => {
    await authorize(tripId, "trip.edit");
    await moveTipSection(getDb(), tripId, sectionId, direction === -1 ? -1 : 1);
  });
}
