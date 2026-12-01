import { createHash } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, ComponentType, DiscordAPIError, EmbedBuilder,
    escapeMarkdown, RESTJSONErrorCodes } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm, rustPlusManager as rpm } from '../../index';
import { getBattleMetricsRoster } from '../api/battlemetrics';
import { rustRoster } from '../handlers/rustRoster';
import type { DiscordManager } from '../managers/discordManager';
import type { GuildInstance, Tracker } from '../managers/guildInstanceManager';
import { queueCardUpdate } from './discordMessages';
import type { HistoryObservation, HistorySample } from '../structures/trackerHistory';

export interface TrackerPoll {
    teams: Map<string, ReturnType<typeof rustRoster>>;
    publicRosters: Map<string, ReturnType<typeof getBattleMetricsRoster>>;
    teamMembers: WeakMap<Tracker, ReadonlySet<string>>;
    historySamples: Map<Tracker, HistorySample>;
    active: (guildId: string) => boolean;
}

const published = new WeakMap<Tracker, { channel: string; message: string; digest: string; verified: number }>();
const VERIFY_MESSAGE_MS = 15 * 60_000;

function readOnce<T>(cache: Map<string, Promise<T>> | undefined, key: string, read: () => Promise<T>) {
    const cached = cache?.get(key);
    if (cached) return cached;
    const result = read();
    cache?.set(key, result);
    return result;
}

function teamSource(guild: GuildInstance, serverId: string) {
    const server = guild.serverInfoMap[serverId];
    const instance = rpm.getInstance(guild.guildId, serverId);
    const requester = server?.requesterSteamId;
    const pair = requester ? guild.pairingDataMap[serverId]?.[requester] : undefined;
    // A pairing or relay session can change while a pass is visiting another guild or waiting on Discord.
    const key = JSON.stringify([guild.guildId, serverId, server?.active, requester,
        pair?.valid ? pair.playerToken : null, instance?.sessionId, instance?.connectionStatus,
        instance?.connectedRelayAccount]);
    return { instance, key };
}

async function trackerContent(guild: GuildInstance, tracker: Tracker, poll?: TrackerPoll) {
    const lang = guild.generalSettings.language;
    const t = (key: string) => lm.getIntl(lang, key);
    const server = guild.serverInfoMap[tracker.serverId];
    const publicServer = () => tracker.battlemetricsId || guild.serverInfoMap[tracker.serverId]?.battlemetricsId;
    const bmId = publicServer();
    const needsTeam = tracker.teamRoster || tracker.players.some(p => p.steamId);
    const needsPublic = tracker.players.some(p => p.playerId);
    const source = needsTeam ? teamSource(guild, tracker.serverId) : undefined;
    const [rust, roster] = await Promise.all([
        source ? readOnce(poll?.teams, source.key, () => rustRoster(source.instance, false)) : undefined,
        needsPublic && bmId ? readOnce(poll?.publicRosters, bmId, () => getBattleMetricsRoster(bmId)) : undefined
    ]);
    const team = rust?.team;
    const members = new Map(team?.members.map(p => [p.steamId, p]));
    if (poll && team && needsPublic) poll.teamMembers.set(tracker, new Set(members.keys()));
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
    const sourceLabel = tracker.teamRoster ? t('trackerTeam') : [needsTeam ? 'Rust+' : '',
        needsPublic && bmId ? 'BattleMetrics #' + bmId : ''].filter(Boolean).join(' · ');
    const footer = [server?.name || tracker.title || tracker.serverId, sourceLabel].filter(Boolean).join(' · ');
    const embed = new EmbedBuilder().setTitle(tracker.name.slice(0, 256) || t('tracker'))
        .setDescription(lines.join('\n')).setFooter({ text: footer.slice(0, 256) });
    const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('Tracker:refresh').setLabel(t('trackerRefresh'))
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('Tracker:history').setLabel(t('trackerHistory'))
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('Tracker:everyone:' + (tracker.everyone ? 'off' : 'on'))
            .setLabel(t(tracker.everyone ? 'trackerEveryoneOn' : 'trackerEveryoneOff'))
            .setStyle(tracker.everyone ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('Tracker:inGame:' + (tracker.inGame ? 'off' : 'on'))
            .setLabel(t(tracker.inGame ? 'trackerGameOn' : 'trackerGameOff'))
            .setStyle(tracker.inGame ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('Tracker:delete').setEmoji('🗑️').setLabel(t('trackerDelete'))
            .setStyle(ButtonStyle.Danger));
    const sourceCurrent = () => (!needsPublic || publicServer() === bmId) &&
        (!source || teamSource(guild, tracker.serverId).key === source.key);
    if (poll) {
        const observations: HistoryObservation[] = [];
        for (const player of watched) {
            const member = player.steamId ? members.get(player.steamId) : undefined;
            if (member && source && rust?.observedAt !== undefined) {
                observations.push({ source: 'rust', server: tracker.serverId, id: member.steamId, name: member.name,
                    online: member.isOnline, at: rust.observedAt, session: source.key });
            } else if (player.playerId && bmId && roster?.kind === 'ok' && (!player.steamId || (team && !member))) {
                observations.push({ source: 'bm', server: bmId, id: player.playerId,
                    name: publicNames.get(player.playerId), online: publicNames.has(player.playerId),
                    at: roster.observedAt, session: bmId });
            }
        }
        poll.historySamples.set(tracker, { observations, current: sourceCurrent });
    }
    return { content: { embeds: [embed], components: [buttons], allowedMentions: { parse: [] } }, sourceCurrent };
}

export function syncTrackerCard(dm: DiscordManager, guildId: string, id: string, poll?: TrackerPoll) {
    return queueCardUpdate(JSON.stringify(['tracker', guildId, id]), async () => {
        const guild = gim.getGuildInstance(guildId);
        const tracker = guild?.trackerMap[id];
        if (!guild || !tracker || (poll && !poll.active(guildId))) return;
        const channelId = guild.guildChannelIds.trackers;
        if (!channelId) throw new Error('Tracker channel unavailable');
        const current = () => gim.getGuildInstance(guildId) === guild &&
            guild.guildChannelIds.trackers === channelId && guild.trackerMap[id] === tracker;
        const { content, sourceCurrent } = await trackerContent(guild, tracker, poll);
        const canPublish = () => current() && sourceCurrent() && (!poll || poll.active(guildId));
        if (!canPublish()) return;
        const digest = createHash('sha256').update(JSON.stringify(content)).digest('hex');
        const previous = tracker.messageId;
        const last = published.get(tracker);
        const unchanged = last && last.channel === channelId && last.message === previous && last.digest === digest;
        if (poll && unchanged && Date.now() - last.verified < VERIFY_MESSAGE_MS) return;
        const channel = await dm.getChannel(guildId, channelId);
        if (!channel || channel.type !== ChannelType.GuildText || !dm.client.user) {
            throw new Error('Tracker channel unavailable');
        }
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
        if (!canPublish()) return;
        content.embeds[0].setTimestamp();
        const legacyUpdateId = 'TrackerUpdate' + JSON.stringify({ trackerId: id });
        if (existing?.author.id === dm.client.user.id && existing.components.some(row =>
            row.type === ComponentType.ActionRow && row.components.some(button =>
                button.type === ComponentType.Button && 'customId' in button &&
                (button.customId === 'Tracker:refresh' || button.customId === legacyUpdateId)))) {
            if (!poll || !unchanged) await existing.edit(content);
            published.set(tracker, { channel: channelId, message: existing.id, digest, verified: Date.now() });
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
        published.set(tracker, { channel: channelId, message: message.id, digest, verified: Date.now() });
    }, !!poll);
}
