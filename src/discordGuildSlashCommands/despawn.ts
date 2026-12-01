import { type ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { lookupDespawn } from '../handlers/despawn';
import type { DiscordManager } from '../managers/discordManager';
import type { Languages } from '../managers/LocaleManager';

export default {
    name: 'despawn',
    getData(lang: Languages) {
        return new SlashCommandBuilder().setName('despawn').setDescription(lm.getIntl(lang, 'commandsDespawnDesc'))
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
        const name = interaction.options.getString('name')?.trim();
        const query = name || interaction.options.getString('id') || '';
        await interaction.editReply(lookupDespawn(guild.generalSettings.language, query, !name));
        return true;
    }
};
