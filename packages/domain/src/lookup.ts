// 由上游字串反查列舉項的通用函式。查不到回 undefined，不猜、不補預設。

export function makeUpstreamLookup<T extends { upstream: string }>(items: readonly T[]) {
  const m = new Map(items.map((i) => [i.upstream, i] as const));
  return {
    find: (upstream: string): T | undefined => m.get(upstream),
    require: (upstream: string): T => {
      const v = m.get(upstream);
      if (!v) throw new Error(`domain: 未知的上游值 ${JSON.stringify(upstream)}`);
      return v;
    },
  };
}
