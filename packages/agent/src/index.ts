// @ziwei/agent 的主進入點。契約檢查另走子路徑 @ziwei/agent/contract（見 contract.ts 開頭）。
export { CALL_ID_HEADER, classifyGatewayError, createGatewayClient, readAgentConfig } from "./gateway.ts";
export type { AgentConfig, GatewayConfig, GatewayErrorCategory, GatewayErrorInfo } from "./gateway.ts";
export { COST_HEADER, formatScaled, parseDecimal, parsePriceTable, resolveCallCost, toLedgerUsage } from "./cost.ts";
export type { CallCost, LedgerUsage, LlmCallRecord, ModelPrice, PriceTable, ResolveCostInput } from "./cost.ts";
export { ASK_USER_TOOL, activityMessageId, askUserDefinition, interruptFromAskUser } from "./tools.ts";
export type { BackendTool, StateAdapter, StateChange, ToolActivity, ToolContext, ToolResult } from "./tools.ts";
export { RUN_ERROR_MESSAGE, runAgent } from "./loop.ts";
export type { AgentDeps, AgentLogger, AgentOptions, AgentOutcome, AgentRunResult, EmittedActivity, PendingInterrupt, ThreadSnapshot } from "./loop.ts";
export { ClaudeToAgui, toTokenUsage } from "./translate.ts";
export { callSingle } from "./single.ts";
export type { SingleCallDeps, SingleCallOutcome, SingleCallRequest } from "./single.ts";
