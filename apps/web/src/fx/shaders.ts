// fx 的三支 GLSL ES 3.0 shader（P6-W8）。只在延遲載入的 fx chunk 裡。
// 顏色一律由 engine 從主題變數讀出來當 uniform 傳進來，這裡沒有任何色碼。
//
// 共用的頂點 shader：一個 0..1 的單位方形，以 origin＋兩個軸向量放到盤面上（CSS px），
// 所以宮格的矩形、斜的線段都用同一支。

export const QUAD_VS = `#version 300 es
layout(location = 0) in vec2 a;
uniform vec2 u_res;
uniform vec2 u_origin;
uniform vec2 u_ax;
uniform vec2 u_ay;
out vec2 v_uv;
void main() {
  v_uv = a;
  vec2 p = u_origin + a.x * u_ax + a.y * u_ay;
  vec2 c = p / u_res * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}`;

/** 值雜訊與 fbm。週期版（P > 0）讓紙紋貼圖可以無縫鋪排 */
const NOISE = `
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
vec2 wrap(vec2 i, float P) { return P > 0.0 ? mod(i, P) : i; }
float vnoise(vec2 p, float P, float seed) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(wrap(i, P) + seed);
  float b = hash(wrap(i + vec2(1.0, 0.0), P) + seed);
  float c = hash(wrap(i + vec2(0.0, 1.0), P) + seed);
  float d = hash(wrap(i + vec2(1.0, 1.0), P) + seed);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p, float seed) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p, 0.0, seed);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return s;
}`;

/**
 * ① 宣紙（P7-W5）：一張可無縫鋪排的「遮罩」貼圖，只畫一次。輸出是亮度（白＝有纖維），不是顏色：
 * 墨色與濃度都在 CSS（base.css 的 .site::before／.board::before），所以亮暗共用同一張、換主題不必重畫。
 *
 * 四層，全部以貼圖邊長為週期（格數是整數），鋪排看不出接縫：
 *   雲龍纖維：稀疏、很長（約 60–200 px）、帶弧度，沿長度忽濃忽淡，芯外有一圈沉在紙裡的柔邊；
 *   短纖維：密、短、細，跟著厚薄走（厚的地方多）；
 *   紙料細點：零星的小黑點；
 *   厚薄不均：低頻的雲狀濃淡（約 100–250 px 一片）。
 * 數值 0..1，峰值（雲龍纖維的芯）約 1：CSS 的濃度常數就是紙面最暗處的墨 alpha，對比守門照這個算。
 *
 * 能力閘門不成立時的靜態後備（public/paper-grain.webp）就是這支 shader 以同一組參數預先畫好的：
 * 改了這裡要跑 `pnpm --filter @ziwei/web fx:paper-tile` 重產（scripts/gen-paper-tile.mjs），
 * 它也會更新下面的 PAPER_TILE_SOURCE_SHA256；fx-gate.test.ts 比對兩者，忘了重產會紅。
 */
export const PAPER_FS = `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform float u_tile;
out vec4 o;
${NOISE}
vec2 hash2(vec2 c, float P, float s) { c = wrap(c, P); return vec2(hash(c + s), hash(c + s + 19.19)); }
float pnoise(vec2 uv, float P, float s) { return vnoise(uv * P, P, s); }
// 線的覆蓋率：寬度不到一個像素時畫成一個像素寬、濃度按比例打折（細纖維不會整根消失或鋸齒）
float cover(float d, float w, float pix) {
  float half_ = 0.5 * max(w, pix);
  return (1.0 - smoothstep(half_ - 0.5 * pix, half_ + 0.5 * pix, d)) * min(w / pix, 1.0);
}
// 一層纖維：每邊 P 格，每格最多一根（keep 機率），看鄰近 (2R+1)² 格。長度、寬度以 CSS px 計
float fibers(vec2 uv, float P, int R, float keep, vec2 lenPx, vec2 widthPx, float curl, float soft, float s, float pix) {
  float cell = u_tile / P;
  vec2 p = uv * P;
  vec2 ip = floor(p);
  float m = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      if (abs(x) > R || abs(y) > R) continue;
      vec2 c = ip + vec2(float(x), float(y));
      vec2 h = hash2(c, P, s);
      vec2 g = hash2(c + 31.7, P, s);
      vec2 k = hash2(c + 63.1, P, s);
      if (k.x > keep) continue;
      vec2 dir = vec2(cos(g.x * 6.2831), sin(g.x * 6.2831));
      vec2 nrm = vec2(-dir.y, dir.x);
      float L = 0.5 * mix(lenPx.x, lenPx.y, g.y);
      vec2 q = (p - (c + h)) * cell;
      float t = clamp(dot(q, dir), -L, L);
      float tn = t / L;
      // 弧度：整根一道弧（雲龍紋的捲）加一點細波
      float bend = curl * L * (tn * tn - 0.33) * (k.y - 0.5) * 2.0 + 0.6 * sin(tn * 5.0 + h.x * 6.2831);
      float d = abs(dot(q, nrm) - bend);
      d = max(d, abs(dot(q, dir)) - L);
      float w = mix(widthPx.x, widthPx.y, h.y) * (1.0 - 0.6 * tn * tn);
      // 沿長度忽濃忽淡：纖維有一段一段沉進紙裡
      float along = smoothstep(0.15, 0.6, vnoise(vec2(t / 9.0 + h.x * 40.0, k.y * 17.0), 0.0, s));
      float ends = 1.0 - smoothstep(0.75, 1.0, abs(tn));
      float core = cover(d, w, pix);
      float halo = soft * (1.0 - smoothstep(0.0, 2.5 + w, d));
      m = max(m, max(core, halo) * (0.45 + 0.55 * along) * ends * (0.6 + 0.4 * h.x));
    }
  }
  return m;
}
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  float pix = u_tile / u_res.x;
  float form = 0.5 * pnoise(uv, 3.0, 4.2) + 0.3 * pnoise(uv, 5.0, 9.4) + 0.2 * pnoise(uv, 9.0, 2.7);
  float thick = smoothstep(0.3, 0.75, form);
  float longF = fibers(uv, 8.0, 2, 0.55, vec2(60.0, 200.0), vec2(0.7, 1.4), 0.35, 0.22, 3.1, pix);
  float midF = fibers(uv + 0.37, 32.0, 1, 0.7, vec2(12.0, 30.0), vec2(0.45, 0.8), 0.2, 0.0, 7.7, pix) * 0.45;
  float fineF = fibers(uv + 0.71, 64.0, 1, 0.8, vec2(5.0, 12.0), vec2(0.35, 0.55), 0.1, 0.0, 5.3, pix) * 0.3 * (0.3 + thick);
  float speck = smoothstep(0.86, 0.97, pnoise(uv, u_tile / 2.0, 1.3)) * 0.5 * smoothstep(0.4, 0.9, pnoise(uv, 16.0, 8.8));
  float cloud = thick * 0.28;
  float a = 1.0 - (1.0 - longF) * (1.0 - midF) * (1.0 - fineF) * (1.0 - speck) * (1.0 - cloud);
  o = vec4(vec3(clamp(a, 0.0, 1.0)), 1.0);
}`;

/** 產生 public/paper-grain.webp 時 PAPER_FS 的 sha256。由 fx:paper-tile 寫回，不要手改 */
export const PAPER_TILE_SOURCE_SHA256 = 'c33e3a5f62822e076e718095470a63bb5dcaf1603bdd87c14bd76dbb77ad8363';

/**
 * ② 花青暈開：在一個宮格內，從宮中心（偏左上一點，跟 SVG 的暈染同一個中心）以不規則的前緣化開。
 * u_spread 0→1 是擴散；前緣內側有一圈水漬（濕時較深）；裡面是顏料的沉澱顆粒。
 * u_wet 是乾濕（1＝新落）；u_pointer.z 是游標或觸控帶來的極輕漣漪強度。SVG 的漸層仍在底下，這裡只加紋理。
 */
export const WASH_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform vec2 u_size;
uniform float u_spread;
uniform float u_wet;
uniform float u_seed;
uniform float u_time;
uniform vec3 u_pointer;
uniform vec4 u_color;
// 前緣的潮線（墨乾時在邊緣積成的一圈）濃度倍數：花青暈染 1；安星落墨 0——一行字那麼小的一滴，潮線會讀成硬邊的圓圈（P7-W11c）
uniform float u_tide;
out vec4 o;
${NOISE}
void main() {
  vec2 px = v_uv * u_size;
  vec2 d = (px - vec2(0.46, 0.52) * u_size) / (0.5 * u_size);
  float r = length(d);
  vec2 dir = r > 0.0001 ? d / r : vec2(1.0, 0.0);
  // 前緣：大尺度的起伏小、細尺度的毛邊（宣紙纖維把墨吸出去的那種）多
  float wob = fbm(dir * 1.3 + u_seed, u_seed) - 0.5;
  float fringe = fbm(px / 7.0 + u_seed * 3.0, u_seed) - 0.5;
  float R = mix(0.05, 0.8, u_spread);
  float rr = r + wob * 0.22 + fringe * 0.09;
  float inside = smoothstep(R, R - 0.1, rr);
  float tide = exp(-pow((rr - R + 0.025) / 0.03, 2.0)) * smoothstep(0.05, 0.3, R);
  float gran = fbm(px / 2.2 + u_seed * 7.0, u_seed + 2.0);
  float dens = inside * (0.02 + 0.07 * smoothstep(0.45, 0.8, gran));
  float ripple = 0.0;
  if (u_pointer.z > 0.001) {
    float dp = length(px - u_pointer.xy);
    ripple = u_pointer.z * inside * exp(-dp / 28.0) * (0.5 + 0.5 * sin(dp * 0.42 - u_time * 7.0));
  }
  float a = dens * (0.7 + 0.5 * u_wet) + tide * (0.05 + 0.12 * u_wet) * u_tide + ripple * 0.08 * u_wet;
  vec2 e = min(px, u_size - px);
  a *= smoothstep(0.0, 8.0, min(e.x, e.y));
  a = clamp(a, 0.0, 0.35) * u_color.a;
  o = vec4(u_color.rgb * a, a);
}`;

/**
 * ③ 乾筆：沿一條線段（三方四正、四化線）畫出飛白。u_progress 0→1 是筆鋒走到哪裡。
 * 線芯裡露出紙色的長條空隙（飛白，越到線尾越乾越多），線芯外有零星的筆毛。筆鋒附近墨較濃（濕）。
 * 墨色是那條 SVG 線自己的顏色；紙色是主題的紙。
 */
export const BRUSH_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform float u_len;
uniform float u_band;
uniform float u_pad;
uniform float u_core;
uniform float u_progress;
uniform float u_seed;
uniform float u_inkA;
uniform vec4 u_ink;
uniform vec4 u_paper;
out vec4 o;
${NOISE}
void main() {
  float u = v_uv.x * (u_len + 2.0 * u_pad) - u_pad;
  float v = (v_uv.y - 0.5) * u_band;
  float head = u_progress * u_len;
  if (u > head + 1.0) discard;
  float t = clamp(u / max(u_len, 1.0), 0.0, 1.0);
  float av = abs(v);
  float core = u_core * 0.5;
  float inCore = 1.0 - smoothstep(core - 0.5, core + 0.5, av);
  // 飛白：線芯裡沿著筆走的方向斷斷續續露出紙色，起筆濕、收筆乾（越到線尾空隙越多）
  // 線只有 2–3 px 寬：空隙要整段橫切線芯（沿線方向斷開），只在線寬方向略有差異；
  // 若空隙是沿線的細縱紋，細線會被挖成中空的兩條邊（實測過）
  // 兩個尺度疊起來、空隙只淡化不全白：單一尺度的整段斷開看起來像規則的虛線（虛線在盤上是對宮的語義）
  float streak = 0.6 * vnoise(vec2(u * 0.11 + u_seed * 5.0, v * 0.35), 0.0, u_seed + 1.0) + 0.4 * vnoise(vec2(u * 0.37, v * 0.9 + u_seed), 0.0, u_seed + 4.0);
  float dry = 0.12 + 0.36 * smoothstep(0.05, 1.0, t);
  float gap = inCore * smoothstep(dry + 0.06, dry - 0.06, streak);
  // 筆毛：線芯外零星的短毛，只在少數幾排、斷續出現
  float row = vnoise(vec2(v * 1.3 + u_seed * 13.0, u * 0.02), 0.0, u_seed);
  float run = vnoise(vec2(v * 0.5 + u_seed, u * 0.3), 0.0, u_seed + 3.0);
  float hair = (1.0 - inCore) * (1.0 - smoothstep(core, core + 2.2, av)) * smoothstep(0.85, 0.95, row) * smoothstep(0.65, 0.8, run);
  float wetHead = u_progress < 1.0 ? inCore * exp(-max(head - u, 0.0) / 9.0) * 0.6 : 0.0;
  float ends = smoothstep(-2.0, 3.0, u) * smoothstep(u_len + 2.0, u_len - 3.0, u);
  float inkA = clamp((hair + wetHead) * u_inkA, 0.0, 1.0) * ends;
  float paperA = clamp(gap * 0.6, 0.0, 1.0) * ends;
  vec3 rgb = u_paper.rgb * paperA + u_ink.rgb * inkA * (1.0 - paperA);
  o = vec4(rgb, paperA + inkA * (1.0 - paperA));
}`;

/**
 * ④ 掃過（P7-W8）：換時間層時，一筆淡墨從舊命宮的中心掃到新命宮的中心，讓人看出「命宮移到哪裡」。
 * 沒有 SVG 線墊底（不像 ③），所以這支自己畫墨：筆鋒在 u_progress 的位置，後面拖一條越來越淡、越來越細的尾巴，
 * 邊緣以雜訊打毛。u_fade 1→0 是整筆收掉（掃完就消失，靜止時不留東西）。顏色由 engine 依誰動的傳進來。
 */
export const SWEEP_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform float u_len;
uniform float u_band;
uniform float u_pad;
uniform float u_progress;
uniform float u_fade;
uniform float u_seed;
uniform vec4 u_color;
out vec4 o;
${NOISE}
void main() {
  float u = v_uv.x * (u_len + 2.0 * u_pad) - u_pad;
  float v = (v_uv.y - 0.5) * u_band;
  float head = u_progress * u_len;
  if (u > head + 2.0) discard;
  float behind = max(head - u, 0.0);
  float tail = exp(-behind / (0.3 * u_len + 1.0));
  float w = mix(1.5, 6.0, tail);
  float edge = (vnoise(vec2(u * 0.15 + u_seed, v * 0.6), 0.0, u_seed) - 0.5) * 2.0;
  float body = 1.0 - smoothstep(0.5 * w - 0.8, 0.5 * w + 0.8, abs(v) + edge);
  float grain = 0.65 + 0.35 * vnoise(vec2(u * 0.35, v * 0.9 + u_seed * 3.0), 0.0, u_seed + 2.0);
  float ends = smoothstep(-2.0, 4.0, u) * smoothstep(head + 2.0, head - 1.0, u);
  float a = clamp(body * tail * grain * ends * 0.5 * u_fade, 0.0, 1.0) * u_color.a;
  o = vec4(u_color.rgb * a, a);
}`;
