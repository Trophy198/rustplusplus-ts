import { type ChatInputCommandInteraction, EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { formatItemDuration, ItemLookup, items } from '../handlers/itemLookup';
import type { DiscordManager } from '../managers/discordManager';
import type { Languages } from '../managers/LocaleManager';
import blocks from '../staticFiles/rustlabsBuildingBlocks.json';
import craft from '../staticFiles/rustlabsCraftData.json';
import decay from '../staticFiles/rustlabsDecayData.json';
import despawn from '../staticFiles/rustlabsDespawnData.json';
import other from '../staticFiles/rustlabsOther.json';
import recycling from '../staticFiles/rustlabsRecycleData.json';
import research from '../staticFiles/rustlabsResearchData.json';
import stacks from '../staticFiles/rustlabsStackData.json';
import upkeep from '../staticFiles/rustlabsUpkeepData.json';

const targets = new ItemLookup(stacks, [...Object.keys(other), ...Object.keys(blocks)]);
const decayByKey = { ...decay.items, ...decay.buildingBlocks, ...decay.other };
const upkeepByKey = { ...upkeep.items, ...upkeep.buildingBlocks, ...upkeep.other };

function entry<T extends object>(table: T, key: string): T[keyof T] | undefined {
    return Object.hasOwn(table, key) ? table[key as keyof T] : undefined;
}

function material({ id, quantity }: { id: string, quantity: number | string }) {
    return `${items[id]?.name ?? id} ×${quantity}`;
}

function workbench(id: string) {
    const tier = items[id]?.shortname.match(/^workbench(\d+)$/);
    return tier ? `T${tier[1]}` : items[id]?.name ?? id;
}

function itemCard(lang: Languages, key: string, name: string) {
    const label = (phrase: string) => lm.getIntl(lang, phrase);
    const embed = new EmbedBuilder().setTitle(key === name ? name : `${name} (${key})`);
    const description = items[key]?.description;
    if (description) embed.setDescription(description);
    function field(title: string, value: string) {
        if (value) embed.addFields({ name: title, value, inline: true });
    }

    const health = entry(decayByKey, key);
    if (health) {
        field(label('hp'), String(health.hp));
        const durations = [];
        if (health.decay !== null) durations.push(formatItemDuration(lang, health.decay));
        for (const [property, phrase] of [
            ['decayOutside', 'outside'], ['decayInside', 'inside'], ['decayUnderwater', 'underwater']
        ] as const) {
            const seconds = health[property];
            if (seconds !== null) durations.push(`${label(phrase)}: ${formatItemDuration(lang, seconds)}`);
        }
        field(label('decay'), durations.join('\n'));
    }
    const dropped = entry(despawn, key);
    if (dropped) field(label('despawnTime'), formatItemDuration(lang, dropped.time));
    const stack = entry(stacks, key);
    if (stack) field(label('stackSize'), stack.quantity);
    const maintenance = entry(upkeepByKey, key);
    if (maintenance) field(label('itemUpkeepCost'), maintenance.map(material).join('\n'));

    const recipe = entry(craft, key);
    if (recipe) {
        const tier = recipe.workbench ? ` (${workbench(recipe.workbench)})` : '';
        field(label('craft') + tier, recipe.ingredients.map(material).join('\n'));
    }
    const recycler = entry(recycling, key)?.recycler;
    if (recycler) {
        const yields = recycler.yield.map(row => {
            const chance = row.probability.toLocaleString(lang, { style: 'percent' });
            return row.probability === 1 ? material(row) : `${material(row)} (${chance})`;
        });
        field(label('recycle'), yields.join('\n'));
    }
    const costs = entry(research, key);
    if (costs) {
        const lines = [];
        if (costs.workbench) {
            const { type, scrap, totalScrap } = costs.workbench;
            lines.push(`${workbench(type)}: ${scrap} (${label('total')} ${totalScrap})`);
        }
        if (costs.researchTable !== null) lines.push(`${label('researchTable')}: ${costs.researchTable}`);
        field(`${label('research')} (${label('scrap')})`, lines.join('\n'));
    }
    if (!embed.data.fields?.length) embed.setFooter({ text: label('itemNoStats') });
    return embed;
}

export default {
    name: 'item',
    getData(lang: Languages) {
        return new SlashCommandBuilder().setName('item').setDescription(lm.getIntl(lang, 'commandsItemDesc'))
            .addStringOption(o => o.setName('name').setDescription(lm.getIntl(lang, 'theNameOfTheItem')))
            .addStringOption(o => o.setName('id').setDescription(lm.getIntl(lang, 'theIdOfTheItem')));
    },
    async execute(dm: DiscordManager, interaction: ChatInputCommandInteraction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const guild = interaction.guildId ? gim.getGuildInstance(interaction.guildId) : null;
        if (!guild || !dm.validPermissions(interaction)) {
            await interaction.editReply(lm.getIntl(guild?.generalSettings.language ?? null,
                'errorDescMissingPermission'));
            return false;
        }
        const lang = guild.generalSettings.language;
        const name = interaction.options.getString('name')?.trim();
        const result = targets.resolve(lang, name || interaction.options.getString('id') || '', !name);
        const reply = typeof result === 'string' ? result : { embeds: [itemCard(lang, result.key, result.name)] };
        await interaction.editReply(reply);
        return true;
    }
};
