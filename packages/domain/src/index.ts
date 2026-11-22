import { BRANCHES, STEMS } from "./ganzhi.ts";
import { PALACES } from "./palaces.ts";
import { BRIGHTNESSES, BRIGHTNESS_TONES, SIHUA, WUXING_JU, YINYANG_GENDERS } from "./misc.ts";
import { makeUpstreamLookup } from "./lookup.ts";

export * from "./ganzhi.ts";
export * from "./palaces.ts";
export * from "./stars.ts";
export * from "./misc.ts";
export { makeUpstreamLookup } from "./lookup.ts";

/** 各類別由上游字串反查。星曜請用 starByUpstream。 */
export const byUpstream = {
  stem: makeUpstreamLookup(STEMS),
  branch: makeUpstreamLookup(BRANCHES),
  palace: makeUpstreamLookup(PALACES),
  brightness: makeUpstreamLookup(BRIGHTNESSES),
  brightnessTone: makeUpstreamLookup(BRIGHTNESS_TONES),
  sihua: makeUpstreamLookup(SIHUA),
  wuxingJu: makeUpstreamLookup(WUXING_JU),
  yinyangGender: makeUpstreamLookup(YINYANG_GENDERS),
};
export * from "./patterns-dingza.ts";
export * from "./patterns.ts";
export * from "./taiwan-cities.ts";
export * from "./profiles.ts";
