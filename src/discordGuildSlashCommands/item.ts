import { type ChatInputCommandInteraction, EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { formatItemDuration, formatMaterial, ItemLookup, items, workbenchTier } from '../handlers/itemLookup';
import { formatRecycleYield, recycleYield } from '../handlers/recycle';
import { researchCostLines } from '../handlers/research';
import { itemDetails } from '../handlers/itemDetails';
import { itemStackSize } from '../handlers/stack';
import { upkeepMaterials } from '../handlers/upkeep';
import type { DiscordManager } from '../managers/discordManager';
import type { Languages } from '../managers/LocaleManager';
import blocks from '../staticFiles/rustlabsBuildingBlocks.json';
import craft from '../staticFiles/rustlabsCraftData.json';
import decay from '../staticFiles/rustlabsDecayData.json';
import despawn from '../staticFiles/rustlabsDespawnData.json';
import other from '../staticFiles/rustlabsOther.json';
import stacks from '../staticFiles/rustlabsStackData.json';

const targets = new ItemLookup(stacks, [...Object.keys(other), ...Object.keys(blocks)]);
const decayByKey = { ...decay.items, ...decay.buildingBlocks, ...decay.other };

function entry<T extends object>(table: T, key: string): T[keyof T] | undefined {
    return Object.hasOwn(table, key) ? table[key as keyof T] : undefined;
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
    const stack = itemStackSize(key);
    if (stack) field(label('stackSize'), stack);
    const maintenance = upkeepMaterials(key);
    if (maintenance.length) field(label('itemUpkeepCost'), maintenance.join('\n'));

    const recipe = entry(craft, key);
    if (recipe) {
        const tier = recipe.workbench ? ` (${workbenchTier(recipe.workbench)})` : '';
        field(label('craft') + tier, recipe.ingredients.map(formatMaterial).join('\n'));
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
            .addStringOption(o => o.setName('id').setDescription(lm.getIntl(lang, 'theIdOfTheItem')))
            .addStringOption(o => o.setName('detail').setDescription(lm.getIntl(lang, 'itemDetailChoice')).addChoices(
                { name: lm.getIntl(lang, 'itemDurability'), value: 'durability' },
                { name: lm.getIntl(lang, 'itemSmelting'), value: 'smelting' }))
            .addStringOption(o => o.setName('filter').setDescription(lm.getIntl(lang, 'itemDetailFilter'))
                .setMaxLength(80));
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
        const detail = interaction.options.getString('detail');
        const filter = interaction.options.getString('filter') ?? '';
        if (typeof result === 'string') await interaction.editReply(result);
        else if (detail === 'durability' || detail === 'smelting') {
            await interaction.editReply(await itemDetails(lang, result.key, result.name, detail, filter));
        } else if (filter) await interaction.editReply(lm.getIntl(lang, 'itemChooseDetail'));
        else await interaction.editReply({ embeds: [itemCard(lang, result.key, result.name)] });
        return true;
    }
};
