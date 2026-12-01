import { z } from 'zod';
import type { PublicRoster } from '../api/battlemetrics';
import type { GuildInstance, Tracker } from '../managers/guildInstanceManager';

const seconds = z.number().int().nonnegative().max(253402300799);
const name = z.string().min(1).max(128);
const eventSchema = z.discriminatedUnion('kind', [
    z.strictObject({ at: seconds, kind: z.enum(['up', 'down']) }),
    z.strictObject({ at: seconds, kind: z.literal('rename'), from: name, to: name })
]);
const EVENT_LIMIT = 100;
const FORMER_PLAYER_LIMIT = 100;
const MAX_INTERVAL_SECONDS = 90;
const rowSchema = z.strictObject({
    source: z.enum(['rust', 'bm']), server: z.string().min(1), id: z.string().min(1), name,
    onlineSeconds: z.number().int().nonnegative(), updatedAt: seconds, lastOnlineAt: seconds.nullable(),
    events: z.array(eventSchema).max(EVENT_LIMIT)
});
export const historySchema = z.array(rowSchema);
export const rosterHistorySchema = z.strictObject({
    server: z.string().regex(/^[1-9]\d{0,19}$/), history: historySchema
}).refine(value => value.history.every(row => row.source === 'bm' && row.server === value.server));
export type TrackerHistoryRow = z.infer<typeof rowSchema>;
export type HistoryObservation = Pick<TrackerHistoryRow, 'source' | 'server' | 'id'> & {
    name?: string; online: boolean; at: number; session: string;
};
export type HistorySample = { observations: HistoryObservation[]; current: () => boolean };
type HistoryOwner = { history?: TrackerHistoryRow[] };
type Baseline = Pick<HistoryObservation, 'at' | 'session' | 'online'> & { since: number; checkedAt: number };

function key(row: Pick<TrackerHistoryRow, 'source' | 'server' | 'id'>) {
    return JSON.stringify([row.source, row.server, row.id]);
}

// Only the live worker carries continuity across two observations. Persisted rows are never session baselines.
export class TrackerHistory {
    private readonly baselines = new WeakMap<HistoryOwner, Map<string, Baseline>>();
    private readonly complete = new WeakMap<HistoryOwner, Baseline>();

    forget(guild: GuildInstance) {
        for (const tracker of Object.values(guild.trackerMap)) this.baselines.delete(tracker);
        for (const server of Object.values(guild.serverInfoMap)) {
            if (server.rosterHistory) this.forgetRoster(server.rosterHistory);
        }
    }

    forgetRoster(owner: HistoryOwner) {
        this.baselines.delete(owner);
        this.complete.delete(owner);
    }

    recordRoster(owner: HistoryOwner, server: string, roster: PublicRoster, now: number) {
        const at = roster.observedAt;
        if (at > now || now - at > MAX_INTERVAL_SECONDS) {
            this.forgetRoster(owner);
            return false;
        }
        const observations: HistoryObservation[] = roster.players.map(p => ({
            source: 'bm', server, id: p.id, name: p.name, online: true, at, session: server
        }));
        const watched = new Set(observations.map(key));
        for (const row of owner.history ?? []) {
            if (!watched.has(key(row))) {
                observations.push({ source: 'bm', server, id: row.id, online: false, at, session: server });
            }
        }
        // A player first seen after a successful roster check was absent from that previous public list.
        const absent = this.complete.get(owner);
        this.complete.set(owner, { online: false, session: server, at, since: now, checkedAt: now });
        return this.apply(owner, observations, watched, now, absent);
    }

    record(guild: GuildInstance, samples: Map<Tracker, HistorySample>, now: number) {
        let changed = false;
        for (const tracker of Object.values(guild.trackerMap)) {
            const sample = samples.get(tracker);
            if (!sample?.current()) {
                this.baselines.delete(tracker);
                continue;
            }
            const watched = new Set(sample.observations.map(key));
            const bm = tracker.battlemetricsId || guild.serverInfoMap[tracker.serverId]?.battlemetricsId;
            for (const player of tracker.players) {
                if (player.steamId) {
                    watched.add(key({ source: 'rust', server: tracker.serverId, id: player.steamId }));
                }
                if (bm && player.playerId) watched.add(key({ source: 'bm', server: bm, id: player.playerId }));
            }
            if (this.apply(tracker, sample.observations, watched, now)) changed = true;
        }
        return changed;
    }

    private apply(owner: HistoryOwner, observations: HistoryObservation[], watched: Set<string>,
        now: number, absent?: Baseline) {
        const previous = this.baselines.get(owner);
        const next = new Map<string, Baseline>();
        this.baselines.set(owner, next);
        const rows = new Map(owner.history?.map(row => [key(row), row]));
        let modified = false;
        for (const obs of observations) {
            if (!Number.isSafeInteger(obs.at) || obs.at < 0 || obs.at > now ||
                now - obs.at > MAX_INTERVAL_SECONDS) continue;
            const id = key(obs);
            if (next.has(id)) continue;
            const last = previous?.get(id) ?? absent;
            const existing = rows.get(id);
            if ((existing && obs.at < existing.updatedAt) || (last && obs.at < last.at)) continue;
            const continuous = last && last.session === obs.session && obs.at - last.at <= MAX_INTERVAL_SECONDS &&
                now - last.checkedAt <= MAX_INTERVAL_SECONDS;
            const since = continuous && last.online === obs.online ? last.since : now;
            next.set(id, { at: obs.at, session: obs.session, online: obs.online, since, checkedAt: now });
            const seenName = obs.name?.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 128);
            if (!existing && !seenName) continue;
            const row: TrackerHistoryRow = existing ?? {
                source: obs.source, server: obs.server, id: obs.id, name: seenName ?? obs.id,
                onlineSeconds: 0, lastOnlineAt: null, updatedAt: obs.at, events: [] };
            const events: TrackerHistoryRow['events'] = [];
            if (continuous && last.online !== obs.online) {
                events.push({ at: obs.at, kind: obs.online ? 'up' : 'down' });
            }
            if (seenName && row.name !== seenName) {
                events.push({ at: obs.at, kind: 'rename', from: row.name, to: seenName });
            }
            if (existing && !events.length && (!obs.online || obs.at === row.lastOnlineAt)) continue;
            if (continuous && last.online && obs.online) {
                row.onlineSeconds += Math.max(0, obs.at - Math.max(last.since, last.at, row.lastOnlineAt ?? 0));
            }
            if (events.length) row.events = [...row.events, ...events].slice(-EVENT_LIMIT);
            if (seenName) row.name = seenName;
            if (obs.online) row.lastOnlineAt = obs.at;
            row.updatedAt = obs.at;
            rows.set(id, row);
            modified = true;
        }
        if (!modified && rows.size <= watched.size + FORMER_PLAYER_LIMIT) return false;
        const current: TrackerHistoryRow[] = [], former: TrackerHistoryRow[] = [];
        for (const [id, row] of rows) {
            if (watched.has(id)) current.push(row);
            else former.push(row);
        }
        former.sort((a, b) => b.updatedAt - a.updatedAt);
        owner.history = current.concat(former.slice(0, FORMER_PLAYER_LIMIT));
        return true;
    }
}
