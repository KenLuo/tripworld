import { connection } from "next/server";

import { assertCanSendFeedback, PermissionError } from "@/auth/permissions";
import { getActor } from "@/auth/session";
import {
  buildFeedbackIssue,
  createFeedbackIssue,
  FeedbackError,
  feedbackConfigFromEnv,
  feedbackInputSchema,
} from "@/feedback/feedback";

import { sameOrigin } from "../same-origin";

// 畫面上的回饋（docs/feedback-pipeline.md）：整理成 GitHub issue。只有系統擁有者可以送。
export async function POST(request: Request) {
  await connection();
  if (!sameOrigin(request)) return Response.json({ error: "來源不符" }, { status: 403 });
  const actor = await getActor();
  try {
    assertCanSendFeedback(actor);
  } catch (error) {
    if (error instanceof PermissionError) {
      return Response.json({ error: error.message }, { status: actor.kind === "user" ? 403 : 401 });
    }
    throw error;
  }

  const config = feedbackConfigFromEnv();
  if (!config) return Response.json({ error: "回饋功能尚未設定（缺少 GitHub 權杖）" }, { status: 503 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "回饋內容無法讀取" }, { status: 400 });
  }
  const parsed = feedbackInputSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "回饋內容不正確" }, { status: 400 });
  }

  const issue = buildFeedbackIssue(parsed.data, {
    userAgent: request.headers.get("user-agent"),
    commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null,
    environment: process.env.VERCEL_ENV ?? "development",
    now: new Date(),
  });
  try {
    return Response.json(await createFeedbackIssue(config, issue), { status: 201 });
  } catch (error) {
    if (error instanceof FeedbackError) return Response.json({ error: error.message }, { status: 502 });
    throw error;
  }
}
