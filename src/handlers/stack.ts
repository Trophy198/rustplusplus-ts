import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import stackData from '../staticFiles/rustlabsStackData.json';
import { ItemLookup } from './itemLookup';

const stackSizes: Record<string, { quantity: string }> = stackData;
const stackItems = new ItemLookup(stackSizes);

export function lookupStack(lang: Languages, input: string, idOnly = false): string {
    const target = stackItems.resolve(lang, input, idOnly);
    if (typeof target === 'string') return target;
    const entry = stackSizes[target.key];
    if (!entry) return lm.getIntl(lang, 'couldNotFindStackDetails', { name: target.name });
    return lm.getIntl(lang, 'stackSizeOfItem', { item: target.name, quantity: entry.quantity });
}
