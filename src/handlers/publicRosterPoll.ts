import { guildInstanceManager as gim } from '../../index';
import { getBattleMetricsRoster } from '../api/battlemetrics';
import type { TrackerPoll } from '../discordUtils/trackerCards';
import type { GuildInstance } from '../managers/guildInstanceManager';
import type { TrackerHistory } from '../structures/trackerHistory';

export function readPublicRoster(id: string, pass?: Map<string, ReturnType<typeof getBattleMetricsRoster>>) {
    const existing = pass?.get(id);
    if (existing) return existing;
    const read = getBattleMetricsRoster(id);
    pass?.set(id, read);
    return read;
}

export function hasLinkedRoster(guild: GuildInstance) {
    return !!process.env.RPP_BATTLEMETRICS_TOKEN?.trim() &&
        Object.values(guild.serverInfoMap).some(server => server.battlemetricsId);
}

export async function recordLinkedRosters(guild: GuildInstance, poll: TrackerPoll, history: TrackerHistory) {
    let changed = false;
    const active = () => poll.active(guild.guildId) && gim.getGuildInstance(guild.guildId) === guild;
    for (const [id, server] of Object.entries(guild.serverInfoMap)) {
        if (!active()) break;
        const bm = server.battlemetricsId;
        if (!bm) continue;
        const previous = server.rosterHistory;
        const roster = await readPublicRoster(bm, poll.publicRosters);
        if (!active() || guild.serverInfoMap[id] !== server || server.battlemetricsId !== bm ||
            server.rosterHistory !== previous) continue;
        if (roster.kind !== 'ok') {
            if (previous) history.forgetRoster(previous);
            continue;
        }
        const scope = previous?.server === bm ? previous : { server: bm, history: [] };
        if (scope !== previous) {
            server.rosterHistory = scope;
            changed = true;
        }
        if (history.recordRoster(scope, bm, roster, Math.floor(Date.now() / 1000))) changed = true;
    }
    return changed;
}
