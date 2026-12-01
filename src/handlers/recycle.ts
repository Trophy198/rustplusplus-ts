import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import recycleData from '../staticFiles/rustlabsRecycleData.json';
import { ItemLookup, items } from './itemLookup';

export const recyclerTypes = ['recycler', 'shredder', 'safe-zone-recycler'] as const;
type RecyclerType = typeof recyclerTypes[number];
type Yield = { id: string, probability: number, quantity: number };
const recipes: Record<string, Record<RecyclerType, { yield: Yield[] }>> = recycleData;
const recycleItems = new ItemLookup(recipes);
const lowGradeFuelId = '-946369541';

export function recycleYield(id: string, type: RecyclerType) {
    return recipes[id]?.[type]?.yield;
}

export function formatRecycleYield(lang: Languages, row: Yield) {
    const amount = `${items[row.id]?.name ?? row.id} ×${row.quantity}`;
    return row.probability === 1 ? amount : `${amount} (${row.probability.toLocaleString(lang, { style: 'percent' })})`;
}

export function parseRecycleArgs(args: string[]) {
    const last = args.at(-1)?.toLowerCase();
    const type = args.length > 1 ? recyclerTypes.find(value => value === last) : undefined;
    const { query, value } = recycleItems.parseArgs(type ? args.slice(0, -1) : args);
    return { query, quantity: value ?? 1, type: type ?? 'recycler' };
}

function finalMaterials(rows: Yield[], type: RecyclerType) {
    const totals = new Map<string, number>();
    function expand(outputs: Yield[], amount: number) {
        for (const row of outputs) {
            const expected = amount * row.quantity * row.probability;
            // Retain low grade fuel obtained while processing other items.
            const next = row.id === lowGradeFuelId ? undefined : recycleYield(row.id, type);
            if (next?.length) expand(next, expected);
            else totals.set(row.id, (totals.get(row.id) ?? 0) + expected);
        }
    }
    expand(rows, 1);
    return totals;
}

export function lookupRecycle(lang: Languages, query: string, quantity: number, machine: string, idOnly = false) {
    if (!query.trim()) return lm.getIntl(lang, 'noNameIdGiven');
    if (!Number.isSafeInteger(quantity) || quantity < 1) return lm.getIntl(lang, 'recycleInvalidQuantity');
    const type = recyclerTypes.find(value => value === machine);
    if (!type) return lm.getIntl(lang, 'commandsRecycleRecyclerTypeDesc');
    const target = recycleItems.resolve(lang, query, idOnly);
    if (typeof target === 'string') return target;
    const { key, name } = target;
    const rows = recycleYield(key, type);
    if (!rows) return lm.getIntl(lang, 'couldNotFindRecycleDetails', { name });
    const machineName = lm.getIntl(lang, type);
    if (!rows.length) return lm.getIntl(lang, 'recycleNoYield', { name, recycler: machineName });

    const format = new Intl.NumberFormat(lang, { useGrouping: false, maximumFractionDigits: 6 });
    const expected = [];
    for (const [id, perItem] of finalMaterials(rows, type)) {
        // Scale the per-item yield before multiplying so large batches retain fractional materials.
        const millionths = BigInt(Math.round(perItem * 1_000_000)) * BigInt(quantity);
        const total = format.format(`${millionths}e-6` as Intl.StringNumericLiteral);
        expected.push(`${items[id]?.name ?? id} ×${total}`);
    }
    return {
        title: `${quantity === 1 ? name : `${name} ×${quantity}`} (${machineName})`,
        direct: rows.map(row => formatRecycleYield(lang, row)),
        expected
    };
}
