import { type ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm, rustPlusManager as rpm } from '../../index';
import { formatUptime } from '../handlers/uptime';
import type { DiscordManager } from '../managers/discordManager';
import type { Languages } from '../managers/LocaleManager';

export default {
    name: 'uptime',
    getData(language: Languages) {
        return new SlashCommandBuilder().setName('uptime').setDescription(lm.getIntl(language, 'commandsUptimeDesc'))
            .addSubcommand(s => s.setName('bot').setDescription(lm.getIntl(language, 'commandsUptimeBotDesc')))
            .addSubcommand(s => s.setName('server').setDescription(lm.getIntl(language, 'commandsUptimeServerDesc')));
    },
    async execute(dm: DiscordManager, interaction: ChatInputCommandInteraction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const guild = interaction.guildId ? gim.getGuildInstance(interaction.guildId) : null;
        if (!guild || !dm.validPermissions(interaction)) {
            await interaction.editReply(lm.getIntl(guild?.generalSettings.language ?? null,
                'errorDescMissingPermission'));
            return false;
        }
        const language = guild.generalSettings.language;
        if (interaction.options.getSubcommand() === 'bot') {
            await interaction.editReply(formatUptime(language, 'bot', dm.readySinceMs));
            return true;
        }
        let serverId = guild.serverToView;
        if (!serverId) {
            const active = Object.keys(guild.serverInfoMap).filter(id => guild.serverInfoMap[id].active);
            if (active.length > 1) {
                await interaction.editReply(lm.getIntl(language, 'players_selectServer'));
                return false;
            }
            serverId = active[0] ?? null;
        }
        const server = serverId && guild.serverInfoMap[serverId]?.active ?
            rpm.getInstance(guild.guildId, serverId) : null;
        await interaction.editReply(formatUptime(language, 'uptimeConnection', server?.connectedSinceMs ?? null));
        return true;
    }
};
