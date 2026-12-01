import { type ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { lookupUpkeep } from '../handlers/upkeep';
import type { DiscordManager } from '../managers/discordManager';
import type { Languages } from '../managers/LocaleManager';

export default {
    name: 'upkeep',
    getData(lang: Languages) {
        return new SlashCommandBuilder().setName('upkeep').setDescription(lm.getIntl(lang, 'commandsUpkeepDesc'))
            .addStringOption(o => o.setName('name').setDescription(lm.getIntl(lang, 'upkeepTargetName')))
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
        const name = interaction.options.getString('name')?.trim();
        const query = name || interaction.options.getString('id') || '';
        await interaction.editReply(lookupUpkeep(guild.generalSettings.language, query, !name));
        return true;
    }
};
