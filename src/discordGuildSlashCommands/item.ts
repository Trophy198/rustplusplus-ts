import { type ChatInputCommandInteraction, EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { formatItemDuration, ItemLookup, items, workbenchTier } from '../handlers/itemLookup';
import { formatRecycleYield, recycleYield } from '../handlers/recycle';
import { researchCostLines } from '../handlers/research';
import type { DiscordManager } from '../managers/discordManager';
import type { Languages } from '../managers/LocaleManager';
import blocks from '../staticFiles/rustlabsBuildingBlocks.json';
import craft from '../staticFiles/rustlabsCraftData.json';
import decay from '../staticFiles/rustlabsDecayData.json';
import despawn from '../staticFiles/rustlabsDespawnData.json';
import other from '../staticFiles/rustlabsOther.json';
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
        const tier = recipe.workbench ? ` (${workbenchTier(recipe.workbench)})` : '';
        field(label('craft') + tier, recipe.ingredients.map(material).join('\n'));
    }
    const yields = recycleYield(key, 'recycler');
    if (yields) field(label('recycle'), yields.map(row => formatRecycleYield(lang, row)).join('\n'));
    const costs = researchCostLines(lang, key);
    if (costs.length) field(`${label('research')} (${label('scrap')})`, costs.join('\n'));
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
