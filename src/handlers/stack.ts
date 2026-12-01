import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import stackData from '../staticFiles/rustlabsStackData.json';
import { ItemLookup, items } from './itemLookup';

const stackSizes: Record<string, { quantity: string }> = stackData;
const stackItems = new ItemLookup(stackSizes);

export function itemStackSize(id: string) {
    const stored = stackSizes[id]?.quantity;
    const current = items[id]?.stackable;
    if (current === undefined) return stored;
    const unit = stored?.match(/^\d+(\s+\S+)$/)?.[1] ?? '';
    return String(current) + unit;
}

export function lookupStack(lang: Languages, input: string, idOnly = false): string {
    const target = stackItems.resolve(lang, input, idOnly);
    if (typeof target === 'string') return target;
    const quantity = itemStackSize(target.key);
    if (!quantity) return lm.getIntl(lang, 'couldNotFindStackDetails', { name: target.name });
    return lm.getIntl(lang, 'stackSizeOfItem', { item: target.name, quantity });
}
