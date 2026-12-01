import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import researchData from '../staticFiles/rustlabsResearchData.json';
import { ItemLookup, workbenchTier } from './itemLookup';

type ResearchCost = {
    researchTable: number | null;
    workbench: { type: string, scrap: number, totalScrap: number } | null;
};

const costs: Record<string, ResearchCost> = researchData;
const researchItems = new ItemLookup(costs);

export function researchCostLines(lang: Languages, id: string): string[] {
    if (!Object.hasOwn(costs, id)) return [];
    const { researchTable, workbench } = costs[id];
    const lines = [];
    if (workbench) {
        const { type, scrap, totalScrap } = workbench;
        lines.push(`${workbenchTier(type)}: ${scrap} (${lm.getIntl(lang, 'total')} ${totalScrap})`);
    }
    if (researchTable !== null) lines.push(`${lm.getIntl(lang, 'researchTable')}: ${researchTable}`);
    return lines;
}

export function lookupResearch(lang: Languages, query: string, idOnly = false) {
    const target = researchItems.resolve(lang, query, idOnly);
    if (typeof target === 'string') return target;
    const lines = researchCostLines(lang, target.key);
    if (!lines.length) return lm.getIntl(lang, 'couldNotFindResearchDetails', { name: target.name });
    return { name: target.name, lines };
}
