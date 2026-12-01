import { createHash } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, ComponentType, DiscordAPIError, EmbedBuilder,
    escapeMarkdown, RESTJSONErrorCodes } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm, rustPlusManager as rpm } from '../../index';
import { getBattleMetricsRoster } from '../api/battlemetrics';
import { rustRoster } from '../handlers/rustRoster';
import type { DiscordManager } from '../managers/discordManager';
import type { GuildInstance, Tracker } from '../managers/guildInstanceManager';
import { queueCardUpdate } from './discordMessages';

async function trackerContent(guild: GuildInstance, tracker: Tracker) {
    const lang = guild.generalSettings.language;
    const t = (key: string) => lm.getIntl(lang, key);
    const server = guild.serverInfoMap[tracker.serverId];
    const bmId = tracker.battlemetricsId || server?.battlemetricsId;
    const needsTeam = tracker.teamRoster || tracker.players.some(p => p.steamId);
    const needsPublic = tracker.players.some(p => p.playerId);
    const [team, roster] = await Promise.all([
        needsTeam ? rustRoster(rpm.getInstance(guild.guildId, tracker.serverId), false).then(r => r.team) : undefined,
        needsPublic && bmId ? getBattleMetricsRoster(bmId) : undefined
    ]);
    const members = new Map(team?.members.map(p => [p.steamId, p]));
    const publicNames = new Map(roster?.kind === 'ok' ? roster.players.map(p => [p.id, p.name]) : []);
    const watched = tracker.teamRoster ? [...members.values()].map(p => ({
        name: p.name, steamId: p.steamId, playerId: null
    })) : tracker.players;
    const lines: string[] = [];
    if (needsTeam && !team) lines.push(t('players_noTeam'));
    if (needsPublic && roster?.kind !== 'ok') lines.push(t('players_' + (roster?.kind ?? 'noMapping')));
    if (!watched.length && (!tracker.teamRoster || team)) lines.push(t('trackerEmpty'));
    let length = lines.join('\n').length;
    for (const [index, player] of watched.entries()) {
        const member = player.steamId ? members.get(player.steamId) : undefined;
        const publicName = player.playerId ? publicNames.get(player.playerId) : undefined;
        const status = member ? (member.isOnline ? 'players_online' : 'trackerOffline') :
            publicName !== undefined ? 'players_online' : 'trackerUnknown';
        const label = member?.name || publicName || player.name || player.steamId || player.playerId || t('unknown');
        const text = escapeMarkdown(label.replace(/[\p{C}\s]+/gu, ' ').slice(0, 80)) + ' · ' + t(status);
        if (length + text.length > 4000) {
            lines.push(`… +${watched.length - index}`);
            break;
        }
        lines.push(text);
        length += text.length + 1;
    }
    const source = tracker.teamRoster ? t('trackerTeam') : [needsTeam ? 'Rust+' : '',
        needsPublic && bmId ? 'BattleMetrics #' + bmId : ''].filter(Boolean).join(' · ');
    const footer = [server?.name || tracker.title || tracker.serverId, source].filter(Boolean).join(' · ');
    const embed = new EmbedBuilder().setTitle(tracker.name.slice(0, 256) || t('tracker'))
        .setDescription(lines.join('\n')).setFooter({ text: footer.slice(0, 256) }).setTimestamp();
    const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('Tracker:refresh').setLabel(t('trackerRefresh'))
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('Tracker:delete').setEmoji('🗑️').setLabel(t('trackerDelete'))
            .setStyle(ButtonStyle.Danger));
    return { embeds: [embed], components: [buttons], allowedMentions: { parse: [] } };
}

export function syncTrackerCard(dm: DiscordManager, guildId: string, id: string) {
    return queueCardUpdate(JSON.stringify(['tracker', guildId, id]), async () => {
        const guild = gim.getGuildInstance(guildId);
        const tracker = guild?.trackerMap[id];
        if (!guild || !tracker) return;
        const channelId = guild.guildChannelIds.trackers;
        const channel = channelId && await dm.getChannel(guildId, channelId);
        if (!channel || channel.type !== ChannelType.GuildText || !dm.client.user) {
            throw new Error('Tracker channel unavailable');
        }
        const current = () => guild.guildChannelIds.trackers === channelId && guild.trackerMap[id] === tracker;
        const previous = tracker.messageId;
        let existing;
        if (previous) {
            try {
                existing = await channel.messages.fetch({ message: previous, cache: false, force: true });
            } catch (error) {
                if (!(error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMessage)) {
                    throw error;
                }
            }
        }
        const content = await trackerContent(guild, tracker);
        if (!current()) return;
        const legacyUpdateId = 'TrackerUpdate' + JSON.stringify({ trackerId: id });
        if (existing?.author.id === dm.client.user.id && existing.components.some(row =>
            row.type === ComponentType.ActionRow && row.components.some(button =>
                button.type === ComponentType.Button && 'customId' in button &&
                (button.customId === 'Tracker:refresh' || button.customId === legacyUpdateId)))) {
            await existing.edit(content);
            return;
        }
        const nonce = createHash('sha256').update(JSON.stringify([guildId, id, channelId, previous]))
            .digest('hex').slice(0, 25);
        const message = await channel.send({ ...content, nonce, enforceNonce: true });
        if (!current()) {
            await message.delete();
            return;
        }
        tracker.messageId = message.id;
        if (!gim.updateGuildInstance(guildId)) {
            tracker.messageId = previous;
            await message.delete();
            throw new Error('Could not save tracker message ID');
        }
    });
}
