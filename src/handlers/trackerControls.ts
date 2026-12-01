import { ActionRowBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle,
    type ButtonInteraction, type ModalSubmitInteraction } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm, log } from '../../index';
import { battleMetricsId } from '../api/battlemetrics';
import { syncTrackerCard } from '../discordUtils/trackerCards';
import { trackerHistoryReply } from '../discordUtils/trackerHistory';
import type { DiscordManager } from '../managers/discordManager';
import type { Tracker } from '../managers/guildInstanceManager';
import { updateTrackerPolling } from './trackerPolling';

export async function handleTrackerControl(dm: DiscordManager,
    interaction: ButtonInteraction | ModalSubmitInteraction) {
    const guild = interaction.guildId ? gim.getGuildInstance(interaction.guildId) : null;
    const action = interaction.customId;
    const lang = guild?.generalSettings.language ?? null;
    const t = (key: string) => lm.getIntl(lang, key);
    const flags = MessageFlags.Ephemeral;
    const requiresAdmin = action !== 'Tracker:refresh' && action !== 'Tracker:history';
    if (!guild || !dm.validPermissions(interaction, requiresAdmin)) {
        await interaction.reply({ content: t('errorDescMissingPermission'), flags });
        return false;
    }
    const source = interaction.message?.id;
    const serverEntry = () => source && interaction.channelId === guild.guildChannelIds.servers ?
        Object.entries(guild.serverInfoMap).find(([, value]) => value.messageId === source) : undefined;
    if (action === 'Tracker:create' && interaction.isButton() && serverEntry()) {
        const name = new TextInputBuilder().setCustomId('name').setLabel(t('trackerName')).setRequired(true)
            .setMaxLength(80).setStyle(TextInputStyle.Short);
        const players = new TextInputBuilder().setCustomId('players').setLabel(t('trackerIds')).setRequired(false)
            .setStyle(TextInputStyle.Paragraph).setPlaceholder(t('trackerIdsHint'));
        const rows = [name, players].map(input => new ActionRowBuilder<TextInputBuilder>().addComponents(input));
        await interaction.showModal(new ModalBuilder().setCustomId(action).setTitle(t('createTrackerCap'))
            .addComponents(...rows));
        return true;
    }
    await interaction.deferReply({ flags });
    const finish = async (key: string, ok = false) => {
        await interaction.editReply(t(key));
        return ok;
    };
    let id: string;
    if (action === 'Tracker:create' && interaction.isModalSubmit()) {
        const entry = serverEntry();
        if (!entry) return finish('trackerStale');
        const [serverId, server] = entry;
        const name = interaction.fields.getTextInputValue('name').trim();
        const ids = [...new Set(interaction.fields.getTextInputValue('players').split(/[\s,]+/).filter(Boolean))];
        if (!name || name.length > 80 || ids.some(p => !battleMetricsId.test(p))) return finish('trackerInvalid');
        id = interaction.id;
        if (!guild.trackerMap[id]) {
            const tracker: Tracker = { name, serverId, battlemetricsId: null, teamRoster: !ids.length,
                title: server.name, image: server.img, clanTag: '', everyone: false, inGame: false,
                players: ids.map(playerId => ({ playerId, steamId: null, name: null })), messageId: null };
            guild.trackerMap[id] = tracker;
            if (!gim.updateGuildInstance(guild.guildId)) {
                delete guild.trackerMap[id];
                return finish('errorDescUnknownError');
            }
            updateTrackerPolling(dm);
        }
    } else {
        const entry = source && interaction.channelId === guild.guildChannelIds.trackers &&
            Object.entries(guild.trackerMap).find(([, tracker]) => tracker.messageId === source);
        if (!entry || !interaction.isButton()) return finish('trackerStale');
        const [key, tracker] = entry;
        id = key;
        if (action === 'Tracker:history') {
            await interaction.editReply(trackerHistoryReply(guild, tracker));
            return true;
        }
        if (action === 'Tracker:delete') {
            delete guild.trackerMap[id];
            if (!gim.updateGuildInstance(guild.guildId)) {
                guild.trackerMap[id] = tracker;
                return finish('errorDescUnknownError');
            }
            try {
                await interaction.message.delete();
            } catch (error) {
                guild.trackerMap[id] = tracker;
                if (!gim.updateGuildInstance(guild.guildId)) {
                    log.warn(`Could not restore tracker ${id} after Discord deletion failed: ${error}`,
                        { guildId: guild.guildId });
                }
                return finish('errorDescUnknownError');
            }
            updateTrackerPolling(dm);
            return finish('trackerRemoved', true);
        }
        const setting = /^Tracker:(everyone|inGame):(on|off)$/.exec(action);
        if (setting) {
            const key = setting[1] as 'everyone' | 'inGame';
            const prior = tracker[key];
            tracker[key] = setting[2] === 'on';
            if (prior !== tracker[key] && !gim.updateGuildInstance(guild.guildId)) {
                tracker[key] = prior;
                return finish('errorDescUnknownError');
            }
        } else if (action !== 'Tracker:refresh') return finish('trackerStale');
    }
    try {
        await syncTrackerCard(dm, guild.guildId, id);
    } catch (error) {
        log.warn(`Could not update tracker ${id}: ${error}`, { guildId: guild.guildId });
        return finish('trackerSyncFailed');
    }
    return finish('trackerUpdated', true);
}
