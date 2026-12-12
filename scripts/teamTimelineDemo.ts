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

/*
    Team timeline demo: fills a throw-away history database with simulated movement for two Discord
    servers and serves the web page, so it can be tried without a Discord bot or a Rust server.

        npm run timeline-demo            ->  http://localhost:3111/login?g=1001 (code 1111)
                                             http://localhost:3111/login?g=1002 (code 2222)

    Nothing in data/ is touched: the demo lives in a temporary folder and is rebuilt on every start.
*/

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';

import { collect, Tracking } from '../src/handlers/teamHistoryHandler';
import type { GuildInstance } from '../src/managers/guildInstanceManager';
import { TeamHistoryStorage } from '../src/structures/teamHistoryStorage';
import { WebAuth } from '../src/web/webAuth';
import { createWebServer } from '../src/web/webServer';

const PORT = Number(process.env.DEMO_PORT ?? '') || 3111;
const MAP_SIZE = 4500, MAP_PIXELS = 1500, OCEAN_MARGIN = 150;
const POLL_SECONDS = 2, DAYS = 3, RUN_SPEED = 5.5;

const DEMO_GUILDS = [
    { id: '1001', code: '1111', server: 'Demo Alpha', land: '#5f6b3f', base: [1601, 3692],
        team: ['Helen', 'EKAWA', 'Smeq', 'Bogar', 'Kim'] },
    { id: '1002', code: '2222', server: 'Demo Bravo', land: '#8a7a52', base: [3100, 900],
        team: ['Nova', 'Rook', 'Juno'] }
];
const PLACES: [string, number, number][] = [
    ['Launch Site', 3894, 1060], ['Airfield', 1976, 2899], ['Power Plant', 3534, 3173], ['Outpost', 2899, 1832],
    ['Harbor', 1255, 627], ['Bandit Camp', 2394, 2322], ['The Dome', 1096, 2755], ['Lighthouse', 844, 4053],
    ['Train Yard', 2394, 1399], ['Ferry Terminal', 3822, 4197]
];

let seed = 20261129;
function random(from: number, to: number) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return from + seed / 2147483648 * (to - from);
}

type Step = { kind: 'wait' | 'roam' | 'respawn', seconds: number } | { kind: 'go', x: number, y: number } |
    { kind: 'die' };

/* One member's scripted life, advanced by the poll clock. */
class Agent {
    public x: number;
    public y: number;
    public isAlive = true;
    public isOnline = false;
    private plan: Step[] = [];
    private readonly sessions: [number, number][] = [];

    constructor(public readonly steamId: string, public readonly name: string, index: number,
        private readonly base: number[], startTs: number) {
        [this.x, this.y] = base;
        for (let day = 0; day < DAYS; day++) {
            const begin = startTs + day * 86400 + random(1, 5) * 3600 + index * 900;
            this.sessions.push([begin, begin + random(2.5, 6) * 3600]);
        }
    }

    private goHome() { [this.x, this.y] = this.base; }

    private planTrip() {
        if (Math.hypot(this.x - this.base[0], this.y - this.base[1]) > 30) {
            this.plan.push({ kind: 'go', x: this.base[0], y: this.base[1] });
            return;
        }
        const [, x, y] = PLACES[Math.floor(random(0, PLACES.length))];
        this.plan.push({ kind: 'wait', seconds: random(3, 14) * 60 },
            { kind: 'go', x: x + random(-60, 60), y: y + random(-60, 60) },
            { kind: 'roam', seconds: random(2, 9) * 60 });
        if (random(0, 1) < 0.22) this.plan.push({ kind: 'die' });
    }

    public step(ts: number) {
        this.isOnline = this.sessions.some(([from, to]) => ts >= from && ts < to);
        if (!this.isOnline) { this.plan = []; return; }
        if (this.plan.length === 0) {
            if (!this.isAlive) { this.isAlive = true; this.goHome(); }
            this.planTrip();
        }

        const step = this.plan[0];
        if (step.kind === 'go') {
            const dx = step.x - this.x, dy = step.y - this.y, stride = RUN_SPEED * POLL_SECONDS;
            if (Math.hypot(dx, dy) <= stride) { this.x = step.x; this.y = step.y; this.plan.shift(); return; }
            const angle = Math.atan2(dy, dx) + random(-0.25, 0.25);
            this.x += Math.cos(angle) * stride;
            this.y += Math.sin(angle) * stride;
        }
        else if (step.kind === 'die') {
            this.isAlive = false;
            this.plan = [{ kind: 'respawn', seconds: random(20, 70) }];
        }
        else {
            if (step.kind === 'roam' && random(0, 1) < 0.1) { this.x += random(-25, 25); this.y += random(-25, 25); }
            step.seconds -= POLL_SECONDS;
            if (step.seconds > 0) return;
            this.plan.shift();
            if (step.kind === 'respawn') { this.isAlive = true; this.goHome(); }
        }
    }
}

/* A made-up island, so that the two servers are easy to tell apart. */
function drawMap(land: string): Buffer {
    const canvas = createCanvas(MAP_PIXELS, MAP_PIXELS);
    const ctx = canvas.getContext('2d');
    const middle = MAP_PIXELS / 2;
    ctx.fillStyle = '#1d4a5c';
    ctx.fillRect(0, 0, MAP_PIXELS, MAP_PIXELS);
    ctx.fillStyle = land;
    ctx.beginPath();
    const phase = random(0, 6);
    for (let angle = 0; angle < Math.PI * 2; angle += 0.02) {
        const radius = middle - OCEAN_MARGIN + 40 * Math.sin(angle * 3 + phase) + 18 * Math.sin(angle * 11);
        ctx.lineTo(middle + Math.cos(angle) * radius, middle + Math.sin(angle) * radius);
    }
    ctx.fill();
    return canvas.toBuffer('image/jpeg');
}

function seedGuild(storage: TeamHistoryStorage, guild: typeof DEMO_GUILDS[number], now: number) {
    const startTs = now - DAYS * 86400;
    const wipeId = storage.ensureWipe(guild.id, `demo-${guild.id}`, startTs - 3600, guild.server, MAP_SIZE, startTs);
    storage.saveMap(wipeId, {
        image: drawMap(guild.land), width: MAP_PIXELS, height: MAP_PIXELS, oceanMargin: OCEAN_MARGIN,
        monuments: PLACES.map(([name, x, y]) => ({ name, x, y }))
    });

    // Not real Steam ids, so no profile pictures are looked up.
    const agents = guild.team.map((name, index) =>
        new Agent(`demo-${guild.id}-${index}`, name, index, guild.base, startTs));
    const tracking: Tracking = { members: new Map(), names: new Map() };
    const outage = startTs + 2.15 * 86400;      /* the bot loses its connection for 25 minutes */

    for (let ts = startTs; ts <= now; ts += POLL_SECONDS) {
        for (const agent of agents) agent.step(ts);
        if (ts >= outage && ts < outage + 25 * 60) continue;
        const { points, renamed } = collect(tracking, agents, ts, 3);
        storage.write(wipeId, ts, points, renamed);
    }
    storage.touch(wipeId, now);
}

function main() {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'rpp-team-timeline-demo-'));
    process.on('exit', () => fs.rmSync(directory, { recursive: true, force: true }));
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit());

    const storage = new TeamHistoryStorage(directory);
    const guilds = new Map<string, Pick<GuildInstance, 'webPassword' | 'webSetupNoticeDone'>>(
        DEMO_GUILDS.map(({ id }) => [id, {}]));
    const auth = new WebAuth({
        getGuildInstance: id => guilds.get(id), updateGuildInstance: () => true
    }, directory);

    const now = Math.floor(Date.now() / 1000);
    for (const guild of DEMO_GUILDS) {
        seedGuild(storage, guild, now);
        auth.setPassword(guild.id, guild.code, null);
    }

    createWebServer({
        auth, storage, log: console,
        fetchAvatar: async () => null,
        noCodeText: () => 'No code is set for this Discord server yet.',
        onCodeLocked: async guildId => console.log(`[demo] Discord notice: code of guild ${guildId} locked`)
    }).listen(PORT, '127.0.0.1', () => {
        for (const { id, code, server } of DEMO_GUILDS) {
            console.log(`[demo] ${server}: http://localhost:${PORT}/login?g=${id} (code ${code})`);
        }
    });
}

main();
