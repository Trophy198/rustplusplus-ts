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

import * as fs from 'node:fs';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import * as types from '../utils/types';

const STATE_ALIVE = 1;
const STATE_ONLINE = 2;
const STATE_BREAK = 4; /* Nothing is known between the previous point and this one */

export interface MemberState {
    x: number;
    y: number;
    alive: boolean;
    online: boolean;
}

export interface HistoryPoint extends MemberState {
    ts: types.Timestamp;
    steamId: types.SteamId;
    brk?: boolean;
}

export interface HistoryMember {
    steamId: types.SteamId;
    name: string;
    avatar?: string | null;
}

export interface MapLabel {
    name: string;
    x: number;
    y: number;
}

export interface WipeMap {
    image: Uint8Array;  /* The JPEG Rust+ sent, without markers */
    width: number;
    height: number;
    oceanMargin: number;
    monuments: MapLabel[];
}

export interface HistoryWipe {
    id: number;
    guildId: types.GuildId;
    serverId: types.ServerId;
    wipeTime: types.Timestamp;
    serverName: string | null;
    mapSize: number | null;
    mapWidth: number | null;
    mapHeight: number | null;
    oceanMargin: number | null;
    firstTs: types.Timestamp;
    lastTs: types.Timestamp;
    hasMap: boolean;
}

export interface HistoryTrack {
    ts: number[];
    x: number[];
    y: number[];
    state: number[];
}

export interface SavedTimeline {
    id: number;
    wipeId: number;
    name: string;
    fromTs: types.Timestamp;
    toTs: types.Timestamp;
    createdAt: types.Timestamp;
    guildId: types.GuildId;
}

const WIPE_COLUMNS = `id, guild_id AS guildId, server_id AS serverId, wipe_time AS wipeTime,
    server_name AS serverName, map_size AS mapSize, map_width AS mapWidth, map_height AS mapHeight,
    ocean_margin AS oceanMargin, first_ts AS firstTs, last_ts AS lastTs`;
const SAVED_COLUMNS = `s.id, s.wipe_id AS wipeId, s.name, s.from_ts AS fromTs, s.to_ts AS toTs,
    s.created_at AS createdAt, w.guild_id AS guildId`;

/*
    Team member positions over time, one "wipe" (guild + server + wipe time) at a time.

    Timestamps are unix seconds. Positions are world coordinates as reported by Rust+ (0..mapSize).
    Only changes are stored (see teamHistoryHandler.ts), plus a heartbeat for online members. A point
    flagged "brk" starts a new track segment: the bot was not watching this member before it.

    Each wipe keeps its own copy of the map, so that old wipes can still be replayed on the right one.
*/
export class TeamHistoryStorage {
    private readonly db: DatabaseSync;
    private readonly mapsPath: string;
    private readonly sql: ReturnType<TeamHistoryStorage['prepareStatements']>;

    constructor(directory: string) {
        this.mapsPath = path.join(directory, 'teamHistoryMaps');
        fs.mkdirSync(this.mapsPath, { recursive: true });

        this.db = new DatabaseSync(path.join(directory, 'teamHistory.sqlite'));
        this.db.exec(`
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;

            CREATE TABLE IF NOT EXISTS team_wipe (
                id INTEGER PRIMARY KEY,
                guild_id TEXT NOT NULL,
                server_id TEXT NOT NULL,
                wipe_time INTEGER NOT NULL,
                server_name TEXT,
                map_size INTEGER,
                map_width INTEGER,
                map_height INTEGER,
                ocean_margin INTEGER,
                monuments TEXT,
                first_ts INTEGER NOT NULL,
                last_ts INTEGER NOT NULL,
                UNIQUE (guild_id, server_id, wipe_time)
            );

            CREATE TABLE IF NOT EXISTS team_position (
                wipe_id INTEGER NOT NULL,
                ts INTEGER NOT NULL,
                steam_id TEXT NOT NULL,
                x REAL NOT NULL,
                y REAL NOT NULL,
                state INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS team_position_wipe_ts ON team_position (wipe_id, ts);

            CREATE TABLE IF NOT EXISTS team_member (
                wipe_id INTEGER NOT NULL,
                steam_id TEXT NOT NULL,
                name TEXT NOT NULL,
                avatar TEXT,
                PRIMARY KEY (wipe_id, steam_id)
            );

            /* Named parts of a wipe that somebody chose to keep. A wipe with one is never pruned. */
            CREATE TABLE IF NOT EXISTS team_saved (
                id INTEGER PRIMARY KEY,
                wipe_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                from_ts INTEGER NOT NULL,
                to_ts INTEGER NOT NULL,
                created_at INTEGER NOT NULL
            );
        `);
        this.sql = this.prepareStatements();
    }

    private prepareStatements() {
        const db = this.db;
        return {
            upsertWipe: db.prepare(`
                INSERT INTO team_wipe (guild_id, server_id, wipe_time, server_name, map_size, first_ts, last_ts)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(guild_id, server_id, wipe_time)
                DO UPDATE SET server_name = excluded.server_name, map_size = excluded.map_size,
                    last_ts = excluded.last_ts
                RETURNING id
            `),
            touchWipe: db.prepare('UPDATE team_wipe SET last_ts = ? WHERE id = ?'),
            setWipeMap: db.prepare(`
                UPDATE team_wipe SET map_width = ?, map_height = ?, ocean_margin = ?, monuments = ? WHERE id = ?
            `),
            listWipes: db.prepare(`SELECT ${WIPE_COLUMNS} FROM team_wipe ORDER BY last_ts DESC`),
            getWipe: db.prepare(`SELECT ${WIPE_COLUMNS} FROM team_wipe WHERE id = ?`),
            getMonuments: db.prepare('SELECT monuments FROM team_wipe WHERE id = ?'),
            insertPosition: db.prepare(`
                INSERT INTO team_position (wipe_id, ts, steam_id, x, y, state) VALUES (?, ?, ?, ?, ?, ?)
            `),
            listPositions: db.prepare(`
                SELECT ts, steam_id AS steamId, x, y, state FROM team_position WHERE wipe_id = ? ORDER BY ts, rowid
            `),
            upsertMember: db.prepare(`
                INSERT INTO team_member (wipe_id, steam_id, name) VALUES (?, ?, ?)
                ON CONFLICT(wipe_id, steam_id) DO UPDATE SET name = excluded.name
            `),
            listMembers: db.prepare('SELECT steam_id AS steamId, name, avatar FROM team_member WHERE wipe_id = ?'),
            setAvatar: db.prepare('UPDATE team_member SET avatar = ? WHERE wipe_id = ? AND steam_id = ?'),
            findAvatar: db.prepare(`
                SELECT avatar FROM team_member WHERE steam_id = ? AND avatar IS NOT NULL LIMIT 1
            `),
            listSaved: db.prepare(`
                SELECT ${SAVED_COLUMNS} FROM team_saved s JOIN team_wipe w ON w.id = s.wipe_id
                ORDER BY s.created_at DESC, s.id DESC
            `),
            getSaved: db.prepare(`
                SELECT ${SAVED_COLUMNS} FROM team_saved s JOIN team_wipe w ON w.id = s.wipe_id WHERE s.id = ?
            `),
            countSaved: db.prepare(`
                SELECT COUNT(*) AS n FROM team_saved s JOIN team_wipe w ON w.id = s.wipe_id WHERE w.guild_id = ?
            `),
            insertSaved: db.prepare(`
                INSERT INTO team_saved (wipe_id, name, from_ts, to_ts, created_at) VALUES (?, ?, ?, ?, ?)
            `),
            deleteSaved: db.prepare('DELETE FROM team_saved WHERE id = ?'),
            listOldWipes: db.prepare(`
                SELECT id FROM team_wipe WHERE last_ts < ? AND id NOT IN (SELECT wipe_id FROM team_saved)
            `),
            deletePositions: db.prepare('DELETE FROM team_position WHERE wipe_id = ?'),
            deleteMembers: db.prepare('DELETE FROM team_member WHERE wipe_id = ?'),
            deleteWipe: db.prepare('DELETE FROM team_wipe WHERE id = ?')
        };
    }

    public close() {
        this.db.close();
    }

    private transaction(work: () => void) {
        this.db.exec('BEGIN');
        try {
            work();
            this.db.exec('COMMIT');
        }
        catch (error) {
            this.db.exec('ROLLBACK');
            throw error;
        }
    }

    /* Returns the wipe id, creating the wipe on first use. */
    public ensureWipe(guildId: types.GuildId, serverId: types.ServerId, wipeTime: types.Timestamp,
        serverName: string, mapSize: number, ts: types.Timestamp): number {
        const row = this.sql.upsertWipe.get(guildId, serverId, wipeTime, serverName, mapSize, ts, ts);
        return Number(row!.id);
    }

    public touch(wipeId: number, ts: types.Timestamp) {
        this.sql.touchWipe.run(ts, wipeId);
    }

    public mapPath(wipeId: number): string {
        return path.join(this.mapsPath, `${wipeId}.jpg`);
    }

    public hasMap(wipeId: number): boolean {
        return fs.existsSync(this.mapPath(wipeId));
    }

    public saveMap(wipeId: number, map: WipeMap) {
        fs.writeFileSync(this.mapPath(wipeId), map.image);
        this.sql.setWipeMap.run(map.width, map.height, map.oceanMargin, JSON.stringify(map.monuments), wipeId);
    }

    /* members: only the new or renamed ones. */
    public write(wipeId: number, ts: types.Timestamp, points: HistoryPoint[], members: HistoryMember[] = []) {
        if (points.length === 0 && members.length === 0) return;

        this.transaction(() => {
            for (const point of points) {
                const state = (point.alive ? STATE_ALIVE : 0) | (point.online ? STATE_ONLINE : 0) |
                    (point.brk ? STATE_BREAK : 0);
                this.sql.insertPosition.run(wipeId, point.ts, point.steamId, point.x, point.y, state);
            }
            for (const member of members) this.sql.upsertMember.run(wipeId, member.steamId, member.name);
            this.sql.touchWipe.run(ts, wipeId);
        });
    }

    private toWipe(row: object): HistoryWipe {
        const wipe = row as Omit<HistoryWipe, 'hasMap'>;
        return { ...wipe, hasMap: this.hasMap(wipe.id) };
    }

    public listWipes(): HistoryWipe[] {
        return this.sql.listWipes.all().map(row => this.toWipe(row));
    }

    public getWipe(wipeId: number): HistoryWipe | null {
        const row = this.sql.getWipe.get(wipeId);
        return row ? this.toWipe(row) : null;
    }

    public listMonuments(wipeId: number): MapLabel[] {
        const stored = this.sql.getMonuments.get(wipeId)?.monuments;
        return typeof stored === 'string' ? JSON.parse(stored) as MapLabel[] : [];
    }

    public listMembers(wipeId: number): HistoryMember[] {
        return this.sql.listMembers.all(wipeId).map(row => ({ ...row }) as unknown as HistoryMember);
    }

    /* Avatar already known for this steamId in any wipe, or null. */
    public findAvatar(steamId: types.SteamId): string | null {
        return (this.sql.findAvatar.get(steamId)?.avatar as string | undefined) ?? null;
    }

    public setAvatar(wipeId: number, steamId: types.SteamId, avatar: string) {
        this.sql.setAvatar.run(avatar, wipeId, steamId);
    }

    /*
        Whole wipe as parallel arrays per member, sorted by time.
        state bits: 1 alive, 2 online, 4 break. Positions are rounded to 0.1 m to keep the payload small.
    */
    public loadTracks(wipeId: number): Record<types.SteamId, HistoryTrack> {
        const tracks: Record<types.SteamId, HistoryTrack> = {};
        for (const row of this.sql.listPositions.iterate(wipeId)) {
            const { ts, steamId, x, y, state } = row as unknown as
                { ts: number, steamId: string, x: number, y: number, state: number };
            const track = tracks[steamId] ??= { ts: [], x: [], y: [], state: [] };
            track.ts.push(ts);
            track.x.push(Math.round(x * 10) / 10);
            track.y.push(Math.round(y * 10) / 10);
            track.state.push(state);
        }
        return tracks;
    }

    public listSaved(): SavedTimeline[] {
        return this.sql.listSaved.all().map(row => ({ ...row }) as unknown as SavedTimeline);
    }

    public getSaved(savedId: number): SavedTimeline | null {
        const row = this.sql.getSaved.get(savedId);
        return row ? { ...row } as unknown as SavedTimeline : null;
    }

    public countSaved(guildId: types.GuildId): number {
        return Number(this.sql.countSaved.get(guildId)!.n);
    }

    /* Keep [fromTs, toTs] of a wipe under a name. Returns the new id. */
    public addSaved(wipeId: number, name: string, fromTs: types.Timestamp, toTs: types.Timestamp): number {
        const result = this.sql.insertSaved.run(wipeId, name, fromTs, toTs, Math.floor(Date.now() / 1000));
        return Number(result.lastInsertRowid);
    }

    public deleteSaved(savedId: number) {
        this.sql.deleteSaved.run(savedId);
    }

    /*
        Removes wipes that have had no activity since olderThanTs, except the ones something was saved
        from. Returns the ids of the removed wipes.
    */
    public prune(olderThanTs: types.Timestamp): number[] {
        const wipeIds = this.sql.listOldWipes.all(olderThanTs).map(row => Number(row.id));
        for (const wipeId of wipeIds) {
            fs.rmSync(this.mapPath(wipeId), { force: true });
            this.transaction(() => {
                this.sql.deletePositions.run(wipeId);
                this.sql.deleteMembers.run(wipeId);
                this.sql.deleteWipe.run(wipeId);
            });
        }
        return wipeIds;
    }
}
