import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import itemCatalog from '../staticFiles/items.json';
import { findClosestString } from '../utils/utils';

export const items: Record<string, { name: string; shortname: string; description: string | null;
    stackable?: number; maxCondition?: number }> = itemCatalog;
const displayNames = [...new Set(Object.values(items).map(item => item.name.toLowerCase()))];

export function formatMaterial({ id, quantity }: { id: string, quantity: number | string }): string {
    return `${items[id]?.name ?? id} ×${quantity}`;
}

export function workbenchTier(id: string): string {
    const tier = items[id]?.shortname.match(/^workbench(\d+)$/);
    return tier ? `T${tier[1]}` : items[id]?.name ?? id;
}

export function formatItemDuration(lang: Languages, seconds: number): string {
    const unit = seconds % 3600 === 0 ? 'hour' : seconds % 60 === 0 ? 'minute' : 'second';
    const secondsPerUnit = { second: 1, minute: 60, hour: 3600 };
    return (seconds / secondsPerUnit[unit]).toLocaleString(lang, { style: 'unit', unit, unitDisplay: 'long' });
}

export class ItemLookup {
    private readonly keysByName = new Map<string, string>();
    private readonly names: string[];

    constructor(private readonly itemData: object, worldNames: string[] = []) {
        for (const [id, item] of Object.entries(items)) {
            const name = item.name.toLowerCase();
            // Some skins share a display name. Prefer a variant with data for this command.
            const current = this.keysByName.get(name);
            if (!current || (!Object.hasOwn(itemData, current) && Object.hasOwn(itemData, id))) {
                this.keysByName.set(name, id);
            }
            this.keysByName.set(item.shortname.toLowerCase(), id);
        }
        for (const name of worldNames) this.keysByName.set(name.toLowerCase(), name);
        this.names = worldNames.map(name => name.toLowerCase()).concat(displayNames);
    }

    parseArgs(args: string[]) {
        const query = args.join(' ');
        const last = args.at(-1) ?? '';
        if (args.length > 1 && !this.keysByName.has(query.toLowerCase()) && !Number.isNaN(Number(last))) {
            return { query: args.slice(0, -1).join(' '), value: /^\d+$/.test(last) ? Number(last) : NaN };
        }
        return { query, value: null };
    }

    resolve(lang: Languages, input: string, idOnly: boolean) {
        const query = input.trim().toLowerCase();
        if (!query) return lm.getIntl(lang, 'noNameIdGiven');
        if (idOnly || /^-?\d+$/.test(query)) {
            if (Object.hasOwn(items, query) || Object.hasOwn(this.itemData, query)) {
                return { key: query, name: items[query]?.name ?? query };
            }
            return lm.getIntl(lang, 'noItemWithIdFound', { id: input.slice(0, 64) });
        }
        let key = this.keysByName.get(query);
        if (!key) {
            const candidates = this.names.filter(name => Math.abs(query.length - name.length) <= 2);
            const closest = findClosestString(query, candidates);
            if (closest) key = this.keysByName.get(closest);
        }
        if (!key) return lm.getIntl(lang, 'noItemWithNameFound', { name: input.slice(0, 64) });
        return { key, name: items[key]?.name ?? key };
    }
}
