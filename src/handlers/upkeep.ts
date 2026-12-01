import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import buildingBlocks from '../staticFiles/rustlabsBuildingBlocks.json';
import upkeepData from '../staticFiles/rustlabsUpkeepData.json';
import { formatMaterial, ItemLookup } from './itemLookup';

const materials: Record<string, { id: string, quantity: string }[]> = {
    ...upkeepData.items, ...upkeepData.buildingBlocks, ...upkeepData.other
};
const upkeepTargets = new ItemLookup(upkeepData.items, [
    ...Object.keys(buildingBlocks), ...Object.keys(upkeepData.other)
]);

export function upkeepMaterials(key: string): string[] {
    return Object.hasOwn(materials, key) ? materials[key].map(formatMaterial) : [];
}

export function lookupUpkeep(lang: Languages, query: string, idOnly = false): string {
    const target = upkeepTargets.resolve(lang, query, idOnly);
    if (typeof target === 'string') return target;
    const rows = upkeepMaterials(target.key);
    if (!rows.length) return lm.getIntl(lang, 'couldNotFindUpkeepDetails', { name: target.name });
    return lm.getIntl(lang, 'upkeepForItem', { item: target.name, cost: rows.join(', ') });
}
