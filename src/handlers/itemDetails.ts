import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { AttachmentBuilder, EmbedBuilder } from 'discord.js';
import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import blocks from '../staticFiles/rustlabsBuildingBlocks.json';
import other from '../staticFiles/rustlabsOther.json';
import smelting from '../staticFiles/rustlabsSmeltingData.json';
import { items } from './itemLookup';

interface DurabilityRow {
    group: string; which: string | null; toolId: string; caption: string | null;
    quantity: number; quantityTypeId: string | null; time: number | null; fuel: number | null; sulfur: number | null;
}

async function durabilityRows(key: string): Promise<DurabilityRow[]> {
    const group = Object.hasOwn(blocks, key) ? 'buildingBlocks' : Object.hasOwn(other, key) ? 'other' : 'items';
    const dir = path.join(__dirname, '../staticFiles');
    if (__filename.endsWith('.ts')) {
        const all = JSON.parse(await readFile(path.join(dir, 'rustlabsDurabilityData.json'), 'utf8'));
        return all[group][key] ?? [];
    }
    const file = group + '-' + Buffer.from(key).toString('base64url') + '.json';
    try {
        return JSON.parse(await readFile(path.join(dir, 'durability', file), 'utf8'));
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
    }
}

export async function itemDetails(lang: Languages, key: string, name: string, detail: 'durability' | 'smelting',
    filter: string) {
    const t = (phrase: string) => lm.getIntl(lang, phrase);
    const query = filter.trim().toLowerCase();
    const label = (id: string) => items[id]?.name ?? id;
    const match = (...terms: (string | null | undefined)[]) => terms.some(s => s?.toLowerCase().includes(query));
    const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 3 });
    const time = new Intl.NumberFormat(lang, { style: 'unit', unit: 'second', maximumFractionDigits: 2 });
    const lines: string[] = [];
    const title = t(detail === 'durability' ? 'itemDurability' : 'itemSmelting');
    const embed = new EmbedBuilder().setTitle(name + ' · ' + title).setFooter({ text: t('itemStatsSnapshot') });
    if (detail === 'durability') {
        const max = items[key]?.maxCondition;
        if (max !== undefined) embed.addFields({ name: t('itemCondition'), value: number.format(max) });
        for (const row of await durabilityRows(key)) {
            const tool = label(row.toolId);
            const ammo = row.quantityTypeId ? label(row.quantityTypeId) : null;
            if (!match(tool, items[row.toolId]?.shortname, row.toolId, row.caption, ammo,
                row.group, row.which, row.quantityTypeId)) continue;
            const mode = [row.group, row.which, row.caption !== ammo ? row.caption : null].filter(Boolean).join(' / ');
            const parts = [tool + ' (' + mode + ')', (ammo ? ammo + ' ' : '') + '×' + number.format(row.quantity)];
            if (row.time !== null) parts.push(time.format(row.time));
            if (row.fuel !== null) parts.push(t('itemFuel') + ' ' + number.format(row.fuel));
            if (row.sulfur !== null) parts.push(t('itemSulfur') + ' ' + number.format(row.sulfur));
            lines.push(parts.join(' · '));
        }
    } else {
        for (const [oven, recipes] of Object.entries(smelting)) {
            for (const row of recipes) {
                if (key !== oven && key !== row.fromId && key !== row.toId) continue;
                const ids = [oven, row.fromId, row.toId];
                if (!ids.some(id => match(id, label(id), items[id]?.shortname))) continue;
                const parts = [label(oven), label(row.fromId) + ' → ' + label(row.toId) + ' ×' + row.toQuantity];
                if (row.toProbability < 1) parts.push(number.format(row.toProbability * 100) + '%');
                parts.push(time.format(row.time));
                if (row.woodQuantity && row.fromId !== '-151838493') {
                    parts.push(t('itemWood') + ' ×' + number.format(row.woodQuantity));
                }
                lines.push(parts.join(' · '));
            }
        }
    }
    const body = lines.join('\n');
    const files = [];
    if (body.length > 3800) {
        const file = new AttachmentBuilder(Buffer.from(name + ' · ' + title + '\n' + body), { name: detail + '.txt' });
        files.push(file);
        embed.setDescription(lines.slice(0, 5).join('\n') + '\n\n' + lm.getIntl(lang, 'itemDetailFile',
            { count: String(lines.length) }));
    } else {
        embed.setDescription(body || t('itemNoDetailRows'));
    }
    return { embeds: [embed], files, allowedMentions: { parse: [] } };
}
