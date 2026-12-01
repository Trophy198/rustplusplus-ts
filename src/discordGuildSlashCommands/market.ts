import { type ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm, rustPlusManager as rpm } from '../../index';
import { searchMarket } from '../handlers/market';
import type { DiscordManager } from '../managers/discordManager';
import type { Languages } from '../managers/LocaleManager';

export default {
    name: 'market',
    getData(lang: Languages) {
        return new SlashCommandBuilder().setName('market').setDescription(lm.getIntl(lang, 'marketSearchDesc'))
            .addSubcommand(s => s.setName('search').setDescription(lm.getIntl(lang, 'marketSearchDesc'))
                .addStringOption(o => o.setName('order').setDescription(lm.getIntl(lang, 'marketOrderSide'))
                    .addChoices(...['all', 'sell', 'buy'].map(value => ({ name: value, value }))))
                .addStringOption(o => o.setName('name').setDescription(lm.getIntl(lang, 'theNameOfTheItem')))
                .addStringOption(o => o.setName('id').setDescription(lm.getIntl(lang, 'theIdOfTheItem'))));
    },
    async execute(dm: DiscordManager, interaction: ChatInputCommandInteraction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const guild = interaction.guildId ? gim.getGuildInstance(interaction.guildId) : null;
        if (!guild || !dm.validPermissions(interaction)) {
            await interaction.editReply(lm.getIntl(guild?.generalSettings.language ?? null,
                'errorDescMissingPermission'));
            return false;
        }
        const active = Object.keys(guild.serverInfoMap).filter(id => guild.serverInfoMap[id].active);
        const id = guild.serverToView ?? (active.length === 1 ? active[0] : null);
        const lang = guild.generalSettings.language;
        if (!id && active.length > 1) {
            await interaction.editReply(lm.getIntl(lang, 'players_selectServer'));
            return false;
        }
        const server = id && guild.serverInfoMap[id]?.active ? rpm.getInstance(guild.guildId, id) : null;
        const name = interaction.options.getString('name')?.trim();
        const query = name || interaction.options.getString('id') || '';
        const rows = searchMarket(lang, server, interaction.options.getString('order') ?? 'all', query, 8, !name);
        await interaction.editReply({ content: rows.join('\n'), allowedMentions: { parse: [] } });
        return true;
    }
};
