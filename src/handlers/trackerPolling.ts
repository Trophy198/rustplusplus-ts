import { guildInstanceManager as gim, log } from '../../index';
import { syncTrackerCard, type TrackerPoll } from '../discordUtils/trackerCards';
import type { DiscordManager } from '../managers/discordManager';
import { PublicTrackerAlerts } from './trackerNotifications';
import { TrackerHistory } from '../structures/trackerHistory';
import type { GuildInstance } from '../managers/guildInstanceManager';
import { hasLinkedRoster, recordLinkedRosters } from './publicRosterPoll';

const POLL_INTERVAL_MS = 60_000;
const loops = new WeakMap<DiscordManager, { timer?: NodeJS.Timeout }>();

function hasWork(dm: DiscordManager) {
    if (dm.client.token === null) return false;
    for (const guildId of dm.client.guilds.cache.keys()) {
        const guild = gim.getGuildInstance(guildId);
        if (guild && (Object.keys(guild.trackerMap).length || hasLinkedRoster(guild))) return true;
    }
    return false;
}

export function stopTrackerPolling(dm: DiscordManager) {
    clearTimeout(loops.get(dm)?.timer);
    loops.delete(dm);
}

// One pass at a time across all guilds. A stopped pass cannot rearm a new loop or publish a late read.
export function updateTrackerPolling(dm: DiscordManager) {
    if (!hasWork(dm)) {
        stopTrackerPolling(dm);
        return;
    }
    if (loops.has(dm)) return;
    const loop: { timer?: NodeJS.Timeout } = {};
    const alerts = new PublicTrackerAlerts();
    const history = new TrackerHistory();
    const unsaved = new WeakSet<GuildInstance>();
    loops.set(dm, loop);
    const current = () => loops.get(dm) === loop;
    const schedule = () => {
        loop.timer = setTimeout(run, POLL_INTERVAL_MS);
        loop.timer.unref();
    };
    const run = async () => {
        const active = (guildId: string) => current() && dm.client.isReady() &&
            dm.client.guilds.cache.get(guildId)?.available === true;
        const poll: TrackerPoll = { teams: new Map(), publicRosters: new Map(), teamMembers: new WeakMap(),
            historySamples: new Map(), active };
        try {
            for (const guildId of dm.client.guilds.cache.keys()) {
                const guild = gim.getGuildInstance(guildId);
                if (!guild) continue;
                if (!active(guildId)) {
                    alerts.forget(guild);
                    history.forget(guild);
                    continue;
                }
                const cardsEnabled = !!guild.guildChannelIds.trackers;
                for (const id of cardsEnabled ? Object.keys(guild.trackerMap) : []) {
                    if (!active(guildId)) break;
                    try {
                        await syncTrackerCard(dm, guildId, id, poll);
                    } catch (error) {
                        log.warn(`Could not refresh tracker ${id}: ${error}`, { guildId });
                    }
                }
                if (await recordLinkedRosters(guild, poll, history)) unsaved.add(guild);
                if (active(guildId) && gim.getGuildInstance(guildId) === guild) {
                    if (history.record(guild, poll.historySamples, Math.floor(Date.now() / 1000))) unsaved.add(guild);
                    if (unsaved.has(guild) && gim.updateGuildInstance(guildId)) unsaved.delete(guild);
                } else history.forget(guild);
                poll.historySamples.clear();
                if (cardsEnabled) await alerts.update(dm, guild, poll);
                else alerts.forget(guild);
            }
        } catch (error) {
            log.warn(`Tracker polling failed: ${error}`);
        } finally {
            if (current()) {
                if (hasWork(dm)) schedule();
                else stopTrackerPolling(dm);
            }
        }
    };
    schedule();
}
