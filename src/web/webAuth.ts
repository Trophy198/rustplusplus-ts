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

import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import * as path from 'node:path';

import type { GuildInstance, WebPassword } from '../managers/guildInstanceManager';
import * as types from '../utils/types';

const COOKIE_NAME = 'rpp_session';
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const SECRET_FILE_NAME = 'webSessionSecret';

export const MIN_PASSWORD_LENGTH = 4;
export const MAX_PASSWORD_LENGTH = 128;

export const MAX_FAILED_ATTEMPTS = 20;      /* per code, from anywhere: then the code is discarded */
export const MAX_ATTEMPTS = 5;              /* per address and guild, per window: slows a single source down */
export const ATTEMPT_WINDOW_MS = 5 * 60 * 1000;
const MAX_REMEMBERED_ADDRESSES = 5000;

const LOOPBACK_ADDRESSES = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const FORWARDING_HEADERS = [
    'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip', 'forwarded', 'via'
];

export interface WebGuildStore {
    getGuildInstance(guildId: types.GuildId):
        Pick<GuildInstance, 'webPassword' | 'webSetupNoticeDone'> | null | undefined;
    updateGuildInstance(guildId: types.GuildId): boolean;
}

/* The guilds a request may see. 'all' is only given to trusted loopback requests. */
export type WebAccess = 'all' | ReadonlySet<types.GuildId>;

export const canSee = (access: WebAccess, guildId: types.GuildId) => access === 'all' || access.has(guildId);
export const hasAnyAccess = (access: WebAccess) => access === 'all' || access.size > 0;
export const isGuildId = (value: string) => /^\d{1,20}$/.test(value);

function sameBytes(expected: Buffer, actual: Buffer): boolean {
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/*
    Access control for the web pages.

    Every guild has its own code (set with the /web Discord command, stored as a scrypt hash in the
    guild's instance file). Logging in with it gives access to that guild's data only, through a
    signed cookie. Changing or removing the code invalidates the guild's sessions.

    The code may be as short as a 4-digit code lock code. What makes that safe is the guild-wide
    limit: wrong attempts are counted per code, no matter where they come from, and after
    MAX_FAILED_ATTEMPTS the code is discarded and has to be set again in Discord. Guessing a
    4-digit code then succeeds with a chance of 0.2% per code, however long somebody keeps trying.

    With trustLoopback, requests made on the machine itself see every guild without a code. That is
    off by default, because behind a reverse proxy every visitor looks like a local request.
*/
export class WebAuth {
    private readonly attempts = new Map<string, { count: number, resetAt: number }>();
    private readonly secret: Buffer;

    constructor(private readonly guilds: WebGuildStore, dataPath: string, private readonly trustLoopback = false) {
        this.secret = WebAuth.loadSecret(path.join(dataPath, SECRET_FILE_NAME));
    }

    private static loadSecret(file: string): Buffer {
        if (fs.existsSync(file)) {
            const stored = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex');
            if (stored.length >= 32) return stored;
        }
        const secret = crypto.randomBytes(32);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, secret.toString('hex'), { mode: 0o600 });
        return secret;
    }

    /* ---------- codes ---------- */

    public passwordRecord(guildId: types.GuildId): WebPassword | null {
        return this.guilds.getGuildInstance(guildId)?.webPassword ?? null;
    }

    /* Returns false, keeping the previous code, when the guild could not be saved. */
    public setPassword(guildId: types.GuildId, password: string, setBy: types.UserId | null): boolean {
        const salt = crypto.randomBytes(16);
        return this.replacePassword(guildId, {
            salt: salt.toString('hex'),
            hash: crypto.scryptSync(password, salt, 64).toString('hex'),
            updatedAt: Math.floor(Date.now() / 1000),
            failedAttempts: 0,
            setBy
        });
    }

    public clearPassword(guildId: types.GuildId): boolean {
        return this.replacePassword(guildId, undefined);
    }

    private replacePassword(guildId: types.GuildId, record: WebPassword | undefined): boolean {
        const guild = this.guilds.getGuildInstance(guildId);
        if (!guild) return false;

        const { webPassword: previous, webSetupNoticeDone: noticeDone } = guild;
        const assign = (value: WebPassword | undefined, done: boolean | undefined) => {
            if (value) guild.webPassword = value;
            else delete guild.webPassword;
            if (done) guild.webSetupNoticeDone = true;
            else delete guild.webSetupNoticeDone;
        };
        // Whoever sets or removes a code knows about the page, so the setup notice is not needed any more.
        assign(record, true);
        if (this.guilds.updateGuildInstance(guildId)) return true;
        assign(previous, noticeDone);
        return false;
    }

    public static verifyPassword(password: string, record: WebPassword): boolean {
        if (password.length > MAX_PASSWORD_LENGTH) return false;
        const expected = Buffer.from(record.hash, 'hex');
        return sameBytes(expected, crypto.scryptSync(password, Buffer.from(record.salt, 'hex'), 64));
    }

    /* Count a wrong code for this guild. Returns true when this attempt used up the code, which is then removed. */
    public registerFailure(guildId: types.GuildId): boolean {
        const guild = this.guilds.getGuildInstance(guildId);
        if (!guild?.webPassword) return false;

        guild.webPassword.failedAttempts += 1;
        const locked = guild.webPassword.failedAttempts >= MAX_FAILED_ATTEMPTS;
        // Keep the lock in memory even when the file cannot be written.
        if (locked) delete guild.webPassword;
        this.guilds.updateGuildInstance(guildId);
        return locked;
    }

    /* ---------- attempts per address ---------- */

    /* Returns false when this address has failed too often for this guild recently. */
    public attemptAllowed(address: string, guildId: types.GuildId): boolean {
        const entry = this.attempts.get(`${address}|${guildId}`);
        return !entry || entry.resetAt <= Date.now() || entry.count < MAX_ATTEMPTS;
    }

    public attemptFailed(address: string, guildId: types.GuildId) {
        const now = Date.now();
        const key = `${address}|${guildId}`;
        if (this.attempts.size >= MAX_REMEMBERED_ADDRESSES) {
            for (const [known, { resetAt }] of this.attempts) if (resetAt <= now) this.attempts.delete(known);
        }

        const entry = this.attempts.get(key);
        if (!entry || entry.resetAt <= now) this.attempts.set(key, { count: 1, resetAt: now + ATTEMPT_WINDOW_MS });
        else entry.count += 1;
    }

    public attemptSucceeded(address: string, guildId: types.GuildId) {
        this.attempts.delete(`${address}|${guildId}`);
    }

    /* ---------- sessions ---------- */

    private sign(guildId: types.GuildId, expiresAt: string, record: WebPassword): string {
        return crypto.createHmac('sha256', this.secret)
            .update(`${guildId}.${expiresAt}.${record.hash}`).digest('hex');
    }

    private static readTokens(req: IncomingMessage): { token: string, guildId: types.GuildId, expiresAt: string,
        signature: string }[] {
        const prefix = `${COOKIE_NAME}=`;
        const cookie = (req.headers.cookie ?? '').split(';').map(part => part.trim())
            .find(part => part.startsWith(prefix));
        if (!cookie) return [];

        return cookie.slice(prefix.length).split('~').flatMap(token => {
            const match = token.match(/^(\d{1,20})\.(\d{1,12})\.([0-9a-f]{64})$/);
            return match ? [{ token, guildId: match[1], expiresAt: match[2], signature: match[3] }] : [];
        });
    }

    /* Tokens in the cookie that are still valid, by guild. */
    private validTokens(req: IncomingMessage): Map<types.GuildId, string> {
        const tokens = new Map<types.GuildId, string>();
        const now = Math.floor(Date.now() / 1000);

        for (const { token, guildId, expiresAt, signature } of WebAuth.readTokens(req)) {
            const record = Number(expiresAt) > now ? this.passwordRecord(guildId) : null;
            if (record && sameBytes(Buffer.from(this.sign(guildId, expiresAt, record), 'hex'),
                Buffer.from(signature, 'hex'))) tokens.set(guildId, token);
        }
        return tokens;
    }

    /* The guild of a session that is no longer valid, so that its login form can be shown again. */
    public static previousGuildId(req: IncomingMessage): types.GuildId {
        return WebAuth.readTokens(req)[0]?.guildId ?? '';
    }

    private isTrusted(req: IncomingMessage): boolean {
        // The Host check also keeps other websites from reading this server through a rebound DNS name.
        return this.trustLoopback && LOOPBACK_ADDRESSES.includes(req.socket.remoteAddress ?? '') &&
            LOOPBACK_HOST.test(req.headers.host ?? '') &&
            !FORWARDING_HEADERS.some(header => req.headers[header] !== undefined);
    }

    public getAccess(req: IncomingMessage): WebAccess {
        return this.isTrusted(req) ? 'all' : new Set(this.validTokens(req).keys());
    }

    /* Set-Cookie value that adds a guild to the sessions already in the request's cookie. */
    public loginCookie(req: IncomingMessage, guildId: types.GuildId, record: WebPassword): string {
        const expiresAt = `${Math.floor(Date.now() / 1000) + SESSION_SECONDS}`;
        const tokens = this.validTokens(req);
        tokens.set(guildId, `${guildId}.${expiresAt}.${this.sign(guildId, expiresAt, record)}`);
        const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
        return `${COOKIE_NAME}=${[...tokens.values()].join('~')}; Path=/; HttpOnly; SameSite=Lax; ` +
            `Max-Age=${SESSION_SECONDS}${secure}`;
    }

    public static logoutCookie(): string {
        return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
    }
}
