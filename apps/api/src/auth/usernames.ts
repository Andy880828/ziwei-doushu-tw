// 使用者名稱規則（決定於 P3-1）：
// - 長度 3–32 個字元。
// - 只允許 ASCII 英文字母、數字、底線、連字號、句點，而且第一個字元必須是英文字母或數字。
//   不開放中文與其他 Unicode：外觀相同的字（全形／半形、相容字元、不同語系的同形字）會讓兩個人看起來同名，
//   正規化規則一多就容易漏；帳號名稱只用來登入，顯示名稱日後需要時另開欄位。
// - 大小寫不同視為同一個名稱：比對與唯一性都用轉小寫後的 username_key；username 保留使用者輸入的原樣顯示。
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 32;
export const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/** 比對用的鍵。只對已通過規則檢查的名稱呼叫（ASCII，轉小寫不會改變長度）。 */
export function usernameKey(username: string): string {
  return username.toLowerCase();
}
