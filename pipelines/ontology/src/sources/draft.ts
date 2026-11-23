// 經 LiteLLM 起草 mixed 行的去倪師版本。結果先寫進 data/derived/sources/ 的 jsonl（付過錢的東西不只放在
// 可重建的實驗庫裡：kg.nc_free_variants 在單元換了內容時會被 units build 移除），再由 load-drafts 寫進 kg.nc_free_variants。
//
// 對象：kg.units 裡 nc = mixed 的內容與結構單元（逐行），以及 mixed 渲染單元所屬的樣板（樣板層級，不存渲染後的文字）。
// 可以重跑：已有合格草稿（同一份原文雜湊、同一版提示詞）的對象會跳過；不合格的帶著問題清單再送一次，最多 MAX_ATTEMPTS 次。
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import { describeError, log } from "../log.ts";
import { pyStrip } from "../text.ts";
import { DERIVED_DIR } from "./common.ts";
import { callMessages, gatewayConfig, GatewayError, type GatewayConfig, type MessagesResult } from "./gateway.ts";
import { checkDraft, indexSlots, type DraftTarget } from "./nc-free.ts";

const MOD = "nc-free-draft";
/** 提示詞或檢查規則有實質改動時加一，舊草稿就不再算數。 */
export const PROMPT_VERSION = 1;
export const MAX_ATTEMPTS = 3;
/** 全部草稿的預算上限（美元）。累計花費（含先前的呼叫）達到就停。 */
export const BUDGET_USD = 15;
const BATCH_CHARS = 2500;
const BATCH_ITEMS = 12;
const CONCURRENCY = 4;

export const DRAFTS_FILE = path.join(DERIVED_DIR, "nc-free-drafts.jsonl");
export const CALLS_FILE = path.join(DERIVED_DIR, "nc-free-calls.jsonl");

export const targetKey = (t: Pick<DraftTarget, "kind" | "id">): string => `${t.kind}:${t.id}`;
export const sha = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 16);

export async function loadTargets(c: pg.Client): Promise<DraftTarget[]> {
  const units = await c.query<{ id: number; klass: string; text_s: string }>(
    `SELECT id, klass, text_s FROM kg.units WHERE nc = 'mixed' AND klass IN ('content', 'structure') ORDER BY id`,
  );
  const tpls = await c.query<{ id: number; template_s: string }>(
    `SELECT t.id, t.template_s FROM kg.templates t WHERE t.id IN (SELECT template_id FROM kg.units WHERE nc = 'mixed' AND klass = 'render') ORDER BY t.id`,
  );
  const out: DraftTarget[] = [];
  for (const u of units.rows) {
    const body = pyStrip(u.text_s);
    const at = u.text_s.indexOf(body);
    out.push({ kind: "unit", id: u.id, klass: u.klass, original: body, lead: u.text_s.slice(0, at), trail: u.text_s.slice(at + body.length) });
  }
  for (const t of tpls.rows) out.push({ kind: "template", id: t.id, klass: "render", original: t.template_s, lead: "", trail: "" });
  return out;
}

export interface DraftRecord {
  target: string;
  original_sha: string;
  prompt_version: number;
  model: string;
  attempt: number;
  dropped: boolean;
  /** 模型回來的原樣（template 的槽位帶序號） */
  raw_draft: string;
  removed: string[];
  ok: boolean;
  problems: string[];
  call_id: string | null;
}

export interface CallRecord {
  call_id: string | null;
  model: string;
  prompt_version: number;
  items: number;
  ok: boolean;
  error: string | null;
  stop_reason: string | null;
  usage: MessagesResult["usage"] | null;
  cost_usd: number | null;
}

export function readJsonl<T>(file: string): T[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split(/\r?\n/u)
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as T);
}

const SYSTEM = `你是紫微斗數斷語資料的編輯。資料裡有些句子引用或歸屬於倪海厦（倪师）與他的《天纪》課程，這些內容因為授權不能商用，要做一份「去倪師版本」。

規則：
1. 刪掉所有倪師的歸屬與引文：「倪师说／讲／断／提醒…」、倪師原話的「」引文、《天纪》的集數與時間碼出處（例：（倪海厦《天纪》第27集15:41））、「倪师断法」這類標籤。
2. 只屬於倪師的論點，整句或整個分句刪掉。不可以把倪師的說法改寫成沒有歸屬的一般斷語，也不可以換句話保留他的意思。
3. 其餘文字逐字保留，包括標點、markdown 記號、空白、全形符號。只允許為了讓句子接得上做最小修補（刪掉落空的連接詞或「两说并列」這類失去對象的話、補一個句號）。
4. 不可以新增任何斷語、解釋或字詞，不可以改變保留部分的意思。
5. 刪完如果沒有實質內容（只剩標籤、標題殘骸或空殼句），dropped 設 true、draft 給空字串。
6. kind=template 的文字是樣板：{P#1}、{S#2}、{S*#3}、{N#4} 這類記號是槽位，保留的槽位一字不改照抄（含 # 序號），不可換順序、不可新增；只有它整個落在被刪掉的倪師片段裡時才跟著刪。
7. 草稿用與原文相同的簡體中文，不可出現「倪」字或「天纪」。
8. removed 列出你刪掉的原文片段（逐字照抄原文）。

把每一筆的結果用 submit_drafts 工具一次交回，id 照抄。`;

const TOOL = {
  name: "submit_drafts",
  description: "交回每一筆的去倪師版本。",
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      drafts: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            dropped: { type: "boolean" },
            draft: { type: "string" },
            removed: { type: "array", items: { type: "string" } },
          },
          required: ["id", "dropped", "draft", "removed"],
          additionalProperties: false,
        },
      },
    },
    required: ["drafts"],
    additionalProperties: false,
  },
} as const;

interface Pending {
  t: DraftTarget;
  attempt: number;
  lastProblems: string[];
}

function batches(items: Pending[]): Pending[][] {
  const out: Pending[][] = [];
  let cur: Pending[] = [];
  let chars = 0;
  for (const p of items) {
    const n = p.t.original.length;
    if (cur.length > 0 && (chars + n > BATCH_CHARS || cur.length >= BATCH_ITEMS || p.attempt > 1)) {
      out.push(cur);
      cur = [];
      chars = 0;
    }
    cur.push(p);
    chars += n;
    // 重送的對象單獨一批，附上上一版的問題
    if (p.attempt > 1) {
      out.push(cur);
      cur = [];
      chars = 0;
    }
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

function userMessage(batch: Pending[]): string {
  const items = batch.map((p) => ({
    id: targetKey(p.t),
    kind: p.t.kind === "template" ? "template" : "line",
    text: p.t.kind === "template" ? indexSlots(p.t.original) : p.t.original,
    ...(p.lastProblems.length > 0 ? { previous_draft_problems: p.lastProblems } : {}),
  }));
  return `請處理以下 ${items.length} 筆：\n${JSON.stringify(items, null, 1)}`;
}

interface ToolDraft {
  id: string;
  dropped: boolean;
  draft: string;
  removed: string[];
}

function parseToolInput(res: MessagesResult): ToolDraft[] | null {
  const block = res.content.find((b) => b.type === "tool_use" && b.name === TOOL.name);
  const drafts = (block?.input as { drafts?: unknown } | undefined)?.drafts;
  if (!Array.isArray(drafts)) return null;
  return drafts.filter(
    (d): d is ToolDraft => typeof d === "object" && d !== null && typeof d.id === "string" && typeof d.dropped === "boolean" && typeof d.draft === "string" && Array.isArray(d.removed),
  );
}

export function spentUsd(): { usd: number; calls: number; missingCost: number } {
  const calls = readJsonl<CallRecord>(CALLS_FILE);
  return { usd: calls.reduce((s, c) => s + (c.cost_usd ?? 0), 0), calls: calls.length, missingCost: calls.filter((c) => c.cost_usd === null && c.ok).length };
}

/** 每個對象目前最新、而且屬於現行原文與提示詞的紀錄。 */
export function latestRecords(targets: readonly DraftTarget[]): Map<string, DraftRecord> {
  const byKey = new Map(targets.map((t) => [targetKey(t), t]));
  const out = new Map<string, DraftRecord>();
  for (const rec of readJsonl<DraftRecord>(DRAFTS_FILE)) {
    const t = byKey.get(rec.target);
    if (!t || sha(t.original) !== rec.original_sha || rec.prompt_version !== PROMPT_VERSION) continue;
    // 檢查規則以現行程式為準：紀錄裡的 ok 是寫入當時的判定，這裡重算（模型沒交回的紀錄沒有草稿可重算）
    const returned = !rec.problems.some((p) => p.startsWith("模型沒有交回"));
    const chk = returned ? checkDraft(t, rec.raw_draft, rec.dropped) : null;
    const r: DraftRecord = chk ? { ...rec, ok: chk.ok, problems: chk.problems } : rec;
    const prev = out.get(r.target);
    if (!prev || (!prev.ok && (r.ok || r.attempt >= prev.attempt))) out.set(r.target, r);
  }
  return out;
}

export interface DraftOptions {
  /** 這次最多處理幾個對象（試跑用） */
  limit: number | null;
}

export async function runDrafts(c: pg.Client, o: DraftOptions): Promise<number> {
  mkdirSync(DERIVED_DIR, { recursive: true });
  const cfg: GatewayConfig = gatewayConfig();
  const targets = await loadTargets(c);
  log("INFO", MOD, `對象 ${targets.length}：單元 ${targets.filter((t) => t.kind === "unit").length}、樣板 ${targets.filter((t) => t.kind === "template").length}；模型別名 ${cfg.model}`);
  let rounds = 0;
  for (;;) {
    const latest = latestRecords(targets);
    let todo: Pending[] = [];
    for (const t of targets) {
      const r = latest.get(targetKey(t));
      if (r?.ok) continue;
      const attempt = (r?.attempt ?? 0) + 1;
      if (attempt > MAX_ATTEMPTS) continue;
      todo.push({ t, attempt, lastProblems: r?.problems ?? [] });
    }
    if (o.limit !== null) todo = todo.slice(0, Math.max(0, o.limit));
    if (todo.length === 0 || rounds >= MAX_ATTEMPTS) break;
    rounds++;
    const bs = batches(todo);
    log("INFO", MOD, `第 ${rounds} 輪：${todo.length} 個對象、${bs.length} 次呼叫`);
    let next = 0;
    let stop = false;
    const worker = async (): Promise<void> => {
      while (!stop && next < bs.length) {
        const b = bs[next++]!;
        const spent = spentUsd();
        if (spent.usd >= BUDGET_USD) {
          log("WARN", MOD, `累計花費 US$${spent.usd.toFixed(4)} 已達預算 US$${BUDGET_USD}，停止`);
          stop = true;
          return;
        }
        await runBatch(cfg, b);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (stop) return 2;
    if (o.limit !== null) break;
  }
  const latest = latestRecords(targets);
  const ok = targets.filter((t) => latest.get(targetKey(t))?.ok).length;
  const s = spentUsd();
  log("INFO", MOD, `合格草稿 ${ok}/${targets.length}；累計呼叫 ${s.calls} 次、花費 US$${s.usd.toFixed(4)}（缺花費標頭的成功呼叫 ${s.missingCost} 次）`);
  return ok === targets.length ? 0 : 1;
}

async function runBatch(cfg: GatewayConfig, b: Pending[]): Promise<void> {
  let res: MessagesResult;
  try {
    res = await callMessages(cfg, {
      max_tokens: 16000,
      system: SYSTEM,
      tools: [TOOL],
      tool_choice: { type: "auto" },
      messages: [{ role: "user", content: userMessage(b) }],
    });
  } catch (e) {
    const err = e instanceof GatewayError ? `${e.status}/${e.errorType}/${e.errorCode}` : describeError(e);
    log("ERROR", MOD, `呼叫失敗（${b.length} 筆，首筆 ${targetKey(b[0]!.t)}）：${err}`);
    const rec: CallRecord = { call_id: e instanceof GatewayError ? e.callId : null, model: cfg.model, prompt_version: PROMPT_VERSION, items: b.length, ok: false, error: err, stop_reason: null, usage: null, cost_usd: null };
    appendFileSync(CALLS_FILE, JSON.stringify(rec) + "\n");
    return;
  }
  const call: CallRecord = { call_id: res.callId, model: cfg.model, prompt_version: PROMPT_VERSION, items: b.length, ok: true, error: null, stop_reason: res.stopReason, usage: res.usage, cost_usd: res.costUsd };
  appendFileSync(CALLS_FILE, JSON.stringify(call) + "\n");
  const drafts = parseToolInput(res) ?? [];
  const byId = new Map(drafts.map((d) => [d.id, d]));
  for (const p of b) {
    const d = byId.get(targetKey(p.t));
    const rec: DraftRecord = d
      ? (() => {
          const chk = checkDraft(p.t, d.draft, d.dropped);
          return { target: targetKey(p.t), original_sha: sha(p.t.original), prompt_version: PROMPT_VERSION, model: cfg.model, attempt: p.attempt, dropped: d.dropped, raw_draft: d.draft, removed: d.removed, ok: chk.ok, problems: chk.problems, call_id: res.callId };
        })()
      : { target: targetKey(p.t), original_sha: sha(p.t.original), prompt_version: PROMPT_VERSION, model: cfg.model, attempt: p.attempt, dropped: false, raw_draft: "", removed: [], ok: false, problems: [`模型沒有交回這一筆（stop_reason=${res.stopReason}）`], call_id: res.callId };
    appendFileSync(DRAFTS_FILE, JSON.stringify(rec) + "\n");
  }
  const bad = b.filter((p) => !byId.has(targetKey(p.t))).length;
  log("INFO", MOD, `呼叫 ${res.callId ?? "?"}：${b.length} 筆、缺 ${bad} 筆；usage in=${res.usage.input_tokens} out=${res.usage.output_tokens}；cost=${res.costUsd ?? "無標頭"}`);
}
