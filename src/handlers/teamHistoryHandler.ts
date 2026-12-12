/*
    Copyright (C) 2026 Alexander Emanuelsson (alexemanuelol)

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>.

    https://github.com/alexemanuelol/rustplusplus

*/

import type { AppInfo, AppMap_Monument, AppTeamInfo_Member } from 'rustplus-ts';

import type { RustPlusInstance } from '../managers/rustPlusManager';
import {
    HistoryMember, HistoryPoint, MapLabel, MemberState, TeamHistoryStorage, WipeMap
} from '../structures/teamHistoryStorage';
import * as types from '../utils/types';

export const HEARTBEAT_SECONDS = 5 * 60;    /* Online members get a point at least this often, even standing still */
export const GAP_SECONDS = 2 * 60;          /* No poll for this long: the bot was not watching, start new segments */
const TOUCH_SECONDS = 60;
const PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MAX_CONSECUTIVE_FAILURES = 5;

interface LastSeen extends MemberState {
    ts: types.Timestamp;        /* of the last stored point */
    seenTs: types.Timestamp;    /* of the last poll that saw the member there */
}

export interface Tracking {
    lastPollTs?: types.Timestamp;
    members: Map<types.SteamId, LastSeen>;
    names: Map<types.SteamId, string>;
}

interface Session extends Tracking {
    wipeTime: types.Timestamp;
    wipeId: number;
    lastTouchTs: types.Timestamp;
    mapSaved: boolean;
}

export type TrackedMember = Pick<AppTeamInfo_Member, 'steamId' | 'name' | 'x' | 'y' | 'isAlive' | 'isOnline'>;

export interface TeamHistoryOptions {
    minDistance: number;        /* Meters a member must move before a new point is stored */
    retentionDays: number;      /* Wipes idle for longer are deleted (saved ones are kept), 0 keeps everything */
    intervalMs: number;         /* Position-only poll between the main polls, 0 turns it off */
}

type Recorded = Pick<RustPlusInstance, 'guildId' | 'serverId'>;

/*
    Decide which points to store for one poll. A point is stored when a member
    - is seen for the first time (flagged brk: nothing is known about the time before it),
    - changes alive/online state,
    - moves at least minDistance while alive and online,
    - is online and has not had a point for HEARTBEAT_SECONDS.

    Because standing still stores nothing, the last stored point can be older than the previous poll.
    Before storing a change we therefore repeat the old position at the previous poll time (the
    "anchor"), so a replay shows the member waiting there instead of drifting slowly.

    When polling stopped for a while (lost connection) every track is closed with its anchor and
    members start over as first sightings, so a replay does not connect points across the outage.
*/
export function collect(tracking: Tracking, members: TrackedMember[], ts: types.Timestamp, minDistance: number):
    { points: HistoryPoint[], renamed: HistoryMember[] } {
    const points: HistoryPoint[] = [];
    const renamed: HistoryMember[] = [];
    const present = new Set<types.SteamId>();

    const at = (steamId: types.SteamId, { x, y, alive, online }: MemberState, time = ts): HistoryPoint =>
        ({ ts: time, steamId, x, y, alive, online });
    const anchor = (steamId: types.SteamId, last: LastSeen) => {
        if (last.seenTs > last.ts) points.push(at(steamId, last, last.seenTs));
    };

    if (tracking.lastPollTs !== undefined && ts - tracking.lastPollTs > GAP_SECONDS) {
        for (const [steamId, last] of tracking.members) anchor(steamId, last);
        tracking.members.clear();
    }
    tracking.lastPollTs = ts;

    for (const { steamId, name, x, y, isAlive, isOnline } of members) {
        present.add(steamId);
        const current: MemberState = { x, y, alive: isAlive, online: isOnline };
        const last = tracking.members.get(steamId);

        if (tracking.names.get(steamId) !== name) {
            tracking.names.set(steamId, name);
            renamed.push({ steamId, name });
        }

        if (!last) {
            points.push({ ...at(steamId, current), brk: true });
            tracking.members.set(steamId, { ...current, ts, seenTs: ts });
            continue;
        }

        const stateChanged = last.alive !== current.alive || last.online !== current.online;
        const moved = current.alive && current.online &&
            Math.hypot(current.x - last.x, current.y - last.y) >= minDistance;

        if (stateChanged || moved) {
            anchor(steamId, last);
            points.push(at(steamId, current));
            tracking.members.set(steamId, { ...current, ts, seenTs: ts });
        }
        else if (current.online && ts - last.ts >= HEARTBEAT_SECONDS) {
            points.push(at(steamId, last));
            last.ts = last.seenTs = ts;
        }
        else {
            last.seenTs = ts;
        }
    }

    /* Members that left the team: close their track with an offline point. */
    for (const [steamId, last] of tracking.members) {
        if (present.has(steamId)) continue;
        if (last.online) {
            anchor(steamId, last);
            points.push(at(steamId, { ...last, online: false }));
        }
        tracking.members.delete(steamId);
    }

    return { points, renamed };
}

/* Named places of the map. Tunnel entrances are left out, there are too many. */
export function monumentLabels(monuments: AppMap_Monument[],
    nameOf: (monument: AppMap_Monument) => string): MapLabel[] {
    return monuments
        .filter(({ token, isCustomName }) =>
            isCustomName || (token !== 'DungeonBase' && !token.startsWith('train_tunnel')))
        .map(monument => ({ name: nameOf(monument), x: Math.round(monument.x), y: Math.round(monument.y) }));
}

/* Turns team info responses into stored positions. */
export class TeamHistoryRecorder {
    private readonly sessions = new Map<string, Session>();
    private consecutiveFailures = 0;

    constructor(private readonly storage: TeamHistoryStorage, public readonly options: TeamHistoryOptions,
        private readonly warn: (message: string) => void) { }

    private get disabled() { return this.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES; }

    /*
        loadMap is asked for the map of this wipe until it returns one. History is a nice-to-have: a
        failure here must never break polling, so it is only logged.
    */
    public record({ guildId, serverId }: Recorded, info: Pick<AppInfo, 'wipeTime' | 'name' | 'mapSize'>,
        members: TrackedMember[], loadMap: () => WipeMap | undefined) {
        if (this.disabled) return;

        try {
            const ts = Math.floor(Date.now() / 1000);
            const session = this.sessionFor(guildId, serverId, info, ts);

            if (!session.mapSaved) {
                const map = loadMap();
                if (map) {
                    this.storage.saveMap(session.wipeId, map);
                    session.mapSaved = true;
                }
            }

            const { points, renamed } = collect(session, members, ts, this.options.minDistance);
            if (points.length > 0 || renamed.length > 0) {
                this.storage.write(session.wipeId, ts, points, renamed);
                session.lastTouchTs = ts;
            }
            else if (ts - session.lastTouchTs >= TOUCH_SECONDS) {
                this.storage.touch(session.wipeId, ts);
                session.lastTouchTs = ts;
            }

            this.consecutiveFailures = 0;
        }
        catch (error) {
            this.consecutiveFailures += 1;
            this.warn(`Team history not recorded: ${error}${this.disabled ? '. Disabled until restart.' : ''}`);
        }
    }

    private sessionFor(guildId: types.GuildId, serverId: types.ServerId,
        info: Pick<AppInfo, 'wipeTime' | 'name' | 'mapSize'>, ts: types.Timestamp): Session {
        const key = `${guildId}|${serverId}`;
        const known = this.sessions.get(key);
        if (known?.wipeTime === info.wipeTime) return known;

        const wipeId = this.storage.ensureWipe(guildId, serverId, info.wipeTime, info.name, info.mapSize, ts);
        const session: Session = {
            wipeTime: info.wipeTime,
            wipeId,
            lastTouchTs: ts,
            mapSaved: this.storage.hasMap(wipeId),
            members: new Map(),
            names: new Map(this.storage.listMembers(wipeId).map(({ steamId, name }) => [steamId, name]))
        };
        this.sessions.set(key, session);
        return session;
    }

    /* Deletes expired wipes now and every few hours, also while no server is connected. */
    public startPruning(): NodeJS.Timeout {
        this.prune();
        return setInterval(() => this.prune(), PRUNE_INTERVAL_MS).unref();
    }

    public prune() {
        const { retentionDays } = this.options;
        if (retentionDays <= 0) return;

        try {
            const removed = this.storage.prune(Math.floor(Date.now() / 1000) - retentionDays * 24 * 60 * 60);
            for (const [key, { wipeId }] of this.sessions) if (removed.includes(wipeId)) this.sessions.delete(key);
        }
        catch (error) {
            this.warn(`Old team history not deleted: ${error}`);
        }
    }
}
