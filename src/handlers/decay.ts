import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import decayData from '../staticFiles/rustlabsDecayData.json';
import { secondsToFullScale } from '../utils/timer';
import { ItemLookup } from './itemLookup';

const environments = [
    ['decay', 'decay'], ['decayOutside', 'outside'], ['decayInside', 'inside'], ['decayUnderwater', 'underwater']
] as const;

type DecayDetails = { hp: number } & Record<typeof environments[number][0], number | null>;
const worldTargets = { ...decayData.buildingBlocks, ...decayData.other };
const detailsByKey: Record<string, DecayDetails> = { ...decayData.items, ...worldTargets };
export const decayTargets = new ItemLookup(decayData.items, Object.keys(worldTargets));

export function lookupDecay(lang: Languages, query: string, currentHp: number | null, idOnly = false): string {
    const target = decayTargets.resolve(lang, query, idOnly);
    if (typeof target === 'string') return target;
    const details = detailsByKey[target.key];
    if (!details) return lm.getIntl(lang, 'couldNotFindDecayDetails', { name: target.name });
    const hp = currentHp ?? details.hp;
    if (!Number.isSafeInteger(hp) || hp < 0) return lm.getIntl(lang, 'decayInvalidHp');
    if (hp > details.hp) return lm.getIntl(lang, 'hpExceedMax', { hp: String(hp), max: String(details.hp) });

    const durations = [];
    for (const [field, label] of environments) {
        const seconds = details[field];
        if (seconds !== null) {
            durations.push(lm.getIntl(lang, label) + ': ' + secondsToFullScale(seconds * hp / details.hp));
        }
    }
    return `${target.name} (${hp}/${details.hp}) ${durations.join(', ')}`;
}
