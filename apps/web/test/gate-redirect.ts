// 閘門（Cloudflare Access）轉址的測試替身。

/** fetch 在 redirect: 'manual' 遇到轉址時的回應：type 是 opaqueredirect、status 0（Response 建構子造不出來，用 defineProperty） */
export function opaqueRedirect(): Response {
  const res = new Response(null, {status: 200});
  Object.defineProperty(res, 'type', {value: 'opaqueredirect'});
  Object.defineProperty(res, 'status', {value: 0});
  return res;
}
