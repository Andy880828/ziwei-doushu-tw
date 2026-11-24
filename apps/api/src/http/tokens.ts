// NestJS 的注入 token。執行期（tsx／esbuild）沒有 emitDecoratorMetadata，建構子一律用 @Inject(token)。
export const DB = Symbol("DB");
export const LOGGER = Symbol("LOGGER");
export const RATE_LIMITS = Symbol("RATE_LIMITS");
export const AGENT_RUNTIME = Symbol("AGENT_RUNTIME");
export const CHART_COMPUTE = Symbol("CHART_COMPUTE");
export const KNOWLEDGE = Symbol("KNOWLEDGE");
