import { guildInstanceManager as gim, log } from '../../index';
import { syncTrackerCard, type TrackerPoll } from '../discordUtils/trackerCards';
import type { DiscordManager } from '../managers/discordManager';
import { PublicTrackerAlerts } from './trackerNotifications';

const POLL_INTERVAL_MS = 60_000;
const loops = new WeakMap<DiscordManager, { timer?: NodeJS.Timeout }>();

function hasTrackers(dm: DiscordManager) {
    if (dm.client.token === null) return false;
    for (const guildId of dm.client.guilds.cache.keys()) {
        const guild = gim.getGuildInstance(guildId);
        if (guild && Object.keys(guild.trackerMap).length) return true;
    }
    return false;
}

export function stopTrackerPolling(dm: DiscordManager) {
    clearTimeout(loops.get(dm)?.timer);
    loops.delete(dm);
}

// One pass at a time across all guilds. A stopped pass cannot rearm a new loop or publish a late read.
export function updateTrackerPolling(dm: DiscordManager) {
    if (!hasTrackers(dm)) {
        stopTrackerPolling(dm);
        return;
    }
    if (loops.has(dm)) return;
    const loop: { timer?: NodeJS.Timeout } = {};
    const alerts = new PublicTrackerAlerts();
    loops.set(dm, loop);
    const current = () => loops.get(dm) === loop;
    const schedule = () => {
        loop.timer = setTimeout(run, POLL_INTERVAL_MS);
        loop.timer.unref();
    };
    const run = async () => {
        const active = (guildId: string) => current() && dm.client.isReady() &&
            dm.client.guilds.cache.get(guildId)?.available === true;
        const poll: TrackerPoll = { teams: new Map(), publicRosters: new Map(), teamMembers: new WeakMap(), active };
        try {
            for (const guildId of dm.client.guilds.cache.keys()) {
                const guild = gim.getGuildInstance(guildId);
                if (!guild) continue;
                if (!active(guildId) || !guild.guildChannelIds.trackers) {
                    alerts.forget(guild);
                    continue;
                }
                for (const id of Object.keys(guild.trackerMap)) {
                    if (!active(guildId)) break;
                    try {
                        await syncTrackerCard(dm, guildId, id, poll);
                    } catch (error) {
                        log.warn(`Could not refresh tracker ${id}: ${error}`, { guildId });
                    }
                }
                await alerts.update(dm, guild, poll);
            }
        } catch (error) {
            log.warn(`Tracker polling failed: ${error}`);
        } finally {
            if (current()) {
                if (hasTrackers(dm)) schedule();
                else stopTrackerPolling(dm);
            }
        }
    };
    schedule();
}
