import { AttachmentBuilder, ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder,
    escapeMarkdown } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm, log } from '../../index';
import { captureCamera } from '../handlers/camera';
import { selectedServer } from './leader';
import type { DiscordManager } from '../managers/discordManager';
import type { Languages } from '../managers/LocaleManager';

const busy = new Set<string>();

export default {
    name: 'camera',
    getData(lang: Languages) {
        return new SlashCommandBuilder().setName('camera').setDescription(lm.getIntl(lang, 'commandsCameraDesc'))
            .addStringOption(o => o.setName('id').setDescription(lm.getIntl(lang, 'commandsCameraIdDesc'))
                .setRequired(true).setMaxLength(64))
            .addStringOption(o => o.setName('server').setDescription(lm.getIntl(lang, 'groupServer'))
                .setAutocomplete(true));
    },
    async execute(dm: DiscordManager, interaction: ChatInputCommandInteraction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const guild = interaction.guildId && gim.getGuildInstance(interaction.guildId);
        const text = (key: string, parameters: Record<string, string> = {}) =>
            lm.getIntl(guild ? guild.generalSettings.language : null, key, parameters);
        if (!guild || !dm.validPermissions(interaction)) {
            await interaction.editReply(text('errorDescMissingPermission'));
            return false;
        }
        const serverId = selectedServer(guild, interaction.options.getString('server'));
        if (!serverId) {
            await interaction.editReply(text('cameraOffline'));
            return false;
        }
        if (busy.has(guild.guildId)) {
            await interaction.editReply(text('cameraBusy'));
            return false;
        }
        const camera = interaction.options.getString('id', true).trim();
        const name = escapeMarkdown(camera);
        busy.add(guild.guildId);
        try {
            const result = await captureCamera(guild, serverId, camera, log);
            if (!('image' in result)) {
                await interaction.editReply({
                    content: text(result.phrase, { camera: name, error: result.error }), allowedMentions: { parse: [] }
                });
                return false;
            }
            await interaction.editReply({
                content: `**${name}** · ${escapeMarkdown(guild.serverInfoMap[serverId].name)} · ` +
                    `<t:${Math.floor(Date.now() / 1000)}:T>`,
                files: [new AttachmentBuilder(result.image, { name: 'camera.png' })], allowedMentions: { parse: [] }
            });
            return true;
        } finally {
            busy.delete(guild.guildId);
        }
    }
};
