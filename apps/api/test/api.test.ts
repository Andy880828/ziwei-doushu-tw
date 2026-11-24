// apps/api 的整合測試：全新的測試資料庫＋真正的 API 子程序，一律打 HTTP。
// 同一檔內的測試依序執行（vitest 預設），後面的區塊用到前面建立的帳號；最後一個區塊掃描整段執行期間 API 的 log 輸出。
import { createHash } from "node:crypto";
import { CHART_PROFILES } from "@ziwei/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEDGER_KINDS, USER_ROLES, USER_STATUSES } from "../src/accounts/values.ts";
import { appendMessages, createConversation } from "../src/conversations/conversations.repo.ts";
import { createPool } from "../src/db/pool.ts";
import { aiEligibility, appendUsage } from "../src/quota/ledger.ts";
import { Client, runCli, startApi, type TestEnv } from "./harness.ts";

let env: TestEnv;
const client = (): Client => new Client(env.baseUrl);

// ── log 掃描用的哨兵：測試期間送出的所有敏感值都記在這裡，最後確認沒有一個出現在 log ──
const secrets = { passwords: new Set<string>(), sessionTokens: new Set<string>(), birth: new Set<string>(), conversation: new Set<string>() };
const pw = (s: string): string => (secrets.passwords.add(s), s);
function track(token: string | null): void {
  if (token) secrets.sessionTokens.add(token);
}

async function register(username: string, password: string): Promise<{ c: Client; id: string }> {
  const c = client();
  const r = await c.call("POST", "/auth/register", { username, password: pw(password) });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  track(r.sessionToken);
  return { c, id: r.body.user.id };
}
async function login(username: string, password: string): Promise<Client> {
  const c = client();
  const r = await c.call("POST", "/auth/login", { username, password: pw(password) });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  track(r.sessionToken);
  return c;
}

const BIRTH_A = {
  year: { calendar: "gregorian", year: 1987 },
  date: { calendar: "solar", month: 7, day: 23 },
  time: { kind: "taiwan-clock", hour: 14, minute: 37, cityId: "kaohsiung" },
  gender: "female",
} as const;
const BIRTH_B = {
  year: { calendar: "minguo", era: "minguo", year: 71 },
  date: { calendar: "lunar", month: 3, day: 9, isLeapMonth: false },
  time: { kind: "branch", hourBranchIndex: 5 },
  gender: "male",
} as const;
secrets.birth.add(JSON.stringify(BIRTH_A)).add(JSON.stringify(BIRTH_B));

beforeAll(async () => {
  env = await startApi();
}, 60_000);
afterAll(async () => {
  await env?.stop();
}, 30_000);

const ADMIN = { username: "root-admin", password: "Admin-密碼-0001-xyz" };
let admin: Client;
let alice: { c: Client; id: string };
let bob: { c: Client; id: string };

describe("註冊", () => {
  it("成功：201、httpOnly cookie、新帳號未核可", async () => {
    const c = client();
    const r = await c.call("POST", "/auth/register", { username: "Alice", password: pw("alice-password-1") });
    expect(r.status).toBe(201);
    track(r.sessionToken);
    const setCookie = r.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    expect(r.body.user).toMatchObject({ username: "Alice", role: "user", status: "active", aiApproved: false });
    expect(r.body.user).not.toHaveProperty("passwordHash");
    alice = { c, id: r.body.user.id };
    const me = await c.call("GET", "/me");
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(alice.id);
  });

  it("名稱重複（大小寫不同也算）：409，指向 username", async () => {
    const r = await client().call("POST", "/auth/register", { username: "aLiCe", password: pw("another-password") });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("username_taken");
    expect(r.body.error.fields).toEqual([expect.objectContaining({ path: "username" })]);
  });

  it("密碼太短：400，指向 password", async () => {
    const r = await client().call("POST", "/auth/register", { username: "shorty", password: pw("123456789") });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe("validation_failed");
    expect(r.body.error.fields).toEqual([expect.objectContaining({ path: "password" })]);
  });

  it("名稱不合規則、多出欄位、JSON 壞掉：都是 400 且指出原因", async () => {
    const bad = await client().call("POST", "/auth/register", { username: "王小明", password: pw("long-enough-pw"), extra: 1 });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.map((f: { path: string }) => f.path).sort()).toEqual(["extra", "username"]);
    const broken = await client().call("POST", "/auth/register", undefined, { rawBody: "{not json" });
    expect(broken.status).toBe(400);
    expect(broken.body.error.code).toBe("invalid_json");
  });

  it("bob 註冊", async () => {
    bob = await register("bob", "bob-password-123");
  });
});

describe("登入", () => {
  it("成功：200 並發新的 session", async () => {
    const c = await login("ALICE", "alice-password-1");
    expect((await c.call("GET", "/me")).body.user.id).toBe(alice.id);
  });

  it("密碼錯與帳號不存在：回應完全相同", async () => {
    const wrong = await client().call("POST", "/auth/login", { username: "alice", password: pw("wrong-password-x") });
    const ghost = await client().call("POST", "/auth/login", { username: "nobody-here", password: pw("wrong-password-x") });
    const invalidName = await client().call("POST", "/auth/login", { username: "不合規則的名稱", password: pw("wrong-password-x") });
    for (const r of [wrong, ghost, invalidName]) {
      expect(r.status).toBe(401);
      expect(r.sessionToken).toBeNull();
    }
    expect(ghost.body).toEqual(wrong.body);
    expect(invalidName.body).toEqual(wrong.body);
    expect(wrong.body.error.code).toBe("invalid_credentials");
  });

  // 注意：同一個 IP 15 分鐘內登入失敗 30 次也會被擋（app.ts defaultRateLimits）。整份測試的失敗登入目前約 26 次，加測試時留意
  it("速率限制：同一個名稱失敗 10 次後回 429，帳號存在與否都一樣", async () => {
    await register("victim", "victim-password-1");
    for (const name of ["victim", "ghost-user"]) {
      for (let i = 0; i < 10; i++) {
        const r = await client().call("POST", "/auth/login", { username: name, password: pw("brute-force-guess") });
        expect(r.status).toBe(401);
      }
      const blocked = await client().call("POST", "/auth/login", { username: name, password: pw("victim-password-1") });
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe("too_many_attempts");
      expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    }
  });

  it("登出後 session 失效", async () => {
    const c = await login("alice", "alice-password-1");
    const saved = c.cookie;
    expect((await c.call("POST", "/auth/logout")).status).toBe(204);
    expect(c.cookie).toBeNull(); // 回應清掉了 cookie
    const stale = new Client(env.baseUrl);
    stale.cookie = saved; // 模擬有人留著舊 token
    expect((await stale.call("GET", "/me")).status).toBe(401);
  });
});

describe("未登入", () => {
  it.each([
    ["GET", "/me"],
    ["GET", "/me/ai-quota"],
    ["GET", "/charts"],
    ["POST", "/charts"],
    ["GET", "/conversations"],
    ["DELETE", "/me"],
    ["GET", "/admin/users"],
  ])("%s %s → 401", async (method, path) => {
    const r = await client().call(method, path, method === "POST" ? {} : undefined);
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe("unauthenticated");
  });

  it("GET /auth/session：沒登入、偽造 cookie、登出後的舊 cookie 都是 200 {user: null}，不是 401（前端開站問這個，匿名訪客的 console 不會有錯誤）", async () => {
    const anon = await client().call("GET", "/auth/session");
    expect(anon.status).toBe(200);
    expect(anon.body).toEqual({ user: null });
    const forged = client();
    forged.cookie = "ziwei_sid=" + "A".repeat(43);
    expect((await forged.call("GET", "/auth/session")).body).toEqual({ user: null });
    const c = await login("alice", "alice-password-1");
    const saved = c.cookie;
    const signed = await c.call("GET", "/auth/session");
    expect(signed.status).toBe(200);
    expect(signed.body.user).toEqual((await c.call("GET", "/me")).body.user);
    expect((await c.call("POST", "/auth/logout")).status).toBe(204);
    const stale = client();
    stale.cookie = saved;
    expect((await stale.call("GET", "/auth/session")).body).toEqual({ user: null });
  });

  it("偽造或格式不對的 cookie → 401", async () => {
    const c = client();
    c.cookie = "ziwei_sid=" + "A".repeat(43);
    expect((await c.call("GET", "/me")).status).toBe(401);
    c.cookie = "ziwei_sid=short";
    expect((await c.call("GET", "/me")).status).toBe(401);
  });
});

describe("管理員", () => {
  it("第一個管理員只能用 CLI 建立；名稱重複時 CLI 失敗", async () => {
    const r = await runCli(env.dbConfig, ["create-admin", ADMIN.username], pw(ADMIN.password) + "\n");
    expect(r.code, r.out).toBe(0);
    expect(r.out).not.toContain(ADMIN.password);
    const dup = await runCli(env.dbConfig, ["create-admin", "ROOT-ADMIN"], ADMIN.password + "\n");
    expect(dup.code).toBe(1);
    admin = await login(ADMIN.username, ADMIN.password);
    expect((await admin.call("GET", "/me")).body.user.role).toBe("admin");
  });

  it("非管理員呼叫管理 API：403", async () => {
    for (const [m, p, b] of [
      ["GET", "/admin/users", undefined],
      ["POST", `/admin/users/${alice.id}/ai-approval`, { grantUsd: "5" }],
      ["POST", `/admin/users/${bob.id}/disable`, undefined],
      ["POST", `/admin/users/${bob.id}/password`, { newPassword: "hijacked-password" }],
    ] as const) {
      const r = await alice.c.call(m, p, b);
      expect(r.status, `${m} ${p}`).toBe(403);
      expect(r.body.error.code).toBe("forbidden");
    }
  });

  it("額度：未核可 → not-approved，不是 0", async () => {
    const r = await alice.c.call("GET", "/me/ai-quota");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ allowed: false, status: "not-approved", balanceUsd: null });
  });

  it("核可並發放額度 → allowed；加發會累加", async () => {
    const bad = await admin.call("POST", `/admin/users/${alice.id}/ai-approval`, { grantUsd: "-1" });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields[0].path).toBe("grantUsd");
    const badId = await admin.call("POST", `/admin/users/not-a-uuid/ai-approval`, { grantUsd: "1" });
    expect(badId.status).toBe(400);
    expect(badId.body.error.fields[0].path).toBe("id");
    const missing = await admin.call("POST", `/admin/users/00000000-0000-4000-8000-000000000000/ai-approval`, { grantUsd: "1" });
    expect(missing.status).toBe(404);

    const ok = await admin.call("POST", `/admin/users/${alice.id}/ai-approval`, { grantUsd: "5" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.user.aiApproved).toBe(true);
    expect((await alice.c.call("GET", "/me/ai-quota")).body).toEqual({ allowed: true, status: "allowed", balanceUsd: "5.0000000000" });
    await admin.call("POST", `/admin/users/${alice.id}/ai-approval`, { grantUsd: "2.5" });
    expect((await alice.c.call("GET", "/me/ai-quota")).body.balanceUsd).toBe("7.5000000000");
    const list = await admin.call("GET", "/admin/users");
    const row = list.body.users.find((u: { id: string }) => u.id === alice.id);
    expect(row).toMatchObject({ aiApproved: true, balanceUsd: "7.5000000000" });
    expect(list.body.users.find((u: { id: string }) => u.id === bob.id).balanceUsd).toBeNull();
  });

  it("額度用完 → exhausted；取消核可 → not-approved", async () => {
    expect(await appendUsage(env.db, alice.id, "7.5", "call-exhaust-1")).toEqual({ kind: "recorded" });
    expect(await appendUsage(env.db, alice.id, "7.5", "call-exhaust-1")).toEqual({ kind: "duplicate-call-id" });
    expect((await alice.c.call("GET", "/me/ai-quota")).body).toEqual({ allowed: false, status: "exhausted", balanceUsd: "0.0000000000" });
    expect((await admin.call("DELETE", `/admin/users/${alice.id}/ai-approval`)).status).toBe(200);
    expect((await alice.c.call("GET", "/me/ai-quota")).body.status).toBe("not-approved");
    await admin.call("POST", `/admin/users/${alice.id}/ai-approval`, { grantUsd: "1" });
    expect((await alice.c.call("GET", "/me/ai-quota")).body).toMatchObject({ allowed: true, balanceUsd: "1.0000000000" });
  });

  it("額度：資料庫錯誤 → 503 quota_unavailable，log 帶原始錯誤與 stack", async () => {
    await env.db.query("ALTER TABLE ai_quota_ledger RENAME TO ai_quota_ledger_hidden");
    try {
      const r = await alice.c.call("GET", "/me/ai-quota");
      expect(r.status).toBe(503);
      expect(r.body.error.code).toBe("quota_unavailable");
      expect(JSON.stringify(r.body)).not.toContain("ai_quota_ledger");
    } finally {
      await env.db.query("ALTER TABLE ai_quota_ledger_hidden RENAME TO ai_quota_ledger");
    }
    const line = env
      .logs()
      .split("\n")
      .find((l) => l.includes("額度查詢失敗"));
    expect(line, "log 裡要有額度查詢失敗那一行").toBeDefined();
    const parsed = JSON.parse(line!);
    expect(parsed).toMatchObject({ level: "error", module: "auth", err: { code: "42P01" } });
    expect(parsed.err.stack).toMatch(/at /);
  });

  it("額度判斷函式：已核可但帳本沒資料 → no-ledger；連不上資料庫 → error；兩者都不是 0 或 false", async () => {
    const gina = await register("gina", "gina-password-1");
    await env.db.query("UPDATE users SET ai_approved_at = now() WHERE id = $1", [gina.id]);
    expect(await aiEligibility(env.db, gina.id)).toEqual({ kind: "no-ledger" });
    expect((await gina.c.call("GET", "/me/ai-quota")).body).toEqual({ allowed: false, status: "no-ledger", balanceUsd: null });
    expect(await aiEligibility(env.db, "00000000-0000-4000-8000-000000000000")).toEqual({ kind: "account-unavailable", reason: "not-found" });
    const dead = createPool({ ...env.dbConfig, port: 1 }, { max: 1 });
    try {
      const e = await aiEligibility(dead, gina.id);
      expect(e.kind).toBe("error");
      expect((e as { error: { code?: string } }).error.code).toBe("ECONNREFUSED");
    } finally {
      await dead.end();
    }
  });

  it("停用：既有 session 立刻失效，登入回 403 account_disabled；恢復後可登入", async () => {
    expect((await admin.call("POST", `/admin/users/${bob.id}/disable`)).body.user.status).toBe("disabled");
    expect((await bob.c.call("GET", "/me")).status).toBe(401);
    expect((await bob.c.call("GET", "/auth/session")).body).toEqual({ user: null });
    const r = await client().call("POST", "/auth/login", { username: "bob", password: pw("bob-password-123") });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("account_disabled");
    expect((await admin.call("POST", `/admin/users/${(await admin.call("GET", "/me")).body.user.id}/disable`)).status).toBe(409);
    expect((await admin.call("POST", `/admin/users/${bob.id}/enable`)).body.user.status).toBe("active");
    bob = { c: await login("bob", "bob-password-123"), id: bob.id };
  });

  it("停用的帳號用正確密碼登入 → 403 account_disabled（不是 invalid_credentials）", async () => {
    const carol = await register("carol", "carol-password-1");
    await admin.call("POST", `/admin/users/${carol.id}/disable`);
    const r = await client().call("POST", "/auth/login", { username: "carol", password: pw("carol-password-1") });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("account_disabled");
    const wrong = await client().call("POST", "/auth/login", { username: "carol", password: pw("not-carols-password") });
    expect(wrong.body.error.code).toBe("invalid_credentials");
  });

  it("重設密碼：舊 session 失效、舊密碼不能用、新密碼可以", async () => {
    const dave = await register("dave", "dave-password-1");
    const short = await admin.call("POST", `/admin/users/${dave.id}/password`, { newPassword: pw("short") });
    expect(short.status).toBe(400);
    expect(short.body.error.fields[0].path).toBe("newPassword");
    expect((await admin.call("POST", `/admin/users/${dave.id}/password`, { newPassword: pw("dave-new-password") })).status).toBe(204);
    expect((await dave.c.call("GET", "/me")).status).toBe(401);
    expect((await client().call("POST", "/auth/login", { username: "dave", password: "dave-password-1" })).status).toBe(401);
    await login("dave", "dave-new-password");
  });
});

let aliceChartId = "";
describe("命盤", () => {
  it("新增：存輸入、不存盤", async () => {
    const r = await alice.c.call("POST", "/charts", { name: "我的命盤", profile: "taiwan", birth: BIRTH_A });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.chart).toMatchObject({ name: "我的命盤", profile: "taiwan", birth: BIRTH_A });
    aliceChartId = r.body.chart.id;
    const stored = await env.db.query("SELECT birth_input FROM charts WHERE id = $1", [aliceChartId]);
    expect(stored.rows[0].birth_input).toEqual(BIRTH_A);
    const r2 = await alice.c.call("POST", "/charts", { name: "民國年農曆", profile: "taiwan", birth: BIRTH_B });
    expect(r2.status, JSON.stringify(r2.body)).toBe(201);
  });

  it("形狀不對：400，路徑指到欄位", async () => {
    const r = await alice.c.call("POST", "/charts", { name: "", profile: "nope", birth: { ...BIRTH_A, date: { calendar: "solar", month: "7", day: 23 } } });
    expect(r.status).toBe(400);
    expect(r.body.error.fields.map((f: { path: string }) => f.path).sort()).toEqual(["birth.date.month", "name", "profile"]);
  });

  it("形狀對但排不出盤：400，code 是引擎的原因", async () => {
    const r = await alice.c.call("POST", "/charts", { name: "二月三十", profile: "taiwan", birth: { ...BIRTH_A, date: { calendar: "solar", month: 2, day: 30 } } });
    expect(r.status).toBe(400);
    expect(r.body.error.fields).toEqual([expect.objectContaining({ path: "birth.date", code: "invalid-date" })]);
    const minguoUpstream = await alice.c.call("POST", "/charts", { name: "上游口徑不收民國年", profile: "upstream", birth: BIRTH_B });
    expect(minguoUpstream.status).toBe(400);
    expect(minguoUpstream.body.error.fields[0].code).toBe("minguo-not-accepted");
  });

  it("列出、讀取、改名", async () => {
    const list = await alice.c.call("GET", "/charts");
    expect(list.body.charts).toHaveLength(2);
    expect((await alice.c.call("GET", `/charts/${aliceChartId}`)).body.chart.birth).toEqual(BIRTH_A);
    const renamed = await alice.c.call("PATCH", `/charts/${aliceChartId}`, { name: "改過的名字" });
    expect(renamed.body.chart.name).toBe("改過的名字");
  });

  it("存取別人的命盤：404（與不存在相同），而且沒有被改到", async () => {
    const notMine = await bob.c.call("GET", `/charts/${aliceChartId}`);
    const nonexistent = await bob.c.call("GET", `/charts/00000000-0000-4000-8000-000000000000`);
    expect(notMine.status).toBe(404);
    expect(notMine.body).toEqual(nonexistent.body);
    expect((await bob.c.call("PATCH", `/charts/${aliceChartId}`, { name: "搶來的" })).status).toBe(404);
    expect((await bob.c.call("DELETE", `/charts/${aliceChartId}`)).status).toBe(404);
    expect((await bob.c.call("GET", "/charts")).body.charts).toEqual([]);
    expect((await alice.c.call("GET", `/charts/${aliceChartId}`)).body.chart.name).toBe("改過的名字");
  });
});

describe("對話", () => {
  const thinkingText = "對話哨兵-thinking-7f3a：先看命宮主星";
  const userText = "對話哨兵-user-91c2：我的財帛宮如何？";
  const answerText = "對話哨兵-answer-55e0：武曲化祿";
  secrets.conversation.add(thinkingText).add(userText).add(answerText);
  const messages = [
    { role: "user", content: [{ type: "text", text: userText }] },
    {
      role: "assistant",
      content: [
        { type: "thinking", thinking: thinkingText, signature: "sig-AAAA" },
        { type: "tool_use", id: "toolu_1", name: "focus_palace", input: { palace: "財帛宮" } },
      ],
    },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "ok" }] },
    { role: "assistant", content: [{ type: "text", text: answerText }] },
  ] as const;
  let convId = "";

  it("寫入（P3-3 的儲存層）：只能寫在自己的命盤底下", async () => {
    const other = await createConversation(env.db, bob.id, aliceChartId, null);
    expect(other).toEqual({ kind: "chart-not-found" });
    const c = await createConversation(env.db, alice.id, aliceChartId, "財帛");
    expect(c.kind).toBe("created");
    convId = (c as { id: string }).id;
    expect(await appendMessages(env.db, alice.id, convId, messages.slice(0, 2))).toBe(0);
    expect(await appendMessages(env.db, alice.id, convId, messages.slice(2))).toBe(2);
    expect(await appendMessages(env.db, bob.id, convId, messages)).toBeNull();
    const second = await createConversation(env.db, alice.id, aliceChartId, null);
    expect(second.kind).toBe("created");
  });

  it("列出與讀取：訊息原樣（含 thinking 區塊）", async () => {
    const list = await alice.c.call("GET", "/conversations");
    expect(list.body.conversations).toHaveLength(2);
    expect(list.body.conversations.find((c: { id: string }) => c.id === convId)).toMatchObject({ chartId: aliceChartId, title: "財帛", messageCount: 4 });
    const byChart = await alice.c.call("GET", `/conversations?chartId=${aliceChartId}`);
    expect(byChart.body.conversations).toHaveLength(2);
    const badFilter = await alice.c.call("GET", `/conversations?chartId=xyz`);
    expect(badFilter.status).toBe(400);
    expect(badFilter.body.error.fields[0].path).toBe("chartId");
    const one = await alice.c.call("GET", `/conversations/${convId}`);
    expect(one.body.conversation.messages).toEqual(messages);
    // 不是經由 AG-UI 端點建立的對話：threadId 是 null（不是缺席），沒有待答反問
    expect(one.body.conversation.threadId).toBeNull();
    expect(one.body.conversation.pendingInterrupts).toEqual([]);
  });

  it("別人的對話：404", async () => {
    expect((await bob.c.call("GET", `/conversations/${convId}`)).status).toBe(404);
    expect((await bob.c.call("DELETE", `/conversations/${convId}`)).status).toBe(404);
    expect((await bob.c.call("GET", "/conversations")).body.conversations).toEqual([]);
  });

  it("刪除單筆、清空", async () => {
    expect((await alice.c.call("DELETE", `/conversations/${convId}`)).status).toBe(204);
    expect((await alice.c.call("GET", `/conversations/${convId}`)).status).toBe(404);
    const left = await env.db.query("SELECT COUNT(*)::int AS n FROM conversation_messages WHERE conversation_id = $1", [convId]);
    expect(left.rows[0].n).toBe(0);
    expect((await alice.c.call("DELETE", "/conversations")).body).toEqual({ deleted: 1 });
    expect((await alice.c.call("GET", "/conversations")).body.conversations).toEqual([]);
    expect((await alice.c.call("GET", "/charts")).body.charts).toHaveLength(2);
  });

  it("刪除命盤會連帶刪掉它的對話；清空命盤", async () => {
    const c = await createConversation(env.db, alice.id, aliceChartId, null);
    expect(c.kind).toBe("created");
    expect((await alice.c.call("DELETE", `/charts/${aliceChartId}`)).status).toBe(204);
    expect((await alice.c.call("GET", "/conversations")).body.conversations).toEqual([]);
    expect((await alice.c.call("DELETE", "/charts")).body).toEqual({ deleted: 1 });
    expect((await alice.c.call("GET", "/charts")).body.charts).toEqual([]);
  });
});

// ── 刪除帳號：SQL 斷言 ──

/**
 * 逐欄數出指向這個使用者的列數：所有指向 users(id) 的外鍵欄位，加上 public schema 裡所有叫 user_id 的欄位
 * （外鍵被拿掉時欄位就不在第一份清單裡了，只靠外鍵清單會看不到殘留），再加上 users 本身。
 */
async function rowsReferencingUser(userId: string): Promise<{ table: string; column: string; rows: number }[]> {
  const fks = await env.db.query<{ table: string; column: string }>(
    `SELECT c.conrelid::regclass::text AS table, a.attname::text AS column
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
      WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass
     UNION
     SELECT table_name::text, column_name::text FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name = 'user_id'
      ORDER BY 1, 2`,
  );
  expect(fks.rows.length, "掃到的欄位太少，斷言證明不了什麼").toBeGreaterThanOrEqual(7);
  const out = [];
  for (const { table, column } of [{ table: "users", column: "id" }, ...fks.rows]) {
    const r = await env.db.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${table} WHERE ${column} = $1`, [userId]);
    out.push({ table, column, rows: r.rows[0]!.n });
  }
  return out;
}

/** public schema 的每一張表（不含 schema_migrations 與 users 本身）都要有 user_id 直接指向 users(id) 且 ON DELETE CASCADE。 */
async function tablesWithoutCascade(): Promise<{ scanned: string[]; offenders: string[] }> {
  // 豁免：schema_migrations 不含使用者資料；users 是被指向的那張表
  const EXEMPT = new Set(["schema_migrations", "users"]);
  const tables = await env.db.query<{ name: string }>(`SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`);
  const cascade = await env.db.query<{ name: string }>(
    `SELECT c.conrelid::regclass::text AS name
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
      WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass AND c.confdeltype = 'c'
        AND a.attname = 'user_id' AND cardinality(c.conkey) = 1`,
  );
  const ok = new Set(cascade.rows.map((r) => r.name));
  const scanned = tables.rows.map((r) => r.name).filter((n) => !EXEMPT.has(n));
  return { scanned, offenders: scanned.filter((n) => !ok.has(n)) };
}

describe("刪除帳號", () => {
  it("schema 稽核：每張存使用者資料的表都以 user_id 直接連帶刪除", async () => {
    const { scanned, offenders } = await tablesWithoutCascade();
    expect(scanned.length, `只掃到 ${scanned.join("、")}，預期至少 5 張表`).toBeGreaterThanOrEqual(5);
    expect(offenders, `這些表的 user_id 沒有 ON DELETE CASCADE 指向 users：${offenders.join("、")}`).toEqual([]);
  });

  it("刪除後所有資料表都查不到該使用者（含命盤、對話、session、帳本、他當過發放者的紀錄）", async () => {
    // erin：有命盤、對話、兩個 session、發放與扣用；同時是管理員、核可過 frank（測 granted_by／ai_approved_by）
    const cli = await runCli(env.dbConfig, ["create-admin", "erin"], pw("erin-password-1") + "\n");
    expect(cli.code, cli.out).toBe(0);
    const erin = await login("erin", "erin-password-1");
    await login("erin", "erin-password-1");
    const erinId = (await erin.call("GET", "/me")).body.user.id as string;
    const frank = await register("frank", "frank-password-1");
    expect((await erin.call("POST", `/admin/users/${frank.id}/ai-approval`, { grantUsd: "3" })).status).toBe(200);
    expect((await erin.call("POST", `/admin/users/${erinId}/ai-approval`, { grantUsd: "1" })).status).toBe(200);
    await appendUsage(env.db, erinId, "0.25", "call-erin-1");
    const chart = await erin.call("POST", "/charts", { name: "erin 的盤", profile: "upstream", birth: BIRTH_A });
    const conv = await createConversation(env.db, erinId, chart.body.chart.id, null);
    await appendMessages(env.db, erinId, (conv as { id: string }).id, [{ role: "user", content: "hi" }]);

    const before = await rowsReferencingUser(erinId);
    for (const t of ["users", "sessions", "ai_quota_ledger", "charts", "conversations", "conversation_messages"]) {
      expect(before.find((r) => r.table === t && r.rows > 0), `刪除前 ${t} 應該有 erin 的資料，否則這個測試證明不了什麼`).toBeDefined();
    }
    expect(before.find((r) => r.column === "granted_by" && r.rows > 0)).toBeDefined();
    expect(before.find((r) => r.column === "ai_approved_by" && r.rows > 0)).toBeDefined();

    const wrong = await erin.call("DELETE", "/me", { password: pw("not-erins-password") });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.fields[0].path).toBe("password");
    const del = await erin.call("DELETE", "/me", { password: "erin-password-1" });
    const lastError = env.logs().split("\n").filter((l) => l.includes('"level":"error"')).at(-1) ?? "（log 沒有錯誤）";
    expect(del.status, `刪除帳號失敗，API 最後一筆錯誤 log：${lastError.slice(0, 600)}`).toBe(204);

    const after = await rowsReferencingUser(erinId);
    const leftovers = after.filter((r) => r.rows > 0);
    expect(leftovers, `刪除帳號後還查得到 erin 的資料：${leftovers.map((r) => `${r.table}.${r.column}=${r.rows} 列`).join("、")}`).toEqual([]);
    // 別人的資料不受影響：frank 的發放紀錄還在，只是發放者變成 NULL
    const frankLedger = await env.db.query("SELECT amount_usd::text AS a, granted_by FROM ai_quota_ledger WHERE user_id = $1", [frank.id]);
    expect(frankLedger.rows).toEqual([{ a: "3.0000000000", granted_by: null }]);
    expect((await frank.c.call("GET", "/me/ai-quota")).body.status).toBe("allowed");
    expect((await erin.call("GET", "/me")).status).toBe(401);
    expect((await client().call("POST", "/auth/login", { username: "erin", password: "erin-password-1" })).status).toBe(401);
  });

  it("帳本只能新增：UPDATE 與單獨 DELETE 都被資料庫擋下", async () => {
    await expect(env.db.query("UPDATE ai_quota_ledger SET amount_usd = 999 WHERE user_id = $1", [alice.id])).rejects.toMatchObject({ code: "ZQ001" });
    await expect(env.db.query("DELETE FROM ai_quota_ledger WHERE user_id = $1", [alice.id])).rejects.toMatchObject({ code: "ZQ001" });
    await expect(env.db.query("TRUNCATE ai_quota_ledger CASCADE")).rejects.toMatchObject({ code: "ZQ001" });
  });

  it("資料庫的 CHECK 允許值與程式的列舉一致", async () => {
    const r = await env.db.query<{ table: string; def: string }>(
      `SELECT conrelid::regclass::text AS table, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE contype = 'c' AND connamespace = 'public'::regnamespace`,
    );
    const valuesOf = (table: string, column: string): string[] => {
      const def = r.rows.find((x) => x.table === table && new RegExp(`\\(\\(?${column}\\b.*= ANY`).test(x.def))?.def;
      expect(def, `${table}.${column} 找不到 IN (...) 的 CHECK`).toBeDefined();
      return [...def!.matchAll(/'([^']+)'::text/g)].map((m) => m[1]!).sort();
    };
    expect(valuesOf("users", "role")).toEqual([...USER_ROLES].sort());
    expect(valuesOf("users", "status")).toEqual([...USER_STATUSES].sort());
    expect(valuesOf("ai_quota_ledger", "kind")).toEqual([...LEDGER_KINDS].sort());
    expect(valuesOf("charts", "profile")).toEqual(CHART_PROFILES.map((p) => p.id).sort());
  });
});

describe("log", () => {
  it("有 level、模組、request id；錯誤帶 stack", () => {
    const lines = env
      .logs()
      .split("\n")
      .filter((l) => l.startsWith("{"))
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    const requests = lines.filter((l) => l.module === "http" && l.msg === "request");
    expect(requests.length, "log 裡幾乎沒有請求紀錄，掃描證明不了什麼").toBeGreaterThan(80);
    for (const l of lines) {
      expect(["debug", "info", "warn", "error"]).toContain(l.level);
      expect(typeof l.module).toBe("string");
    }
    expect(requests.every((l) => typeof l.requestId === "string")).toBe(true);
    expect(lines.some((l) => l.level === "error" && typeof (l.err as { stack?: unknown } | undefined)?.stack === "string")).toBe(true);
  });

  it("沒有密碼、session token、出生資料、對話內容", () => {
    const text = env.logs();
    expect(secrets.passwords.size).toBeGreaterThan(10);
    expect(secrets.sessionTokens.size).toBeGreaterThan(5);
    const hits: string[] = [];
    for (const p of secrets.passwords) if (text.includes(p)) hits.push(`密碼「${p}」`);
    for (const t of secrets.sessionTokens) {
      if (text.includes(t)) hits.push(`session token ${t.slice(0, 6)}…`);
      const h = createHash("sha256").update(t).digest();
      if (text.includes(h.toString("hex")) || text.includes(h.toString("base64"))) hits.push(`session token 雜湊 ${t.slice(0, 6)}…`);
    }
    for (const b of secrets.birth) if (text.includes(b)) hits.push(`出生資料 ${b.slice(0, 40)}…`);
    // 出生資料的欄位名稱也不該出現（出現就表示有人把整包輸入記下來了，不論值是什麼）
    for (const key of ["\"birth\"", "\"cityId\"", "\"hourBranchIndex\"", "\"isLeapMonth\"", "kaohsiung"]) if (text.includes(key)) hits.push(`出生資料欄位 ${key}`);
    for (const c of secrets.conversation) if (text.includes(c) || text.includes(c.split("：")[0]!)) hits.push(`對話內容「${c}」`);
    expect(hits, `log 裡出現了不該記的內容：\n${hits.join("\n")}`).toEqual([]);
  });
});

// 這份測試的 API 沒有設定閘道（harness 預設清空 LLM_*）：AI 端點要回 503，其他功能照常
describe("AI 端點：閘道沒設定", () => {
  it("合法的請求回 503 ai_unavailable，不開串流", async () => {
    const { c } = await register("no-gateway-user", "no-gateway-password-1");
    const r = await c.call("POST", "/agent/run", { threadId: "t-1", runId: "r-1", state: {}, messages: [{ id: "u1", role: "user", content: "你好" }], tools: [], context: [], forwardedProps: {} });
    expect(r.status).toBe(503);
    expect(r.headers.get("content-type")).toMatch(/application\/json/);
    expect(r.body.error.code).toBe("ai_unavailable");
    expect(env.logs()).toContain("AI 閘道沒有設定");
  });
});
