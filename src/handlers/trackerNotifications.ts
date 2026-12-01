import { randomBytes } from 'node:crypto';
import { EmbedBuilder } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm, rustPlusManager as rpm, log } from '../../index';
import { getBattleMetricsRoster } from '../api/battlemetrics';
import type { TrackerPoll } from '../discordUtils/trackerCards';
import type { DiscordManager } from '../managers/discordManager';
import type { GuildInstance, Tracker } from '../managers/guildInstanceManager';
import { ConnectionStatus } from '../managers/rustPlusManager';

export function teamTrackers(guild: GuildInstance, serverId: string, steamId: string) {
    return Object.values(guild.trackerMap).filter(t => t.serverId === serverId &&
        (t.teamRoster || t.players.some(p => p.steamId === steamId)));
}

export function trackerCaption(guild: GuildInstance, trackers: Tracker[]) {
    const names = [...new Set(trackers.map(t => t.name))].join(', ');
    return lm.getIntl(guild.generalSettings.language, 'trackerAlertLists', { names });
}

type Watch = { serverId: string; bmId: string; playerId: string; trackers: Map<string, Tracker> };
type Observation = { listed: boolean; name: string; trackers: Set<Tracker>; pendingNonce?: string };
function publicWatches(guild: GuildInstance, poll: TrackerPoll) {
    const watches = new Map<string, Watch>();
    for (const [id, tracker] of Object.entries(guild.trackerMap)) {
        const server = guild.serverInfoMap[tracker.serverId];
        const bmId = tracker.battlemetricsId || server?.battlemetricsId;
        if (!server || !bmId || tracker.teamRoster) continue;
        for (const { playerId, steamId } of tracker.players) {
            // Dual-ID watches prefer the Rust+ signal when the Steam ID is a teammate.
            if (!playerId || (steamId && poll.teamMembers.get(tracker)?.has(steamId) !== false)) continue;
            const key = JSON.stringify([tracker.serverId, bmId, playerId]);
            const watch = watches.get(key) ?? { serverId: tracker.serverId, bmId, playerId, trackers: new Map() };
            watch.trackers.set(id, tracker);
            watches.set(key, watch);
        }
    }
    return watches;
}

// The worker owns these baselines. Its first successful sample for a watch is always silent.
export class PublicTrackerAlerts {
    private readonly samples = new WeakMap<GuildInstance, Map<string, Observation>>();

    forget(guild: GuildInstance) { this.samples.delete(guild); }

    public async update(dm: DiscordManager, guild: GuildInstance, poll: TrackerPoll) {
        const previous = this.samples.get(guild);
        const next = new Map<string, Observation>();
        this.samples.set(guild, next);
        const namesByServer = new Map<string, Map<string, string> | null>();
        const current = () => poll.active(guild.guildId) && gim.getGuildInstance(guild.guildId) === guild;

        for (const [key, watch] of publicWatches(guild, poll)) {
            if (!current()) { this.forget(guild); return; }
            if (!namesByServer.has(watch.bmId)) {
                // A busy manual refresh may have occupied the card's queue. Share that server's cached request.
                const read = poll.publicRosters.get(watch.bmId) ?? getBattleMetricsRoster(watch.bmId);
                poll.publicRosters.set(watch.bmId, read);
                const roster = await read;
                namesByServer.set(watch.bmId, roster.kind === 'ok' ?
                    new Map(roster.players.map(p => [p.id, p.name])) : null);
            }
            if (!current()) { this.forget(guild); return; }
            const names = namesByServer.get(watch.bmId);
            if (!names) continue; // A gap in coverage starts a new baseline.
            const currentWatchers = () => [...watch.trackers].filter(([id, tracker]) =>
                guild.trackerMap[id] === tracker && guild.serverInfoMap[watch.serverId] &&
                (tracker.battlemetricsId || guild.serverInfoMap[watch.serverId]?.battlemetricsId) === watch.bmId)
                .map(([, tracker]) => tracker);
            const watchers = currentWatchers();
            if (!watchers.length) continue;
            const last = previous?.get(key);
            const listed = names.has(watch.playerId);
            const name = names.get(watch.playerId) ?? last?.name ?? watch.playerId;
            const sample: Observation = { name, listed, trackers: new Set(watchers) };
            next.set(key, sample);
            if (!last || !watchers.some(t => last.trackers.has(t))) continue;
            const nonce = last.listed === listed ? last.pendingNonce : randomBytes(12).toString('hex');
            if (!nonce) continue;
            sample.pendingNonce = nonce;
            const text = lm.getIntl(guild.generalSettings.language, listed ? 'trackerPublicJoined' :
                'trackerPublicLeft', { name, id: watch.playerId });
            const caption = trackerCaption(guild, watchers);
            const everyone = watchers.some(t => t.everyone);
            const embed = new EmbedBuilder().setTitle(text.slice(0, 256)).setDescription(caption.slice(0, 4096))
                .setFooter({ text: (guild.serverInfoMap[watch.serverId]?.name || watch.serverId).slice(0, 256) })
                .setTimestamp();
            try {
                const sent = await dm.sendUpdateMessage(guild.guildId, { embeds: [embed], nonce, enforceNonce: true,
                    content: everyone ? '@everyone' : '', allowedMentions: { parse: everyone ? ['everyone'] : [] } },
                guild.guildChannelIds.activity);
                if (!sent) continue;
                delete sample.pendingNonce;
                const gameWatchers = current() ? currentWatchers().filter(t => t.inGame) : [];
                if (gameWatchers.length) {
                    const instance = rpm.getInstance(guild.guildId, watch.serverId);
                    if (instance?.connectionStatus === ConnectionStatus.Connected) {
                        instance.inGameTeamChatQueueMessage(text + ' · ' + trackerCaption(guild, gameWatchers));
                    }
                }
            } catch (error) {
                log.warn(`Could not deliver tracker notification: ${error}`, { guildId: guild.guildId });
            }
        }
    }
}
