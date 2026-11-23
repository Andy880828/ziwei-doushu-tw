// 密碼雜湊：argon2id（@node-rs/argon2）。不用 bcrypt：它會把超過 72 bytes 的部分無聲截斷。
// 參數用 OWASP 對 argon2id 的建議值之一（m=19 MiB, t=2, p=1）。
//
// 密碼規則：至少 10 個字元（以 Unicode 字元計）；上限 1024 bytes（UTF-8），只為了擋掉拿超長字串消耗 CPU 的請求。
// 不做字元種類規定。
import { hash, verify, type Algorithm } from "@node-rs/argon2";

export const PASSWORD_MIN_CHARS = 10;
export const PASSWORD_MAX_BYTES = 1024;

// Algorithm 是 ambient const enum，verbatimModuleSyntax 下不能取值；2 ＝ Algorithm.Argon2id（見套件的 index.d.ts）
const OPTIONS = { algorithm: 2 as Algorithm.Argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  return verify(passwordHash, password);
}

// 帳號不存在時也跑一次驗證，讓「帳號不存在」與「密碼錯」花的時間相近，不從回應時間洩漏帳號是否存在。
let dummyHash: Promise<string> | undefined;
export async function verifyAgainstDummy(password: string): Promise<void> {
  dummyHash ??= hash("dummy-password-for-timing", OPTIONS);
  await verify(await dummyHash, password);
}
