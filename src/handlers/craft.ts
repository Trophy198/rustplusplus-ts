import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import itemCatalog from '../staticFiles/items.json';
import craftData from '../staticFiles/rustlabsCraftData.json';
import { secondsToFullScale } from '../utils/timer';
import { findClosestString } from '../utils/utils';

type Recipe = {
    ingredients: { id: string, quantity: number }[];
    time: number | null;
    timeString: string;
};

const recipes: Record<string, Recipe> = craftData;
const items: Record<string, { name: string, shortname: string }> = itemCatalog;
const idsByName = new Map<string, string>();
for (const [id, item] of Object.entries(items)) {
    const name = item.name.toLowerCase();
    // Some skins share a display name. Prefer a variant with a known recipe.
    const current = idsByName.get(name);
    if (!current || (!recipes[current] && recipes[id])) idsByName.set(name, id);
    idsByName.set(item.shortname.toLowerCase(), id);
}
const displayNames = [...new Set(Object.values(items).map(item => item.name.toLowerCase()))];

export function parseCraftArgs(args: string[]) {
    const query = args.join(' ');
    const last = args.at(-1) ?? '';
    if (args.length > 1 && !idsByName.has(query.toLowerCase()) && !Number.isNaN(Number(last))) {
        return { query: args.slice(0, -1).join(' '), quantity: /^\d+$/.test(last) ? Number(last) : NaN };
    }
    return { query, quantity: 1 };
}

export function lookupCraft(lang: Languages, input: string, quantity: number, idOnly = false) {
    const query = input.trim().toLowerCase();
    if (!query) return lm.getIntl(lang, 'noNameIdGiven');
    if (!Number.isSafeInteger(quantity) || quantity < 1) return lm.getIntl(lang, 'craftInvalidQuantity');

    let id: string | undefined;
    if (idOnly || /^-?\d+$/.test(query)) {
        if (!Object.hasOwn(items, query) && !Object.hasOwn(recipes, query)) {
            return lm.getIntl(lang, 'noItemWithIdFound', { id: input.slice(0, 64) });
        }
        id = query;
    } else {
        id = idsByName.get(query);
        if (!id) {
            const candidates = displayNames.filter(name => Math.abs(query.length - name.length) <= 2);
            const closest = findClosestString(query, candidates);
            if (closest) id = idsByName.get(closest);
        }
        if (!id) return lm.getIntl(lang, 'noItemWithNameFound', { name: input.slice(0, 64) });
    }
    const name = items[id]?.name ?? id;
    const recipe = recipes[id];
    if (!recipe) return lm.getIntl(lang, 'couldNotFindCraftDetails', { name });
    const totalSeconds = recipe.time === null ? null : recipe.time * quantity;
    if (recipe.ingredients.some(i => !Number.isSafeInteger(i.quantity * quantity)) ||
        (totalSeconds !== null && totalSeconds > Number.MAX_SAFE_INTEGER)) {
        return lm.getIntl(lang, 'craftInvalidQuantity');
    }
    const time = totalSeconds === null ? lm.getIntl(lang, 'unknown') :
        quantity === 1 ? recipe.timeString.trim() : secondsToFullScale(totalSeconds);
    return {
        title: quantity === 1 ? name : `${name} ×${quantity}`,
        time,
        ingredients: recipe.ingredients.map(i => `${items[i.id]?.name ?? i.id} ×${i.quantity * quantity}`)
    };
}
