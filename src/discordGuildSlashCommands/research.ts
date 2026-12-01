import { type ChatInputCommandInteraction, EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { lookupResearch } from '../handlers/research';
import type { DiscordManager } from '../managers/discordManager';
import type { Languages } from '../managers/LocaleManager';

export default {
    name: 'research',
    getData(lang: Languages) {
        return new SlashCommandBuilder().setName('research').setDescription(lm.getIntl(lang, 'commandsResearchDesc'))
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
        const query = name || interaction.options.getString('id') || '';
        const result = lookupResearch(lang, query, !name);
        if (typeof result === 'string') {
            await interaction.editReply(result);
        } else {
            const embed = new EmbedBuilder().setTitle(result.name)
                .addFields({ name: lm.getIntl(lang, 'scrap'), value: result.lines.join('\n') });
            await interaction.editReply({ embeds: [embed] });
        }
        return true;
    }
};
