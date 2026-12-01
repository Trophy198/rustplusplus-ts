import { type ChatInputCommandInteraction, EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { lookupCraft } from '../handlers/craft';
import type { DiscordManager } from '../managers/discordManager';
import type { Languages } from '../managers/LocaleManager';

export default {
    name: 'craft',
    getData(lang: Languages) {
        return new SlashCommandBuilder().setName('craft').setDescription(lm.getIntl(lang, 'commandsCraftDesc'))
            .addStringOption(o => o.setName('name').setDescription(lm.getIntl(lang, 'theNameOfTheItem')))
            .addStringOption(o => o.setName('id').setDescription(lm.getIntl(lang, 'theIdOfTheItem')))
            .addIntegerOption(o => o.setName('quantity').setMinValue(1)
                .setDescription(lm.getIntl(lang, 'commandsCraftQuantityDesc')));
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
        const query = name || interaction.options.getString('id') || '';
        const result = lookupCraft(lang, query, interaction.options.getInteger('quantity') ?? 1, !name);
        if (typeof result === 'string') {
            await interaction.editReply(result);
        } else {
            const embed = new EmbedBuilder().setTitle(result.title).setDescription(result.ingredients.join('\n'))
                .addFields({ name: lm.getIntl(lang, 'time'), value: result.time });
            await interaction.editReply({ embeds: [embed] });
        }
        return true;
    }
};
