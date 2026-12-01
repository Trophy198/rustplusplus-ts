import { type ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { lookupDecay } from '../handlers/decay';
import type { DiscordManager } from '../managers/discordManager';
import type { Languages } from '../managers/LocaleManager';

export default {
    name: 'decay',
    getData(lang: Languages) {
        return new SlashCommandBuilder().setName('decay').setDescription(lm.getIntl(lang, 'commandsDecayDesc'))
            .addStringOption(o => o.setName('name').setDescription(lm.getIntl(lang, 'decayTargetName')))
            .addStringOption(o => o.setName('id').setDescription(lm.getIntl(lang, 'theIdOfTheItem')))
            .addIntegerOption(o => o.setName('hp').setMinValue(0).setDescription(lm.getIntl(lang, 'currentItemHp')));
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
        await interaction.editReply(lookupDecay(guild.generalSettings.language, query,
            interaction.options.getInteger('hp'), !name));
        return true;
    }
};
