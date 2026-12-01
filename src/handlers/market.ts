import { AppMarkerType } from 'rustplus-ts';
import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import { ConnectionStatus, type RustPlusInstance } from '../managers/rustPlusManager';
import { GRID_DIAMETER } from '../utils/constants';
import { getGridPos } from '../utils/map';
import { items, ItemLookup } from './itemLookup';

const catalog = new ItemLookup(items);

export function searchMarket(lang: Languages, instance: RustPlusInstance | null, side: string,
    query: string, limit: number, idOnly = false): string[] {
    if (!instance || instance.connectionStatus !== ConnectionStatus.Connected ||
        !instance.lastServerPollSuccessful || !instance.rpMapMarkers) {
        return [lm.getIntl(lang, 'marketWaiting')];
    }
    const shops = instance.rpMapMarkers.appMapMarkers.markers.filter(m => m.type === AppMarkerType.VendingMachine);
    if (!shops.length) return [lm.getIntl(lang, 'marketNoMarkers')];
    if (!shops.some(shop => shop.sellOrders.length)) return [lm.getIntl(lang, 'marketNoOrders')];
    if (!query || !['buy', 'sell', 'all'].includes(side)) return [lm.getIntl(lang, 'marketSearchUsage')];
    const item = catalog.resolve(lang, query, idOnly);
    if (typeof item === 'string') return [item];

    const itemId = Number(item.key);
    const rows: string[] = [];
    let matches = 0;
    let characters = 0;
    const size = instance.rpInfo?.appInfo.mapSize;
    for (const shop of shops) {
        if (shop.outOfStock) continue;
        const grid = size && size >= GRID_DIAMETER ? getGridPos(shop.x, shop.y, size) : null;
        for (const order of shop.sellOrders) {
            if (order.amountInStock <= 0) continue;
            const selling = side !== 'buy' && order.itemId === itemId;
            const buying = side !== 'sell' && order.currencyId === itemId;
            if (!selling && !buying) continue;
            if (++matches > limit) continue;
            const sold = (items[order.itemId]?.name ?? order.itemId) + (order.itemIsBlueprint ? ' (BP)' : '');
            const cost = (items[order.currencyId]?.name ?? order.currencyId) +
                (order.currencyIsBlueprint ? ' (BP)' : '');
            const base = lm.getIntl(lang, 'marketOffer', { sold, cost, quantity: String(order.quantity),
                price: String(order.costPerItem), stock: String(order.amountInStock) });
            let row = `[${grid || `${Math.round(shop.x)}, ${Math.round(shop.y)}`}] ${base}`;
            if (order.priceMultiplier > 0 && order.priceMultiplier !== 1) {
                row += lm.getIntl(lang, 'marketPriceMultiplier', {
                    factor: order.priceMultiplier.toLocaleString(lang) });
            }
            if (order.receivedQuantityMultiplier !== undefined && order.receivedQuantityMultiplier !== 1) {
                row += lm.getIntl(lang, 'marketQuantityMultiplier', {
                    factor: order.receivedQuantityMultiplier.toLocaleString(lang) });
            }
            characters += row.length + 1;
            if (characters <= 1900) rows.push(row);
        }
    }
    if (!matches) return [lm.getIntl(lang, 'marketNoMatch', { item: item.name })];
    if (matches > rows.length) rows.push(lm.getIntl(lang, 'marketMore', { count: String(matches - rows.length) }));
    return rows;
}
