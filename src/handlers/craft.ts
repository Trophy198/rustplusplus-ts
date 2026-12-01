import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import craftData from '../staticFiles/rustlabsCraftData.json';
import { secondsToFullScale } from '../utils/timer';
import { ItemLookup, items } from './itemLookup';

type Recipe = {
    ingredients: { id: string, quantity: number }[];
    time: number | null;
    timeString: string;
};

const recipes: Record<string, Recipe> = craftData;
const craftItems = new ItemLookup(recipes);

export function parseCraftArgs(args: string[]) {
    const { query, value } = craftItems.parseArgs(args);
    return { query, quantity: value ?? 1 };
}

export function lookupCraft(lang: Languages, input: string, quantity: number, idOnly = false) {
    if (!input.trim()) return lm.getIntl(lang, 'noNameIdGiven');
    if (!Number.isSafeInteger(quantity) || quantity < 1) return lm.getIntl(lang, 'craftInvalidQuantity');

    const target = craftItems.resolve(lang, input, idOnly);
    if (typeof target === 'string') return target;
    const { key, name } = target;
    const recipe = recipes[key];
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
