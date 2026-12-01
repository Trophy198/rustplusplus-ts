import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import despawnData from '../staticFiles/rustlabsDespawnData.json';
import { formatItemDuration, ItemLookup } from './itemLookup';

const durations: Record<string, { time: number }> = despawnData;
const despawnItems = new ItemLookup(durations);

export function lookupDespawn(lang: Languages, query: string, idOnly = false): string {
    const target = despawnItems.resolve(lang, query, idOnly);
    if (typeof target === 'string') return target;
    const entry = durations[target.key];
    if (!entry) return lm.getIntl(lang, 'couldNotFindDespawnDetails', { name: target.name });

    const time = formatItemDuration(lang, entry.time);
    return lm.getIntl(lang, 'despawnTimeOfItem', { item: target.name, time });
}
