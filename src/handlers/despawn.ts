import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import despawnData from '../staticFiles/rustlabsDespawnData.json';
import { ItemLookup } from './itemLookup';

const durations: Record<string, { time: number }> = despawnData;
const despawnItems = new ItemLookup(durations);
const secondsPerUnit = { second: 1, minute: 60, hour: 3600 };

export function lookupDespawn(lang: Languages, query: string, idOnly = false): string {
    const target = despawnItems.resolve(lang, query, idOnly);
    if (typeof target === 'string') return target;
    const entry = durations[target.key];
    if (!entry) return lm.getIntl(lang, 'couldNotFindDespawnDetails', { name: target.name });

    const unit = entry.time % 3600 === 0 ? 'hour' : entry.time % 60 === 0 ? 'minute' : 'second';
    const time = (entry.time / secondsPerUnit[unit]).toLocaleString(lang, { style: 'unit', unit, unitDisplay: 'long' });
    return lm.getIntl(lang, 'despawnTimeOfItem', { item: target.name, time });
}
