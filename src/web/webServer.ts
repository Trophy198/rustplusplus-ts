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
import * as http from 'node:http';
import * as path from 'node:path';
import * as zlib from 'node:zlib';

import type { WebPassword } from '../managers/guildInstanceManager';
import { TeamHistoryStorage } from '../structures/teamHistoryStorage';
import * as types from '../utils/types';
import { loginPage } from './loginPage';
import { canSee, hasAnyAccess, isGuildId, WebAccess, WebAuth } from './webAuth';

const PUBLIC_PATH = path.join(__dirname, 'public');
const MAX_BODY_LENGTH = 4096;
const MAX_SAVED_PER_GUILD = 100;
const MAX_SAVED_NAME_LENGTH = 60;
const AVATAR_TIMEOUT_MS = 6000;

export interface WebServerOptions {
    auth: WebAuth;
    storage: TeamHistoryStorage;
    log: { info(message: string): void, warn(message: string): void, error(message: string): void };
    /* Profile picture address of a Steam account, or null. */
    fetchAvatar(steamId: types.SteamId): Promise<string | null>;
    /* What to show instead of the login form while a guild has no code. */
    noCodeText(guildId: types.GuildId): string;
    /* A guild's code was discarded after too many wrong attempts. record is what it was. */
    onCodeLocked(guildId: types.GuildId, record: WebPassword): Promise<unknown>;
}

type Request = http.IncomingMessage;
type Response = http.ServerResponse;

export function createWebServer(options: WebServerOptions): http.Server {
    const web = new WebHandler(options);
    return http.createServer((req, res) => {
        web.handle(req, res).catch(error => {
            if (!req.destroyed) options.log.error(`[web] ${req.method} ${req.url?.split('?')[0]} failed: ${error}`);
            if (res.headersSent) res.destroy();
            else sendJson(req, res, 500, { error: 'Internal error.' });
        });
    });
}

class WebHandler {
    constructor(private readonly options: WebServerOptions) { }

    public async handle(req: Request, res: Response): Promise<void> {
        const [url, query = ''] = (req.url ?? '/').split('?');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Referrer-Policy', 'same-origin');

        if (url === '/login') return this.login(req, res, new URLSearchParams(query).get('g') ?? '');
        if (url === '/logout') return redirect(res, '/login', WebAuth.logoutCookie());

        const access = this.options.auth.getAccess(req);
        if (!hasAnyAccess(access)) {
            if (url.startsWith('/api/') || url.startsWith('/map/')) {
                return sendJson(req, res, 401, { error: 'Login required.' });
            }
            return redirect(res, '/login');
        }

        if (url === '/') return redirect(res, '/timeline');
        if (url === '/timeline') {
            return streamFile(res, path.join(PUBLIC_PATH, 'timeline.html'), 'text/html; charset=utf-8', 'no-cache');
        }
        if (url === '/api/history/saved' && req.method === 'POST') return this.save(req, res, access);
        return this.history(req, res, url, access);
    }

    /* Team timeline: recorded team member positions (see teamHistoryHandler.ts). */
    private async history(req: Request, res: Response, url: string, access: WebAccess): Promise<void> {
        const { storage } = this.options;
        const notFound = () => sendJson(req, res, 404, { error: 'Not found.' });

        const savedMatch = url.match(/^\/api\/history\/saved\/(\d{1,15})$/);
        if (savedMatch) {
            const saved = storage.getSaved(Number(savedMatch[1]));
            if (!saved || !canSee(access, saved.guildId)) return notFound();
            if (req.method !== 'DELETE') return sendJson(req, res, 200, saved);
            storage.deleteSaved(saved.id);
            return sendJson(req, res, 200, { deleted: saved.id });
        }

        if (req.method !== 'GET') return sendJson(req, res, 405, { error: 'Method not allowed.' });

        if (url === '/api/history/wipes') {
            return sendJson(req, res, 200, storage.listWipes().filter(wipe => canSee(access, wipe.guildId)));
        }
        if (url === '/api/history/saved') {
            return sendJson(req, res, 200, storage.listSaved().filter(saved => canSee(access, saved.guildId)));
        }

        const mapMatch = url.match(/^\/map\/history\/(\d{1,15})$/);
        const match = mapMatch ?? url.match(/^\/api\/history\/wipe\/(\d{1,15})(\/avatars)?$/);
        const wipe = match ? storage.getWipe(Number(match[1])) : null;
        if (!match || !wipe || !canSee(access, wipe.guildId)) return notFound();

        if (mapMatch) {
            return sendMap(req, res, storage.mapPath(wipe.id));
        }
        if (match[2]) return sendJson(req, res, 200, await this.avatars(wipe.id));

        return sendJson(req, res, 200, {
            wipe: { ...wipe, monuments: storage.listMonuments(wipe.id) },
            members: storage.listMembers(wipe.id),
            tracks: storage.loadTracks(wipe.id)
        });
    }

    /* Keep a named part of a wipe: POST { wipeId, name, fromTs, toTs } as JSON. */
    private async save(req: Request, res: Response, access: WebAccess): Promise<void> {
        const { storage } = this.options;
        const refuse = (error: string) => sendJson(req, res, 400, { error });

        // Other websites cannot send this type without asking first, which also covers trusted loopback requests.
        if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) return refuse('Could not save.');

        const body = await readBody(req);
        let input: { wipeId?: unknown, name?: unknown, fromTs?: unknown, toTs?: unknown } | null;
        try { input = JSON.parse(body); }
        catch { return refuse('Could not save.'); }

        const wipeId = Number(input?.wipeId);
        const wipe = Number.isSafeInteger(wipeId) ? storage.getWipe(wipeId) : null;
        if (!input || !wipe || !canSee(access, wipe.guildId)) return sendJson(req, res, 404, { error: 'Not found.' });

        const name = typeof input.name === 'string' ? input.name.trim().slice(0, MAX_SAVED_NAME_LENGTH) : '';
        const fromTs = Math.max(wipe.firstTs, Math.floor(Number(input.fromTs)));
        const toTs = Math.min(wipe.lastTs, Math.ceil(Number(input.toTs)));
        if (!name) return refuse('Give it a name.');
        if (!(toTs > fromTs)) return refuse('Nothing to save in that range.');
        if (storage.countSaved(wipe.guildId) >= MAX_SAVED_PER_GUILD) {
            return refuse(`Only ${MAX_SAVED_PER_GUILD} recordings can be saved. Delete one first.`);
        }

        return sendJson(req, res, 200, storage.getSaved(storage.addSaved(wipe.id, name, fromTs, toTs)));
    }

    /* Steam profile pictures for the members of a wipe. Looked up once per steamId, then kept in the database. */
    private async avatars(wipeId: number): Promise<Record<types.SteamId, string>> {
        const { storage } = this.options;
        const avatars: Record<types.SteamId, string> = {};
        await Promise.all(storage.listMembers(wipeId).map(async ({ steamId, avatar: known }) => {
            const avatar = known ?? storage.findAvatar(steamId) ?? await this.lookUpAvatar(steamId);
            if (!avatar) return;
            if (avatar !== known) storage.setAvatar(wipeId, steamId, avatar);
            avatars[steamId] = avatar;
        }));
        return avatars;
    }

    private async lookUpAvatar(steamId: types.SteamId): Promise<string | null> {
        if (!/^\d{17}$/.test(steamId)) return null;
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<null>(resolve => { timer = setTimeout(resolve, AVATAR_TIMEOUT_MS, null); });
        const avatar = await Promise.race([this.options.fetchAvatar(steamId).catch(() => null), timeout]);
        clearTimeout(timer);
        return avatar && /^https:\/\/[\w./-]+$/.test(avatar) ? avatar : null;
    }

    /* Login form (GET) and code check (POST). The link with ?g=<guild id> comes from the /web Discord command. */
    private async login(req: Request, res: Response, linkedGuildId: string): Promise<void> {
        const { auth, log } = this.options;
        const page = (status: number, guildId: string, error = '') => {
            res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            const known = isGuildId(guildId);
            const noCodeText = known && !auth.passwordRecord(guildId) ? this.options.noCodeText(guildId) : '';
            res.end(loginPage(known ? guildId : '', error, noCodeText));
        };

        if (req.method !== 'POST') {
            const access = auth.getAccess(req);
            const signedIn = linkedGuildId ? canSee(access, linkedGuildId) : hasAnyAccess(access);
            if (signedIn) return redirect(res, '/timeline');
            return page(200, linkedGuildId || WebAuth.previousGuildId(req));
        }

        const form = new URLSearchParams(await readBody(req));
        const guildId = (form.get('g') ?? '').trim();
        const address = req.socket.remoteAddress ?? 'unknown';

        if (!isGuildId(guildId)) return page(400, '', 'Open the link from the /web link command again.');
        if (!auth.attemptAllowed(address, guildId)) {
            return page(429, guildId, 'Too many attempts. Try again in a few minutes.');
        }

        const record = auth.passwordRecord(guildId);
        if (!record) return page(401, guildId);
        if (!WebAuth.verifyPassword(form.get('password') ?? '', record)) {
            auth.attemptFailed(address, guildId);
            if (!auth.registerFailure(guildId)) return page(401, guildId, 'Wrong code.');

            log.warn(`[web] Code of guild ${guildId} locked after too many wrong attempts.`);
            this.options.onCodeLocked(guildId, record)
                .catch(error => log.warn(`[web] Lock notice for guild ${guildId} failed: ${error}`));
            return page(401, guildId, 'Too many wrong codes. The code was locked.');
        }

        auth.attemptSucceeded(address, guildId);
        return redirect(res, '/timeline', auth.loginCookie(req, guildId, record));
    }
}

async function readBody(req: Request): Promise<string> {
    let body = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
        body += chunk;
        if (body.length > MAX_BODY_LENGTH) throw new Error('request body too large');
    }
    return body;
}

function redirect(res: Response, location: string, cookie?: string) {
    res.writeHead(303, {
        'Location': location, 'Cache-Control': 'no-store', ...(cookie ? { 'Set-Cookie': cookie } : {})
    });
    res.end();
}

function sendJson(req: Request, res: Response, status: number, body: unknown) {
    const json = Buffer.from(JSON.stringify(body));
    const headers: http.OutgoingHttpHeaders = {
        'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'
    };

    if (json.length <= 1024 || !/\bgzip\b/.test(`${req.headers['accept-encoding'] ?? ''}`)) {
        res.writeHead(status, headers);
        res.end(json);
        return;
    }
    zlib.gzip(json, (error, zipped) => {
        if (!error) headers['Content-Encoding'] = 'gzip';
        res.writeHead(status, headers);
        res.end(error ? json : zipped);
    });
}

/* The browser may keep the map but has to ask again each time, so that a copy does not outlive the login. */
async function sendMap(req: Request, res: Response, filePath: string): Promise<void> {
    const file = await fs.promises.stat(filePath).catch(() => null);
    if (!file) return sendJson(req, res, 404, { error: 'Not found.' });

    const cacheControl = 'private, no-cache';
    const etag = `"${file.ino}-${file.size}-${Math.floor(file.mtimeMs)}"`;
    if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { 'Cache-Control': cacheControl, 'ETag': etag });
        res.end();
        return;
    }
    res.setHeader('ETag', etag);
    streamFile(res, filePath, 'image/jpeg', cacheControl);
}

/* Stream a file to the response (never buffers the whole file in memory). */
function streamFile(res: Response, filePath: string, contentType: string, cacheControl: string) {
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
        if (res.headersSent) return res.destroy();
        res.writeHead(404, { 'Cache-Control': 'no-store' });
        res.end();
    });
    stream.once('open', () => {
        res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': cacheControl });
        stream.pipe(res);
    });
    res.on('close', () => stream.destroy());
}
