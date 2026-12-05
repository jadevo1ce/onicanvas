/**
 * 肥料合成器的天然气不是 ElementConverter 输出，而是与主转换同步启停的
 * BuildingElementEmitter。U59 FertilizerMakerConfig 固定为 0.01 kg/s、349.15 K。
 */
export const FERTILIZER_MAKER_ENTITY_ID = 'FertilizerMaker';
export const FERTILIZER_MAKER_PROCESS_ID = `b:${FERTILIZER_MAKER_ENTITY_ID}#0`;
export const FERTILIZER_MAKER_METHANE_RATE_GS = 10;
export const FERTILIZER_MAKER_METHANE_TEMPERATURE_C = 76;
