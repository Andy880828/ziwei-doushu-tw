// P2-4 的獨立入口（不經 cli.ts）：
//   node --import tsx src/sources/main.ts import            匯入倪師原話、康奈爾筆記、古籍（含維基文庫比對）→ kg.ext_sources／source_units／classics_checks
//   node --import tsx src/sources/main.ts draft [--limit N] 經 LiteLLM 起草 mixed 行的去倪師版本 → data/derived/sources/*.jsonl
//   node --import tsx src/sources/main.ts load-drafts       草稿寫進 kg.nc_free_variants（review_status 一律 pending）
//   node --import tsx src/sources/main.ts verify            驗證（全部斷言，任一不過 exit 1）
// 草稿的模型別名放環境變數 NC_FREE_DRAFT_MODEL。
import { connect } from "../db.ts";
import { describeError, log } from "../log.ts";
import { runDrafts } from "./draft.ts";
import { runImport, runLoadDrafts } from "./import.ts";
import { runVerify } from "./verify.ts";

const [cmd, ...rest] = process.argv.slice(2);

function flag(name: string): string | null {
  const i = rest.indexOf(name);
  return i >= 0 ? (rest[i + 1] ?? null) : null;
}

async function main(): Promise<number> {
  const c = await connect(`ziwei-sources-${cmd ?? "none"}`);
  try {
    switch (cmd) {
      case "import":
        return await runImport(c, { refreshWikisource: rest.includes("--refresh-wikisource") });
      case "draft": {
        const lim = flag("--limit");
        return await runDrafts(c, { limit: lim === null ? null : Number(lim) });
      }
      case "load-drafts":
        return await runLoadDrafts(c);
      case "verify":
        return await runVerify(c);
      default:
        log("ERROR", "sources", `不認得的指令：${cmd ?? "（空）"}；可用 import／draft／load-drafts／verify`);
        return 2;
    }
  } finally {
    await c.end();
  }
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    log("ERROR", "sources", describeError(e));
    process.exit(1);
  },
);
