// fx 層本體（P6-W8）：延遲載入的 chunk，只有能力閘門（gate.ts）成立時才會被下載。
//
// 「語義在 SVG，裝飾在 shader」：這裡畫的東西都疊在 BoardOverlay 的 SVG 上當紋理，SVG 與宮格文字照舊；
// 畫布拆掉（context lost、使用者中途開了減少動態效果）畫面就是 W5 的靜態版，不缺任何資訊。
//
// 「畫完就停」：只有在有東西在動（暈開、乾掉、筆鋒、漣漪）時才排 requestAnimationFrame；
// 分頁隱藏或畫布捲出視窗時不排；靜止時畫布保留最後一張（preserveDrawingBuffer），不重畫。
import type {BranchId, SihuaId} from '@ziwei/domain';
import {exposedBoards, onBoardsChange, revealSkippedAt} from './bus';
import type {FxBoardSnapshot, FxRect} from './bus';
import {BRUSH_FS, PAPER_FS, QUAD_VS, SWEEP_FS, WASH_FS} from './shaders';
import {TID, tid} from '../testids';

type RGBA = readonly [number, number, number, number];

const DPR_MAX = 2;
/** 乾筆帶寬（線兩側各留給筆毛的範圍，px）與各種線的筆毛濃度（相對線色）。三方四正的 SVG 線本身是淡墨、又有濾鏡打毛，筆毛壓到很淡，否則兩側會像多了兩條邊線 */
const BRUSH_BAND = 12;
const BRUSH_INK = {sanfang: 0.15, sihua: 0.6} as const;
/** 乾掉、漣漪消退的時間相對 --duration-slow 的倍數 */
const DRY_K = 1.2;
const RIPPLE_K = 0.9;
/** 游標離濕墨的宮格多近就有反應（px） */
const RIPPLE_REACH = 24;
/** 掃過（換時間層）的帶寬（px）與走完的時間相對 --duration-slow 的倍數 */
const SWEEP_BAND = 16;
const SWEEP_K = 1;
/** 一次性的暈墨（AI 換聚焦）與掃過，畫完之後收掉的時間相對 --duration-slow 的倍數；整段在 2 秒內停（閒置 rAF 0） */
const FADE_K = 0.8;
/**
 * 安星落墨（P7-W10）：星名淡入的同一個位置、同一個延遲，在字底下落一滴淡墨（暈開 --duration-medium，再用一個 medium 收掉；
 * 收得比其他效果快，安星整段才壓得進 5 秒）。
 * 暈開 shader 的濃度是給整格花青調的（上限 0.35、顆粒只有 2–9%），一行字那麼小的一滴要乘上這個倍數才看得出來。
 * P7-W11c：落墨不畫潮線（u_tide 0，潮線在小滴上是一圈硬邊，像肥皂泡），只剩柔邊的暈，倍數從 1.3 提到 2.2 補回濃度。
 */
const DROP_INK = 2.2;
/** 跳過動畫之後這麼久以內放出來的星不落墨（同一批 commit 的 MutationObserver 回呼一定在這之內） */
const SKIP_WINDOW_MS = 250;

// ---------- 主題 → 顏色與時間 ----------

let colorCtx: CanvasRenderingContext2D | null = null;

/** 任何 CSS 顏色字串 → 0..1 的 RGBA（經 2D canvas 正規化，oklch、color()、rgba 都吃） */
function parseColor(css: string): RGBA {
  colorCtx ??= document.createElement('canvas').getContext('2d', {willReadFrequently: true});
  if (!colorCtx) return [0, 0, 0, 0];
  colorCtx.clearRect(0, 0, 1, 1);
  colorCtx.fillStyle = css;
  colorCtx.fillRect(0, 0, 1, 1);
  const d = colorCtx.getImageData(0, 0, 1, 1).data;
  return [d[0]! / 255, d[1]! / 255, d[2]! / 255, d[3]! / 255];
}

/** 在 host 底下解析一個 CSS 顏色運算式（主題變數用 light-dark()，要在實際的配色環境裡才解得出來） */
function themeColor(host: Element, expr: string): RGBA {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  probe.style.color = expr;
  host.appendChild(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  return parseColor(c);
}

function durationMs(host: Element, name: string, fallback: number): number {
  const raw = getComputedStyle(host).getPropertyValue(name).trim();
  const m = /^([\d.]+)(ms|s)$/.exec(raw);
  if (!m) return fallback;
  return m[2] === 's' ? Number(m[1]) * 1000 : Number(m[1]);
}

function lengthPx(host: Element, name: string): number {
  const raw = getComputedStyle(host).getPropertyValue(name).trim();
  const m = /^([\d.]+)(rem|px)$/.exec(raw);
  if (!m) return 0;
  return m[2] === 'rem' ? Number(m[1]) * parseFloat(getComputedStyle(document.documentElement).fontSize) : Number(m[1]);
}

const easeOut = (t: number) => 1 - (1 - t) ** 3;
const clamp01 = (t: number) => Math.min(Math.max(t, 0), 1);
const dpr = () => Math.min(window.devicePixelRatio || 1, DPR_MAX);

// ---------- WebGL 小工具 ----------

interface Program {
  prog: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

function compile(gl: WebGL2RenderingContext, fs: string, uniforms: readonly string[]): Program {
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`fx：shader 編譯失敗：${gl.getShaderInfoLog(s) ?? '（沒有訊息）'}`);
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, make(gl.VERTEX_SHADER, QUAD_VS));
  gl.attachShader(prog, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`fx：shader 連結失敗：${gl.getProgramInfoLog(prog) ?? '（沒有訊息）'}`);
  const u: Program['u'] = {};
  for (const name of ['u_res', 'u_origin', 'u_ax', 'u_ay', ...uniforms]) u[name] = gl.getUniformLocation(prog, name);
  return {prog, u};
}

/** 單位方形（TRIANGLE_STRIP 四個頂點），location 0 */
function unitQuad(gl: WebGL2RenderingContext): void {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
}

function loseContext(gl: WebGL2RenderingContext): void {
  gl.getExtension('WEBGL_lose_context')?.loseContext();
}

// ---------- ① 紙紋：畫一次成遮罩貼圖就停 ----------

class PaperGrain {
  private url: string | null = null;
  private generation = 0;

  /**
   * 以裝置像素畫一張遮罩貼圖，換掉 CSS 的靜態後備（public/paper-grain.webp，1 倍像素）：高 DPR 下纖維更利。
   * 貼圖只有亮度、與主題無關（墨色與濃度在 CSS），所以換主題不必重畫。畫完 context 立刻釋放。
   */
  render(): void {
    const gen = ++this.generation;
    const root = document.documentElement;
    // 邊長只有一個決定點（--paper-grain-size）；讀不到就不畫，留著靜態後備
    const tile = lengthPx(root, '--paper-grain-size');
    const size = Math.round(tile * dpr());
    // 1 倍像素的螢幕上，靜態後備就是同一支 shader 以同一組參數畫好的同尺寸貼圖，重畫一次沒有差別
    if (tile <= 0 || size <= tile) return;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const gl = canvas.getContext('webgl2', {premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false});
    if (!gl) return;
    try {
      const p = compile(gl, PAPER_FS, ['u_tile']);
      unitQuad(gl);
      gl.viewport(0, 0, size, size);
      gl.useProgram(p.prog);
      gl.uniform2f(p.u.u_res!, size, size);
      gl.uniform2f(p.u.u_origin!, 0, 0);
      gl.uniform2f(p.u.u_ax!, size, 0);
      gl.uniform2f(p.u.u_ay!, 0, size);
      gl.uniform1f(p.u.u_tile!, tile);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } catch (err) {
      console.warn('fx：紙紋貼圖畫不出來，維持靜態後備的紙紋', err);
      loseContext(gl);
      return;
    }
    canvas.toBlob((blob) => {
      loseContext(gl);
      if (!blob || gen !== this.generation) return;
      this.url = URL.createObjectURL(blob);
      root.style.setProperty('--fx-paper-grain', `url("${this.url}")`);
      root.setAttribute('data-fx-paper', '');
    });
  }

  dispose(): void {
    this.generation++;
    const root = document.documentElement;
    root.removeAttribute('data-fx-paper');
    root.style.removeProperty('--fx-paper-grain');
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
  }
}

// ---------- ② 花青暈開＋③ 乾筆：每張盤一張畫布 ----------

interface Wash {
  branch: BranchId;
  seed: number;
  /** 暈開經過的時間（ms）；Infinity＝已定住 */
  age: number;
  wet: number;
  fresh: boolean;
}

interface Stroke {
  kind: 'sanfang' | 'sihua';
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  core: number;
  ink: RGBA;
  delay: number;
  age: number;
  seed: number;
}

/**
 * 一次性的動作（P7-W8）：AI 換了聚焦（focus，在那一格暈一次花青）或換了時間層（sweep，從舊命宮掃到新命宮）。
 * 畫完就收掉、從 Map 移除，靜止時不留東西；留下來的「AI 在看哪裡」是 SVG 的花青外框（BoardOverlay）。
 */
type Transient =
  | {kind: 'focus'; branch: BranchId; seed: number; age: number}
  | {kind: 'sweep'; from: BranchId; to: BranchId; ink: RGBA; seed: number; age: number}
  /** 安星落墨：rect 是那顆星（或宮名、借星標）相對命盤的位置；delay 是它 CSS 淡入的 transition-delay */
  | {kind: 'drop'; rect: FxRect; delay: number; seed: number; age: number};

/** 一個元素算出來的 transition-delay（只取第一個值，單位 ms） */
function transitionDelayMs(el: Element): number {
  const raw = getComputedStyle(el).transitionDelay.split(',')[0]?.trim() ?? '';
  const m = /^(-?[\d.]+)(ms|s)$/.exec(raw);
  if (!m) return 0;
  return Math.max(0, m[2] === 's' ? Number(m[1]) * 1000 : Number(m[1]));
}

interface Pointer {
  x: number;
  y: number;
  strength: number;
}

function seedOf(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 37;
}

function cellAt(cells: FxBoardSnapshot['cells'], x: number, y: number, reach = 0): BranchId | null {
  for (const [b, r] of Object.entries(cells) as [BranchId, FxRect][]) {
    if (x >= r.x - reach && x <= r.x + r.w + reach && y >= r.y - reach && y <= r.y + r.h + reach) return b;
  }
  return null;
}

const num = (el: Element, attr: string) => Number(el.getAttribute(attr) ?? 'NaN');
const cssNum = (el: SVGElement, name: string) => parseFloat(el.style.getPropertyValue(name));

class BoardFx {
  private readonly canvas = document.createElement('canvas');
  private readonly gl: WebGL2RenderingContext;
  private readonly wash: Program;
  private readonly brush: Program;
  private readonly washes = new Map<BranchId, Wash>();
  private readonly strokes = new Map<string, Stroke>();
  private readonly transients = new Map<string, Transient>();
  private readonly sweep: Program;
  private readonly pointer: Pointer = {x: 0, y: 0, strength: 0};
  private readonly io: IntersectionObserver | null = null;
  private snapshot: FxBoardSnapshot;
  private readonly revealMo: MutationObserver;
  private dropSeq = 0;
  private colors = {huaqing: [0, 0, 0, 0] as RGBA, paper: [0, 0, 0, 0] as RGBA, ink: [0, 0, 0, 0] as RGBA, drop: [0, 0, 0, 0] as RGBA};
  private timing = {slow: 700, medium: 300, fast: 125};
  private size = {w: 0, h: 0, dpr: 1};
  private raf = 0;
  private last = 0;
  private clock = 0;
  private onScreen = true;
  private dead = false;

  constructor(
    private readonly svg: SVGSVGElement,
    snapshot: FxBoardSnapshot,
    /** false：fx 載入時這張盤已經在畫面上了，既有的註記與線直接畫成定住的樣子，不重演一次 */
    animateExisting: boolean,
    private readonly onDead: () => void,
  ) {
    this.snapshot = snapshot;
    const gl = this.canvas.getContext('webgl2', {premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: true});
    if (!gl) throw new Error('fx：命盤畫布取不到 WebGL2 context');
    this.gl = gl;
    this.wash = compile(gl, WASH_FS, ['u_size', 'u_spread', 'u_wet', 'u_seed', 'u_time', 'u_pointer', 'u_color', 'u_tide']);
    this.brush = compile(gl, BRUSH_FS, ['u_len', 'u_band', 'u_pad', 'u_core', 'u_progress', 'u_seed', 'u_inkA', 'u_ink', 'u_paper']);
    this.sweep = compile(gl, SWEEP_FS, ['u_len', 'u_band', 'u_pad', 'u_progress', 'u_fade', 'u_seed', 'u_color']);
    unitQuad(gl);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    this.canvas.className = 'fx-board';
    this.canvas.setAttribute('aria-hidden', 'true');
    // e2e 與量測用的掛鉤（不是 testid：testids.ts 是別的包的檔案，畫布也不是給使用者操作的元素）
    this.canvas.dataset.fx = 'board';
    // 疊在 SVG 註記層的正上方、宮格文字的底下（同一個 z-index，DOM 順序在 SVG 之後）
    svg.after(this.canvas);

    this.canvas.addEventListener('webglcontextlost', this.lost);
    document.addEventListener('visibilitychange', this.kick);
    const grid = svg.parentElement!;
    grid.addEventListener('pointermove', this.move, {passive: true});
    grid.addEventListener('pointerdown', this.move, {passive: true});
    if (typeof IntersectionObserver === 'function') {
      this.io = new IntersectionObserver((entries) => {
        this.onScreen = entries.at(-1)?.isIntersecting ?? true;
        this.kick();
      });
      this.io.observe(this.canvas);
    }
    // 安星順序：data-reveal 從 pending 被拿掉＝這顆星正要淡入（reveal.ts、ChartBoard 不必知道 fx 在不在）
    this.revealMo = new MutationObserver(this.revealed);
    this.revealMo.observe(grid, {subtree: true, attributes: true, attributeFilter: ['data-reveal'], attributeOldValue: true});

    this.retheme(false);
    this.update(snapshot, animateExisting);
  }

  /** 盤面幾何或註記變了（BoardOverlay 每次重新量完都會送一次） */
  update(snapshot: FxBoardSnapshot, animateNew = true): void {
    if (this.dead) return;
    const prev = this.snapshot;
    this.snapshot = snapshot;
    this.resize();
    if (animateNew && prev !== snapshot) this.startTransients(prev, snapshot);

    const seen = new Set<BranchId>();
    for (const a of snapshot.annotations) {
      seen.add(a.branch);
      const w = this.washes.get(a.branch);
      if (w) w.fresh = a.fresh;
      else this.washes.set(a.branch, {branch: a.branch, seed: seedOf(a.branch), age: animateNew ? 0 : Infinity, wet: a.fresh ? 1 : 0, fresh: a.fresh});
    }
    for (const b of this.washes.keys()) if (!seen.has(b)) this.washes.delete(b);

    const lines = this.readLines();
    for (const [key, s] of lines) {
      const old = this.strokes.get(key);
      // 同一條線（同樣的起訖宮）只是換了位置（版面重排）：沿用進度，不重畫一次
      this.strokes.set(key, old ? {...s, age: old.age, delay: old.delay} : {...s, age: animateNew ? 0 : Infinity});
    }
    for (const key of this.strokes.keys()) if (!lines.has(key)) this.strokes.delete(key);

    this.draw();
    this.kick();
  }

  /**
   * 比對前後兩份快照（P7-W8）：AI 換了聚焦 → 那一格暈一次花青；時間層換了而且新舊命宮都在盤上 → 從舊命宮掃到新命宮
   * （AI 動的用花青、使用者動的用焦墨）。使用者自己換聚焦不暈：宮格的濃墨細框已經立刻回應，方向鍵連按也不該一路暈過去。
   */
  private startTransients(prev: FxBoardSnapshot, next: FxBoardSnapshot): void {
    const f = next.focus;
    if (f && f.by === 'ai' && (prev.focus?.branch !== f.branch || prev.focus?.by !== 'ai')) {
      this.transients.set('focus', {kind: 'focus', branch: f.branch, seed: seedOf(`focus:${f.branch}`), age: 0});
    }
    const a = prev.layer;
    const b = next.layer;
    if (a.key !== b.key && a.mingBranch !== null && b.mingBranch !== null && a.mingBranch !== b.mingBranch) {
      const ink = next.focus?.by === 'ai' ? this.colors.huaqing : this.colors.ink;
      this.transients.set('sweep', {kind: 'sweep', from: a.mingBranch, to: b.mingBranch, ink, seed: seedOf(b.key), age: 0});
    }
  }

  private transientMs(t: Transient): number {
    if (t.kind === 'drop') return t.delay + 2 * this.timing.medium;
    return (t.kind === 'focus' ? this.washMs() : this.timing.slow * SWEEP_K) + this.timing.slow * FADE_K;
  }

  /** 一批 data-reveal 的變化：每顆剛放出來的星在星名底下落一滴淡墨；跳過動畫放出來的那一批不落 */
  private readonly revealed = (records: MutationRecord[]): void => {
    if (this.dead || performance.now() - revealSkippedAt() < SKIP_WINDOW_MS) return;
    const box = this.svg.getBoundingClientRect();
    for (const r of records) {
      const el = r.target as Element;
      // 只有星落墨：宮名（frame 那一步）是一整條橫幅，落下去會像一道污痕；借星標也不是星
      if (r.oldValue !== 'pending' || el.hasAttribute('data-reveal') || !el.matches(tid(TID.star))) continue;
      // 墨落在星名的字底下（不含亮度與四化小字）
      const e = (el.querySelector(tid(TID.starName)) ?? el).getBoundingClientRect();
      if (e.width <= 0 || e.height <= 0) continue;
      // 暈開 shader 在方形邊緣 8px 內淡掉、中心偏左上：方形要比字大一圈，墨才落在字底下
      const pad = Math.max(e.height * 0.7, 10);
      const rect = {x: e.left - box.left - pad, y: e.top - box.top - pad, w: e.width + 2 * pad, h: e.height + 2 * pad};
      const id = ++this.dropSeq;
      this.transients.set(`drop:${id}`, {kind: 'drop', rect, delay: transitionDelayMs(el), seed: seedOf(`drop:${id}`), age: 0});
    }
    this.kick();
  };

  /** 主題（亮／暗）換了：重讀顏色並重畫目前的樣子 */
  retheme(redraw = true): void {
    if (this.dead) return;
    const grid = this.svg.parentElement!;
    this.colors = {
      huaqing: themeColor(grid, 'var(--ziwei-huaqing)'),
      paper: themeColor(grid, 'var(--ziwei-paper)'),
      ink: themeColor(grid, 'var(--ziwei-ink-1)'),
      // 安星落墨是淡墨（墨分五色的「重」一階）：花青只給 AI，不可借來當安星的墨
      drop: themeColor(grid, 'var(--ziwei-ink-3)'),
    };
    this.timing = {slow: durationMs(grid, '--duration-slow', 700), medium: durationMs(grid, '--duration-medium', 300), fast: durationMs(grid, '--duration-fast', 125)};
    if (!redraw) return;
    // 線色跟著主題換：重讀 SVG 線的 computed stroke
    const lines = this.readLines();
    for (const [key, s] of this.strokes) {
      const fresh = lines.get(key);
      if (fresh) s.ink = fresh.ink;
    }
    this.draw();
  }

  /** 從 SVG 讀出三方四正與四化線（同一份 measure() 的座標，畫在 BoardOverlay 算好的位置上） */
  private readLines(): Map<string, Omit<Stroke, 'age'>> {
    const out = new Map<string, Omit<Stroke, 'age'>>();
    const {cells} = this.snapshot;
    const grid = this.svg.parentElement!;
    for (const el of this.svg.querySelectorAll<SVGLineElement>(`${tid(TID.sanfangLine)}[data-kind='trine']`)) {
      const [sx, sy, ex, ey] = [num(el, 'x1'), num(el, 'y1'), num(el, 'x2'), num(el, 'y2')];
      if (![sx, sy, ex, ey].every(Number.isFinite)) continue;
      const key = `sanfang:${cellAt(cells, sx, sy)}-${cellAt(cells, ex, ey)}`;
      const cs = getComputedStyle(el);
      out.set(key, {kind: 'sanfang', sx, sy, ex, ey, core: parseFloat(cs.strokeWidth) || 3, ink: parseColor(cs.stroke), delay: 0, seed: seedOf(key)});
    }
    const lane = lengthPx(grid, '--spacing-1');
    for (const el of this.svg.querySelectorAll<SVGLineElement>(tid(TID.sihuaLine))) {
      const track = el.parentElement;
      if (!track || track.hasAttribute('data-self')) continue;
      const sihua = [...track.classList].find((c) => c.startsWith('sihua-') && c !== 'sihua-track')?.slice(6) as SihuaId | undefined;
      const [x, y, a, len, ln, i] = ['--x', '--y', '--a', '--len', '--lane', '--i'].map((n) => cssNum(el, n)) as [number, number, number, number, number, number];
      if (!sihua || ![x, y, a, len].every(Number.isFinite) || len <= 0) continue;
      const rad = (a * Math.PI) / 180;
      const off = (Number.isFinite(ln) ? ln : 0) * lane;
      const sx = x - Math.sin(rad) * off;
      const sy = y + Math.cos(rad) * off;
      const ex = sx + Math.cos(rad) * len;
      const ey = sy + Math.sin(rad) * len;
      const key = `sihua:${sihua}:${cellAt(cells, ex, ey)}`;
      const cs = getComputedStyle(el);
      out.set(key, {kind: 'sihua', sx, sy, ex, ey, core: parseFloat(cs.strokeWidth) || 2.5, ink: parseColor(cs.stroke), delay: (Number.isFinite(i) ? i : 0) * this.timing.fast, seed: seedOf(key)});
    }
    return out;
  }

  private resize(): void {
    const r = this.svg.getBoundingClientRect();
    const d = dpr();
    if (r.width === this.size.w && r.height === this.size.h && d === this.size.dpr) return;
    this.size = {w: r.width, h: r.height, dpr: d};
    this.canvas.width = Math.max(1, Math.round(r.width * d));
    this.canvas.height = Math.max(1, Math.round(r.height * d));
  }

  private readonly move = (e: PointerEvent): void => {
    const r = this.svg.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const b = cellAt(this.snapshot.cells, x, y, RIPPLE_REACH);
    const w = b ? this.washes.get(b) : undefined;
    if (!w || w.wet <= 0.01) return;
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.strength = 1;
    this.kick();
  };

  private readonly lost = (): void => {
    // 不 preventDefault：不等瀏覽器還回 context，直接退回靜態（SVG 一直都在）
    this.dispose();
    this.onDead();
  };

  /** 有東西在動才排下一格；分頁隱藏、畫布不在視窗內時不排（回來時接著動） */
  private readonly kick = (): void => {
    if (this.dead || this.raf !== 0 || document.hidden || !this.onScreen || !this.animating()) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  };

  private animating(): boolean {
    if (this.pointer.strength > 0) return true;
    if (this.transients.size > 0) return true;
    for (const w of this.washes.values()) if (w.age < this.washMs() || w.wet !== (w.fresh ? 1 : 0)) return true;
    for (const s of this.strokes.values()) if (s.age < s.delay + this.timing.slow) return true;
    return false;
  }

  private washMs(): number {
    // 跟 SVG 暈染的 ziwei-wash-spread 同一個長度（--duration-slow × 1.4，約一秒）
    return this.timing.slow * 1.4;
  }

  private readonly frame = (now: number): void => {
    this.raf = 0;
    if (this.dead) return;
    const dt = Math.min(now - this.last, 50);
    this.last = now;
    this.clock += dt;
    const dryStep = dt / (this.timing.slow * DRY_K);
    for (const w of this.washes.values()) {
      if (w.age < this.washMs()) w.age += dt;
      const target = w.fresh ? 1 : 0;
      w.wet = w.wet < target ? Math.min(target, w.wet + dryStep) : Math.max(target, w.wet - dryStep);
    }
    for (const s of this.strokes.values()) if (s.age < s.delay + this.timing.slow) s.age += dt;
    for (const [key, t] of this.transients) {
      t.age += dt;
      if (t.age >= this.transientMs(t)) this.transients.delete(key);
    }
    this.pointer.strength = Math.max(0, this.pointer.strength - dt / (this.timing.slow * RIPPLE_K));
    this.draw();
    this.kick();
  };

  private draw(): void {
    const {gl} = this;
    if (gl.isContextLost()) return;
    const {w, h} = this.size;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // 座標一律是 CSS px；u_res 用 CSS 尺寸，viewport 用實際像素，DPR 自然套上

    gl.useProgram(this.wash.prog);
    const wu = this.wash.u;
    gl.uniform2f(wu.u_res!, w, h);
    gl.uniform4f(wu.u_color!, ...this.colors.huaqing);
    gl.uniform1f(wu.u_time!, this.clock / 1000);
    gl.uniform1f(wu.u_tide!, 1);
    for (const a of this.washes.values()) {
      const r = this.snapshot.cells[a.branch];
      if (!r) continue;
      gl.uniform2f(wu.u_origin!, r.x, r.y);
      gl.uniform2f(wu.u_ax!, r.w, 0);
      gl.uniform2f(wu.u_ay!, 0, r.h);
      gl.uniform2f(wu.u_size!, r.w, r.h);
      gl.uniform1f(wu.u_spread!, easeOut(clamp01(a.age / this.washMs())));
      gl.uniform1f(wu.u_wet!, a.wet);
      gl.uniform1f(wu.u_seed!, a.seed);
      gl.uniform3f(wu.u_pointer!, this.pointer.x - r.x, this.pointer.y - r.y, this.pointer.strength);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // 一次性的暈墨：同一支暈開 shader，濕、收掉時整體 alpha 往下帶
    for (const t of this.transients.values()) {
      if (t.kind !== 'focus') continue;
      const r = this.snapshot.cells[t.branch];
      if (!r) continue;
      const spread = this.washMs();
      const fade = 1 - clamp01((t.age - spread) / (this.timing.slow * FADE_K));
      const [cr, cg, cb, ca] = this.colors.huaqing;
      gl.uniform4f(wu.u_color!, cr, cg, cb, ca * fade);
      gl.uniform2f(wu.u_origin!, r.x, r.y);
      gl.uniform2f(wu.u_ax!, r.w, 0);
      gl.uniform2f(wu.u_ay!, 0, r.h);
      gl.uniform2f(wu.u_size!, r.w, r.h);
      gl.uniform1f(wu.u_spread!, easeOut(clamp01(t.age / spread)));
      gl.uniform1f(wu.u_wet!, 1);
      gl.uniform1f(wu.u_seed!, t.seed);
      gl.uniform3f(wu.u_pointer!, 0, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // 安星落墨：同一支暈開 shader、淡墨，延遲跟字的淡入對齊；暈開之後整滴收掉（落定的盤上不留墨）
    const [dr, dg, db, da] = this.colors.drop;
    gl.uniform1f(wu.u_tide!, 0);
    for (const t of this.transients.values()) {
      if (t.kind !== 'drop' || t.age < t.delay) continue;
      const local = t.age - t.delay;
      const fade = 1 - clamp01((local - this.timing.medium) / this.timing.medium);
      const {x, y, w: rw, h: rh} = t.rect;
      gl.uniform4f(wu.u_color!, dr, dg, db, da * DROP_INK * fade);
      gl.uniform2f(wu.u_origin!, x, y);
      gl.uniform2f(wu.u_ax!, rw, 0);
      gl.uniform2f(wu.u_ay!, 0, rh);
      gl.uniform2f(wu.u_size!, rw, rh);
      gl.uniform1f(wu.u_spread!, easeOut(clamp01(local / this.timing.medium)));
      gl.uniform1f(wu.u_wet!, 1);
      gl.uniform1f(wu.u_seed!, t.seed);
      gl.uniform3f(wu.u_pointer!, 0, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    gl.useProgram(this.sweep.prog);
    const su = this.sweep.u;
    gl.uniform2f(su.u_res!, w, h);
    for (const t of this.transients.values()) {
      if (t.kind !== 'sweep') continue;
      const ra = this.snapshot.cells[t.from];
      const rb = this.snapshot.cells[t.to];
      if (!ra || !rb) continue;
      const sx = ra.x + ra.w / 2;
      const sy = ra.y + ra.h / 2;
      const dx = rb.x + rb.w / 2 - sx;
      const dy = rb.y + rb.h / 2 - sy;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ux = dx / len;
      const uy = dy / len;
      const pad = SWEEP_BAND / 2;
      const travel = this.timing.slow * SWEEP_K;
      gl.uniform2f(su.u_origin!, sx - ux * pad + uy * pad, sy - uy * pad - ux * pad);
      gl.uniform2f(su.u_ax!, ux * (len + 2 * pad), uy * (len + 2 * pad));
      gl.uniform2f(su.u_ay!, -uy * SWEEP_BAND, ux * SWEEP_BAND);
      gl.uniform1f(su.u_len!, len);
      gl.uniform1f(su.u_band!, SWEEP_BAND);
      gl.uniform1f(su.u_pad!, pad);
      gl.uniform1f(su.u_progress!, easeOut(clamp01(t.age / travel)));
      gl.uniform1f(su.u_fade!, 1 - clamp01((t.age - travel) / (this.timing.slow * FADE_K)));
      gl.uniform1f(su.u_seed!, t.seed);
      gl.uniform4f(su.u_color!, ...t.ink);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    gl.useProgram(this.brush.prog);
    const bu = this.brush.u;
    gl.uniform2f(bu.u_res!, w, h);
    gl.uniform4f(bu.u_paper!, ...this.colors.paper);
    for (const s of this.strokes.values()) {
      const dx = s.ex - s.sx;
      const dy = s.ey - s.sy;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ux = dx / len;
      const uy = dy / len;
      const pad = BRUSH_BAND / 2;
      // 帶狀方形：沿線方向 len＋兩端各 pad，垂直方向 BRUSH_BAND
      gl.uniform2f(bu.u_origin!, s.sx - ux * pad + uy * pad, s.sy - uy * pad - ux * pad);
      gl.uniform2f(bu.u_ax!, ux * (len + 2 * pad), uy * (len + 2 * pad));
      gl.uniform2f(bu.u_ay!, -uy * BRUSH_BAND, ux * BRUSH_BAND);
      gl.uniform1f(bu.u_len!, len);
      gl.uniform1f(bu.u_band!, BRUSH_BAND);
      gl.uniform1f(bu.u_pad!, pad);
      gl.uniform1f(bu.u_core!, s.core);
      gl.uniform1f(bu.u_progress!, easeOut(clamp01((s.age - s.delay) / this.timing.slow)));
      gl.uniform1f(bu.u_seed!, s.seed);
      gl.uniform1f(bu.u_inkA!, BRUSH_INK[s.kind]);
      gl.uniform4f(bu.u_ink!, ...s.ink);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.io?.disconnect();
    this.revealMo.disconnect();
    document.removeEventListener('visibilitychange', this.kick);
    const grid = this.svg.parentElement;
    grid?.removeEventListener('pointermove', this.move);
    grid?.removeEventListener('pointerdown', this.move);
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    if (!this.gl.isContextLost()) loseContext(this.gl);
    this.canvas.remove();
  }
}

// ---------- ④ 總覽段落落定：標題底線往右帶出一筆淡墨（P7-W10） ----------

/**
 * 那一筆：從標題字尾往右、貼著標題的墨線（ov-title 本來就有底線）帶出去。
 * 起筆離字尾多遠、帶寬、最長多長（px）；標題下一行就是事實清單，筆不可以壓到字，所以畫在標題那一行的右邊空白。
 */
const SETTLE_GAP = 8;
const SETTLE_BAND = 10;
const SETTLE_MAX = 200;

/**
 * 一個總覽區（.ov-sections 那一層）共用一張畫布，疊在它正上方（兄弟元素、absolute，不佔版面、不改語義 DOM）。
 * 段落從 pending 變成 ready 時，從那段標題的字尾往右畫一筆淡墨，畫完就收掉；全部收完畫布就拆掉。
 * 白話寫進來會把下面的段落往下推，所以每一格都重量位置（只量幾個元素，不是整頁）。
 */
class SettleInk {
  private readonly canvas = document.createElement('canvas');
  private readonly gl: WebGL2RenderingContext;
  private readonly sweep: Program;
  private readonly strokes = new Map<HTMLElement, {seed: number; age: number}>();
  private ink: RGBA;
  private timing: {slow: number};
  private raf = 0;
  private last = 0;
  private dead = false;

  constructor(
    private readonly host: HTMLElement,
    private readonly onIdle: () => void,
  ) {
    const gl = this.canvas.getContext('webgl2', {premultipliedAlpha: true, antialias: true});
    if (!gl) throw new Error('fx：總覽畫布取不到 WebGL2 context');
    this.gl = gl;
    this.sweep = compile(gl, SWEEP_FS, ['u_len', 'u_band', 'u_pad', 'u_progress', 'u_fade', 'u_seed', 'u_color']);
    unitQuad(gl);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.canvas.className = 'fx-settle';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.dataset.fx = 'settle';
    this.canvas.addEventListener('webglcontextlost', this.dispose);
    host.after(this.canvas);
    this.ink = themeColor(host, 'var(--ziwei-ink-4)');
    this.timing = {slow: durationMs(host, '--duration-slow', 700)};
  }

  add(section: HTMLElement): void {
    if (this.dead) return;
    this.strokes.set(section, {seed: seedOf(section.getAttribute('data-section') ?? 'ov'), age: 0});
    if (this.raf === 0) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  private readonly frame = (now: number): void => {
    this.raf = 0;
    if (this.dead) return;
    const dt = Math.min(now - this.last, 50);
    this.last = now;
    const travel = this.timing.slow;
    const total = travel + this.timing.slow * FADE_K;
    for (const [el, s] of this.strokes) {
      s.age += dt;
      if (s.age >= total || !el.isConnected) this.strokes.delete(el);
    }
    if (this.strokes.size === 0 || !this.host.isConnected) {
      this.dispose();
      return;
    }
    this.draw(travel);
    this.raf = requestAnimationFrame(this.frame);
  };

  private draw(travel: number): void {
    const {gl, canvas, host} = this;
    if (gl.isContextLost()) return;
    // 畫布貼齊 host：同一個 offsetParent 底下，用 offset 系列對齊（跟著同一個捲動容器走）
    const w = host.offsetWidth;
    const h = host.offsetHeight;
    const d = dpr();
    canvas.style.left = `${host.offsetLeft}px`;
    canvas.style.top = `${host.offsetTop}px`;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.max(1, Math.round(w * d));
      canvas.height = Math.max(1, Math.round(h * d));
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.sweep.prog);
    const u = this.sweep.u;
    gl.uniform2f(u.u_res!, w, h);
    gl.uniform4f(u.u_color!, ...this.ink);
    const box = host.getBoundingClientRect();
    const range = document.createRange();
    for (const [el, s] of this.strokes) {
      const title = el.querySelector('h1, h2, h3, h4, h5, h6');
      if (!title) continue;
      // 標題是整行寬的區塊：量的是字本身的範圍
      range.selectNodeContents(title);
      const r = range.getBoundingClientRect();
      const right = el.getBoundingClientRect().right;
      const len = Math.min(SETTLE_MAX, right - r.right - 2 * SETTLE_GAP);
      if (len < 1) continue;
      const pad = SETTLE_BAND / 2;
      const sx = r.right - box.left + SETTLE_GAP;
      const sy = r.bottom - box.top - pad;
      gl.uniform2f(u.u_origin!, sx - pad, sy - pad);
      gl.uniform2f(u.u_ax!, len + 2 * pad, 0);
      gl.uniform2f(u.u_ay!, 0, SETTLE_BAND);
      gl.uniform1f(u.u_len!, len);
      gl.uniform1f(u.u_band!, SETTLE_BAND);
      gl.uniform1f(u.u_pad!, pad);
      gl.uniform1f(u.u_progress!, easeOut(clamp01(s.age / travel)));
      gl.uniform1f(u.u_fade!, 1 - clamp01((s.age - travel) / (this.timing.slow * FADE_K)));
      gl.uniform1f(u.u_seed!, s.seed);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  readonly dispose = (): void => {
    if (this.dead) return;
    this.dead = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.strokes.clear();
    this.canvas.removeEventListener('webglcontextlost', this.dispose);
    if (!this.gl.isContextLost()) loseContext(this.gl);
    this.canvas.remove();
    this.onIdle();
  };
}

/** 看全站的總覽段落：data-state 從 pending 變成 ready 就畫一筆。回傳卸下的函式 */
function watchOverviewSettle(): () => void {
  const inks = new Map<HTMLElement, SettleInk>();
  const sectionSel = tid(TID.overviewSection);
  const mo = new MutationObserver((records) => {
    for (const r of records) {
      const el = r.target as HTMLElement;
      if (r.oldValue !== 'pending' || el.getAttribute('data-state') !== 'ready' || !el.matches(sectionSel)) continue;
      const host = el.parentElement;
      if (!host) continue;
      let ink = inks.get(host);
      if (!ink) {
        try {
          ink = new SettleInk(host, () => inks.delete(host));
        } catch (err) {
          console.warn('fx：總覽落墨畫布初始化失敗，這一筆不畫', err);
          continue;
        }
        inks.set(host, ink);
      }
      ink.add(el);
    }
  });
  mo.observe(document.body, {subtree: true, attributes: true, attributeFilter: ['data-state'], attributeOldValue: true});
  return () => {
    mo.disconnect();
    for (const ink of [...inks.values()]) ink.dispose();
    inks.clear();
  };
}

// ---------- 掛載 ----------

/** gate.ts 在閘門成立時呼叫；回傳的函式把 fx 全部卸下，畫面回到靜態 */
export function mountFx(): () => void {
  const paper = new PaperGrain();
  const boards = new Map<SVGSVGElement, BoardFx>();
  /** context lost 過的盤不再重建（同一張盤一直丟 context，重建只會一直失敗） */
  const retired = new WeakSet<SVGSVGElement>();
  let first = true;

  const sync = () => {
    const exposed = exposedBoards();
    for (const [svg, fx] of boards) {
      if (!exposed.has(svg) || !svg.isConnected) {
        fx.dispose();
        boards.delete(svg);
      }
    }
    for (const [svg, snap] of exposed) {
      if (!svg.isConnected || retired.has(svg)) continue;
      const fx = boards.get(svg);
      if (fx) {
        fx.update(snap);
        continue;
      }
      try {
        boards.set(
          svg,
          new BoardFx(svg, snap, !first, () => {
            boards.delete(svg);
            retired.add(svg);
          }),
        );
      } catch (err) {
        retired.add(svg);
        console.warn('fx：命盤畫布初始化失敗，這張盤維持靜態', err);
      }
    }
    first = false;
  };

  // 主題切換：App 會改 <html> 的 color-scheme；等這一輪樣式套上之後再讀顏色
  // 紙紋會寫 <html> 的 style（--fx-paper-grain），所以只在配色相關的值真的變了才重畫，否則會自己觸發自己；紙紋本身與主題無關
  const root = document.documentElement;
  const schemeOf = () => `${root.style.colorScheme}|${root.className}|${root.dataset.theme ?? ''}`;
  let scheme = schemeOf();
  let themeTimer = 0;
  const mo = new MutationObserver(() => {
    const next = schemeOf();
    if (next === scheme) return;
    scheme = next;
    window.clearTimeout(themeTimer);
    themeTimer = window.setTimeout(() => {
      for (const fx of boards.values()) fx.retheme();
    }, 0);
  });
  mo.observe(root, {attributes: true, attributeFilter: ['style', 'class', 'data-theme']});

  // 使用者中途開了「減少動態效果」：整層卸下
  const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const onRm = () => {
    if (rm.matches) dispose();
  };
  rm.addEventListener('change', onRm);

  const off = onBoardsChange(sync);
  const offSettle = watchOverviewSettle();
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    off();
    offSettle();
    mo.disconnect();
    window.clearTimeout(themeTimer);
    rm.removeEventListener('change', onRm);
    for (const fx of boards.values()) fx.dispose();
    boards.clear();
    paper.dispose();
  }

  paper.render();
  sync();
  return dispose;
}
