// 維運指令。
//   migrate                       套用尚未套用的 migration
//   create-admin <使用者名稱>      建立管理員帳號；密碼從 stdin 讀第一行（例：Get-Content pw.txt | pnpm admin:create alice）
//                                 第一個管理員只能這樣建立，API 沒有升級成管理員的途徑。
import { readFileSync } from "node:fs";
import { insertUser } from "./accounts/users.repo.ts";
import { hashPassword, PASSWORD_MAX_BYTES, PASSWORD_MIN_CHARS } from "./auth/passwords.ts";
import { USERNAME_MAX, USERNAME_MIN, USERNAME_PATTERN, usernameKey } from "./auth/usernames.ts";
import { loadRootEnv, readDbConfig } from "./config.ts";
import { migrate } from "./db/migrate.ts";
import { createPool, pgErrorCode } from "./db/pool.ts";
import { Logger } from "./logging/logger.ts";

loadRootEnv();
const log = new Logger("cli");
const [cmd, ...args] = process.argv.slice(2);

async function main(): Promise<number> {
  if (cmd !== "migrate" && cmd !== "create-admin") {
    process.stderr.write("用法：cli.ts migrate | cli.ts create-admin <使用者名稱>（密碼由 stdin 提供）\n");
    return 2;
  }
  const db = createPool(readDbConfig(), { max: 2, applicationName: "ziwei-cli" });
  try {
    if (cmd === "migrate") {
      const applied = await migrate(db);
      log.info(applied.length === 0 ? "沒有需要套用的 migration" : "migration 已套用", { applied: applied.join(",") || null });
      return 0;
    }
    const username = args[0] ?? "";
    if (username.length < USERNAME_MIN || username.length > USERNAME_MAX || !USERNAME_PATTERN.test(username)) {
      process.stderr.write(`使用者名稱不合規則（${USERNAME_MIN}–${USERNAME_MAX} 個英數字、底線、連字號、句點，以英數字開頭）\n`);
      return 2;
    }
    const password = readFileSync(0, "utf8").split(/\r?\n/)[0] ?? "";
    if ([...password].length < PASSWORD_MIN_CHARS || Buffer.byteLength(password) > PASSWORD_MAX_BYTES) {
      process.stderr.write(`密碼要從 stdin 提供，至少 ${PASSWORD_MIN_CHARS} 個字元、不超過 ${PASSWORD_MAX_BYTES} bytes\n`);
      return 2;
    }
    try {
      const u = await insertUser(db, { username, usernameKey: usernameKey(username), passwordHash: await hashPassword(password), role: "admin" });
      log.info("管理員已建立", { userId: u.id });
      return 0;
    } catch (err) {
      if (pgErrorCode(err) === "23505") {
        process.stderr.write("這個使用者名稱已經存在（不分大小寫）\n");
        return 1;
      }
      throw err;
    }
  } finally {
    await db.end();
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    log.error(`${cmd} 失敗`, err);
    process.exit(1);
  },
);
