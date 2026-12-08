"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  ARRANGEMENT_KIND_LABEL,
  type Arrangement,
  type ArrangementKind,
  arrangementKinds,
  describeArrangement,
} from "@/bookings/arrangement";

import {
  addArrangementAction,
  type ArrangementTarget,
  confirmArrangementAction,
  removeArrangementAction,
  updateArrangementAction,
} from "../trips/arrangement-actions";
import { BedIcon, PlaneIcon, PlusIcon, TicketIcon, TrainIcon } from "./icons";

// 已確定的安排（機票、住宿、門票、交通票）：自己填，或匯入確認信（可一次選多份，逐份解析）。
// 解析出來的先標「待核對」，核對無誤或修改後才用於規劃。草案與行程共用。

export type ArrangementView = Arrangement & { id: string; reviewed: boolean; source: string };

const MAX_FILES = 5;
const MAX_BYTES = 4 * 1024 * 1024;
const ICONS: Record<ArrangementKind, typeof PlaneIcon> = { flight: PlaneIcon, lodging: BedIcon, ticket: TicketIcon, transport: TrainIcon };

type Fields = Record<string, string>;

const FIELD_LABELS: Record<ArrangementKind, { title: string; start: string; end?: string; route?: boolean; place?: boolean; carrier?: string }> = {
  flight: { title: "名稱（例如 TK 25 台北 → 伊斯坦堡）", start: "起飛", end: "抵達", route: true, carrier: "航空公司" },
  lodging: { title: "飯店名稱", start: "入住", end: "退房", place: true },
  ticket: { title: "活動或場館名稱", start: "日期與時間", place: true },
  transport: { title: "名稱（例如 CP 火車 里斯本 → 波多、送機 飯店 → 里斯本機場）", start: "出發", end: "抵達", route: true, carrier: "營運者" },
};

function toFields(a?: ArrangementView): Fields {
  if (!a) return { kind: "flight" };
  return Object.fromEntries(Object.entries(a).filter(([, v]) => typeof v === "string")) as Fields;
}

function toInput(fields: Fields) {
  const keys = ["kind", "title", "startDate", "startTime", "endDate", "endTime", "from", "to", "city", "address", "carrier", "number", "confirmationCode", "costAmount", "costCurrency", "note"];
  return Object.fromEntries(keys.map((k) => [k, (fields[k] ?? "").trim()]).filter(([, v]) => v));
}

/** 截圖先在瀏覽器縮小並轉成 JPEG（長邊 1600 像素），減少上傳量與 AI 費用。 */
async function shrinkImage(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ?? file;
  } catch {
    // 瀏覽器讀不了的格式（例如部分 HEIC）交給伺服器判斷。
    return file;
  }
}

type ImportStatus = { name: string; state: "waiting" | "working" | "done" | "failed"; text: string };

export function ArrangementsPanel({
  target,
  items,
  conflicts,
  canEdit,
  canImport,
  plans = {},
  footer,
  onChanged,
}: {
  target: ArrangementTarget;
  items: ArrangementView[];
  conflicts: string[];
  canEdit: boolean;
  canImport: boolean;
  /** AI 寫的銜接方式（以安排的識別碼為鍵）。 */
  plans?: Record<string, string>;
  footer?: React.ReactNode;
  /** 新增、修改或核對一筆安排成功後通知（帶出日期），例如每日畫面跳到那一天。 */
  onChanged?: (dates: (string | undefined)[]) => void;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [statuses, setStatuses] = useState<ImportStatus[]>([]);
  const [importing, setImporting] = useState(false);
  const [pasted, setPasted] = useState("");
  const waiting = items.filter((a) => !a.reviewed).length;

  const act = (work: () => Promise<{ error?: string }>, after?: () => void) => {
    setError(null);
    start(async () => {
      const result = await work();
      if (result.error) setError(result.error);
      else after?.();
    });
  };

  /** 依序逐份送出；某一份失敗不影響其他份。 */
  const importAll = async (sources: { name: string; body: () => Promise<FormData> }[]) => {
    setImporting(true);
    setStatuses(sources.map((s) => ({ name: s.name, state: "waiting", text: "等待中" })));
    for (const [index, source] of sources.entries()) {
      const update = (patch: Partial<ImportStatus>) => setStatuses((all) => all.map((s, i) => (i === index ? { ...s, ...patch } : s)));
      update({ state: "working", text: "AI 解析中，約需半分鐘…" });
      try {
        const response = await fetch("/api/import", { method: "POST", body: await source.body() });
        const result = (await response.json().catch(() => ({}))) as { error?: string; added?: string[]; skipped?: number; message?: string };
        if (!response.ok || result.error) {
          update({ state: "failed", text: result.error ?? `解析失敗（${response.status}）` });
        } else {
          const added = result.added ?? [];
          update({
            state: "done",
            text: added.length
              ? `整理出 ${added.length} 筆：${added.join("、")}${result.skipped ? `（另有 ${result.skipped} 筆格式不完整，未加入）` : ""}`
              : result.message || "沒有找到訂位資料",
          });
        }
      } catch {
        update({ state: "failed", text: "連線中斷，請再試一次" });
      }
    }
    setImporting(false);
    router.refresh();
  };

  const form = (base: Fields) => ({ target, base });

  return (
    <section className="flex flex-col gap-4 rounded-3xl border border-line bg-card p-5 shadow-soft" aria-label="已確定的安排">
      <div>
        <h2 className="font-semibold">已確定的安排</h2>
        <p className="mt-1 text-xs text-muted">
          已經訂好的機票、住宿、門票、車票。AI 規劃時一律照這些日期與時刻安排，不會更動；有航班與住宿時會直接排出銜接的交通。
        </p>
      </div>

      {items.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {items.map((a) => {
            const Icon = ICONS[a.kind];
            if (editing === a.id) {
              return (
                <li key={a.id}>
                  <ArrangementForm
                    {...form(toFields(a))}
                    lockKind
                    busy={pending}
                    onCancel={() => setEditing(null)}
                    onSave={(input) =>
                      act(
                        () => updateArrangementAction(target, a.id, input),
                        () => {
                          setEditing(null);
                          onChanged?.([input.startDate, input.endDate]);
                        },
                      )
                    }
                  />
                </li>
              );
            }
            return (
              <li key={a.id} className={`rounded-2xl border p-3 text-sm ${a.reviewed ? "border-line" : "border-brand/60 bg-brand/5"}`}>
                <div className="flex items-start gap-2">
                  <Icon size={16} className="mt-0.5 shrink-0 text-muted" />
                  <div className="min-w-0 flex-1">
                    <p>
                      {!a.reviewed && <span className="mr-1.5 rounded-full bg-brand px-2 py-0.5 text-xs text-brand-ink">待核對</span>}
                      {describeArrangement(a)}
                    </p>
                    {a.confirmationCode && <p className="text-xs text-muted">訂位代號 {a.confirmationCode}</p>}
                    {a.note && <p className="text-xs text-muted">{a.note}</p>}
                    {plans[a.id] && <p className="mt-1 rounded-xl bg-paper p-2 text-xs">AI 的銜接建議：{plans[a.id]}</p>}
                  </div>
                </div>
                {canEdit && (
                  <div className="mt-2 flex flex-wrap gap-3 pl-6 text-xs">
                    {!a.reviewed && (
                      <button type="button" disabled={pending} className="font-medium text-brand underline underline-offset-4" onClick={() => act(() => confirmArrangementAction(target, a.id), () => onChanged?.([a.startDate, a.endDate]))}>
                        核對無誤
                      </button>
                    )}
                    <button type="button" disabled={pending} className="underline underline-offset-4" onClick={() => setEditing(a.id)}>
                      編輯
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      className="text-danger underline underline-offset-4"
                      onClick={() => {
                        if (window.confirm(`刪除「${a.title}」？${target.kind === "trip" ? "行程裡對應的項目也會一起移除。" : ""}`)) act(() => removeArrangementAction(target, a.id));
                      }}
                    >
                      刪除
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">還沒有。沒有也沒關係，AI 會自己建議日期與城市。</p>
      )}

      {waiting > 0 && (
        <p className="rounded-2xl bg-brand/10 p-3 text-xs" role="status">
          有 {waiting} 筆從確認信整理出來的安排還沒核對；請對照原始文件確認日期與時刻，核對後才會用於規劃。
        </p>
      )}
      {conflicts.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-2xl bg-danger/10 p-3 text-xs text-danger" aria-label="日期不符">
          {conflicts.map((c) => (
            <li key={c}>・{c}</li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
          {error}
        </p>
      )}

      {canEdit &&
        (editing === "new" ? (
          <ArrangementForm
            {...form({ kind: "flight" })}
            busy={pending}
            onCancel={() => setEditing(null)}
            onSave={(input) =>
              act(
                () => addArrangementAction(target, input),
                () => {
                  setEditing(null);
                  onChanged?.([input.startDate, input.endDate]);
                },
              )
            }
          />
        ) : (
          <button type="button" className="btn-ghost inline-flex items-center justify-center gap-1 text-sm" onClick={() => setEditing("new")}>
            <PlusIcon size={14} /> 自己填一筆
          </button>
        ))}

      {canEdit && canImport && (
        <div className="flex flex-col gap-2 border-t border-line pt-3" aria-label="匯入確認信">
          <h3 className="text-sm font-semibold">匯入確認信</h3>
          <p className="text-xs text-muted">
            可以一次選最多 {MAX_FILES} 份（PDF 或截圖，每份 4 MB 以內），會一份一份解析，每份計一次 AI 次數。原始檔不保存，解析完只留下整理後的資料。
          </p>
          <label className="btn-ghost cursor-pointer text-center text-sm">
            選擇檔案
            <input
              type="file"
              className="sr-only"
              multiple
              accept="application/pdf,image/jpeg,image/png,image/webp,.txt,.eml"
              aria-label="選擇確認信檔案"
              disabled={importing}
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                event.target.value = "";
                if (files.length === 0) return;
                if (files.length > MAX_FILES) {
                  setError(`一次最多 ${MAX_FILES} 份，請分批匯入`);
                  return;
                }
                const tooBig = files.find((f) => f.type === "application/pdf" && f.size > MAX_BYTES);
                if (tooBig) {
                  setError(`「${tooBig.name}」超過 4 MB，請只匯出訂位那一頁或改用截圖`);
                  return;
                }
                setError(null);
                void importAll(
                  files.map((file) => ({
                    name: file.name,
                    body: async () => {
                      const data = new FormData();
                      data.set("target", target.kind);
                      data.set("id", target.id);
                      const blob = await shrinkImage(file);
                      data.set("file", blob, blob === file ? file.name : file.name.replace(/\.\w+$/, "") + ".jpg");
                      return data;
                    },
                  })),
                );
              }}
            />
          </label>
          <textarea
            className="field min-h-20 text-sm"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder="或直接貼上確認信的文字"
            aria-label="貼上確認信"
            disabled={importing}
          />
          <button
            type="button"
            className="btn-ghost text-sm"
            disabled={importing || !pasted.trim()}
            onClick={() => {
              const text = pasted;
              setPasted("");
              void importAll([
                {
                  name: "貼上的文字",
                  body: async () => {
                    const data = new FormData();
                    data.set("target", target.kind);
                    data.set("id", target.id);
                    data.set("text", text);
                    return data;
                  },
                },
              ]);
            }}
          >
            解析貼上的文字
          </button>
          {statuses.length > 0 && (
            <ul className="flex flex-col gap-1 text-xs" aria-label="匯入進度">
              {statuses.map((s, i) => (
                <li key={i} className={s.state === "failed" ? "text-danger" : s.state === "done" ? "" : "text-muted"}>
                  {s.state === "done" ? "✓" : s.state === "failed" ? "✕" : "…"} {s.name}：{s.text}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {footer}
    </section>
  );
}

function ArrangementForm({
  base,
  lockKind,
  busy,
  onSave,
  onCancel,
}: {
  target: ArrangementTarget;
  base: Fields;
  lockKind?: boolean;
  busy: boolean;
  onSave: (input: Record<string, string>) => void;
  onCancel: () => void;
}) {
  const [fields, setFields] = useState<Fields>(base);
  const kind = (fields.kind ?? "flight") as ArrangementKind;
  const labels = FIELD_LABELS[kind];
  const set = (key: string) => (event: { target: { value: string } }) => setFields((f) => ({ ...f, [key]: event.target.value }));
  const text = (key: string, label: string, extra: Record<string, unknown> = {}) => (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      <input className="field text-sm" value={fields[key] ?? ""} onChange={set(key)} aria-label={label} {...extra} />
    </label>
  );
  return (
    <form
      className="flex flex-col gap-3 rounded-2xl border border-brand/40 p-3"
      aria-label={lockKind ? "編輯安排" : "新增安排"}
      onSubmit={(event) => {
        event.preventDefault();
        onSave(toInput(fields));
      }}
    >
      {!lockKind && (
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="種類">
          {arrangementKinds.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setFields((f) => ({ ...f, kind: k }))}
              className={`rounded-full px-3 py-1 text-xs ${kind === k ? "bg-brand text-brand-ink" : "border border-line"}`}
            >
              {ARRANGEMENT_KIND_LABEL[k]}
            </button>
          ))}
        </div>
      )}
      {text("title", labels.title, { required: true })}
      <div className="grid grid-cols-2 gap-2">
        {text("startDate", `${labels.start}日期`, { type: "date", required: true })}
        {text("startTime", `${labels.start}時間（選填）`, { type: "time" })}
        {labels.end && text("endDate", `${labels.end}日期${kind === "lodging" ? "" : "（選填）"}`, { type: "date", required: kind === "lodging" })}
        {labels.end && text("endTime", `${labels.end}時間（選填）`, { type: "time" })}
      </div>
      {labels.route && (
        <div className="grid grid-cols-2 gap-2">
          {text("from", kind === "transport" ? "出發地（車站、飯店或機場）" : "出發地（機場）")}
          {text("to", kind === "transport" ? "目的地（車站、飯店或機場）" : "目的地（機場）")}
          {text("carrier", labels.carrier ?? "營運者")}
          {text("number", "班次")}
        </div>
      )}
      {labels.place && (
        <div className="grid grid-cols-2 gap-2">
          {text("city", "城市")}
          {text("address", "地址（選填）")}
        </div>
      )}
      <div className="grid grid-cols-3 gap-2">
        {text("confirmationCode", "訂位代號")}
        {text("costAmount", "金額", { inputMode: "decimal" })}
        {text("costCurrency", "幣別（EUR）", { maxLength: 3 })}
      </div>
      {text("note", "備註（行李、取票、取消期限）")}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="btn-primary flex-1 text-sm">
          {busy ? "儲存中…" : "儲存"}
        </button>
        <button type="button" className="btn-ghost text-sm" onClick={onCancel}>
          取消
        </button>
      </div>
    </form>
  );
}
