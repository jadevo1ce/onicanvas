import thermalEn from './locales/en/thermal.json';
import thermalZhCN from './locales/zh-CN/thermal.json';
import balanceEn from './locales/en/balance.json';
import annotationsEn from './locales/en/annotations.json';
import commonEn from './locales/en/common.json';
import canvasEn from './locales/en/canvas.json';
import calculationEn from './locales/en/calculation.json';
import diagnosticsEn from './locales/en/diagnostics.json';
import detailEn from './locales/en/detail.json';
import driversEn from './locales/en/drivers.json';
import feedbackEn from './locales/en/feedback.json';
import interactionEn from './locales/en/interaction.json';
import settingsEn from './locales/en/settings.json';
import shareEn from './locales/en/share.json';
import shellEn from './locales/en/shell.json';
import rocketEn from './locales/en/rocket.json';
import balanceZhCN from './locales/zh-CN/balance.json';
import annotationsZhCN from './locales/zh-CN/annotations.json';
import commonZhCN from './locales/zh-CN/common.json';
import canvasZhCN from './locales/zh-CN/canvas.json';
import calculationZhCN from './locales/zh-CN/calculation.json';
import diagnosticsZhCN from './locales/zh-CN/diagnostics.json';
import detailZhCN from './locales/zh-CN/detail.json';
import driversZhCN from './locales/zh-CN/drivers.json';
import feedbackZhCN from './locales/zh-CN/feedback.json';
import interactionZhCN from './locales/zh-CN/interaction.json';
import settingsZhCN from './locales/zh-CN/settings.json';
import shareZhCN from './locales/zh-CN/share.json';
import shellZhCN from './locales/zh-CN/shell.json';
import rocketZhCN from './locales/zh-CN/rocket.json';

export const defaultNamespace = 'common' as const;

export const resources = {
  'zh-CN': {
    thermal: thermalZhCN,
    annotations: annotationsZhCN,
    balance: balanceZhCN,
    calculation: calculationZhCN,
    common: commonZhCN,
    canvas: canvasZhCN,
    diagnostics: diagnosticsZhCN,
    detail: detailZhCN,
    drivers: driversZhCN,
    feedback: feedbackZhCN,
    interaction: interactionZhCN,
    settings: settingsZhCN,
    share: shareZhCN,
    shell: shellZhCN,
    rocket: rocketZhCN,
  },
  en: {
    thermal: thermalEn,
    annotations: annotationsEn,
    balance: balanceEn,
    calculation: calculationEn,
    common: commonEn,
    canvas: canvasEn,
    diagnostics: diagnosticsEn,
    detail: detailEn,
    drivers: driversEn,
    feedback: feedbackEn,
    interaction: interactionEn,
    settings: settingsEn,
    share: shareEn,
    shell: shellEn,
    rocket: rocketEn,
  },
} as const;

export type TranslationNamespace = keyof (typeof resources)['zh-CN'];
