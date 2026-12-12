const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const log = { info() {}, warn() {}, error() {}, debug() {}, child() { return this; } };
const index = require.resolve('../index.ts');
const app = { log, config: { general: { language: 'en' }, web: { port: 3000, publicUrl: 'https://example.com/' } },
    webAuth: null };
require.cache[index] = { id: index, loaded: true, exports: app };
const { LocaleManager } = require('../src/managers/LocaleManager');
app.localeManager = new LocaleManager();
const { GuildInstanceManager, isValidGuildInstance } = require('../src/managers/guildInstanceManager');
const { DiscordManager } = require('../src/managers/discordManager');
const { TeamHistoryStorage } = require('../src/structures/teamHistoryStorage');
const { WebAuth, ATTEMPT_WINDOW_MS, MAX_FAILED_ATTEMPTS } = require('../src/web/webAuth');
const { createWebServer } = require('../src/web/webServer');
const { notifyWebCodeLocked, sendWebSetupNotice } = require('../src/handlers/webNotices');
const messages = require('../src/discordUtils/discordMessages');
const { default: command } = require('../src/discordGuildSlashCommands/web');

const A = '1001', B = '1002', steamId = '76561198000000001';
const codes = { [A]: '1111', [B]: '2222' };
const START = 1_000_000;

async function setup(t, { trustLoopback = false, fetchAvatar = async () => null } = {}) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'web-'));
    const guildFiles = path.join(directory, 'guilds');
    fs.mkdirSync(guildFiles);
    const openGuilds = () => new GuildInstanceManager(guildFiles, path.join(__dirname, '../src/templates'));
    const gim = app.guildInstanceManager = openGuilds();
    const storage = new TeamHistoryStorage(directory);
    const auth = new WebAuth(gim, directory, trustLoopback);
    const wipes = {}, saved = {};
    for (const guild of [A, B]) {
        gim.addNewGuildInstance(guild);
        auth.setPassword(guild, codes[guild], '42');
        const id = wipes[guild] = storage.ensureWipe(guild, 'server', 1, 'Server ' + guild, 4500, START);
        storage.write(id, START + 100, [{ ts: START, steamId, x: 1, y: 2, alive: true, online: true, brk: true }],
            [{ steamId, name: 'Player ' + guild }]);
        storage.saveMap(id, { image: Buffer.from('map of ' + guild),
            width: 1, height: 1, oceanMargin: 0, monuments: [] });
        saved[guild] = storage.addSaved(id, 'Saved ' + guild, START, START + 50);
    }
    const locked = [], errors = [];
    const server = createWebServer({ auth, storage, fetchAvatar,
        noCodeText: () => app.localeManager.getIntl('ko', 'webLoginNoCode'),
        log: { ...log, error: e => errors.push(e) },
        onCodeLocked: async (guildId, record) => { locked.push([guildId, record.setBy]); } });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => {
        server.closeAllConnections(); server.close(); storage.close();
        fs.rmSync(directory, { recursive: true, force: true });
        assert.deepEqual(errors, []);
    });
    const base = 'http://127.0.0.1:' + server.address().port;
    const request = (url, { cookie, ...options } = {}) => fetch(base + url, { redirect: 'manual', ...options,
        headers: { ...(cookie ? { cookie } : {}), ...options.headers } });
    const login = (guild, code = codes[guild], options = {}) => request('/login', { method: 'POST', ...options,
        body: new URLSearchParams({ g: guild, password: code }) });
    const cookieOf = response => response.headers.get('set-cookie')?.split(';')[0];
    const save = (wipeId, cookie, extra = {}) => request('/api/history/saved', { method: 'POST', cookie,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ wipeId, name: '레이드', fromTs: START, toTs: START + 60, ...extra }) });
    return { directory, openGuilds, gim, storage, auth, wipes, saved, locked, base, request, login, cookieOf, save };
}

test('without a login nothing is served, also to requests from the machine itself', async t => {
    const { request, wipes, saved, save, storage } = await setup(t);
    for (const url of ['/api/history/wipes', '/api/history/saved', '/api/history/saved/' + saved[A],
        '/api/history/wipe/' + wipes[A], `/api/history/wipe/${wipes[A]}/avatars`, '/map/history/' + wipes[A]]) {
        const response = await request(url);
        assert.equal(response.status, 401, url);
        assert.doesNotMatch(await response.text(), /Player|Server|map of/);
    }
    assert.equal((await request('/api/history/saved/' + saved[A], { method: 'DELETE' })).status, 401);
    assert.equal((await save(wipes[A])).status, 401);
    assert.equal(storage.listSaved().length, 2);
    for (const url of ['/', '/timeline']) assert.equal((await request(url)).headers.get('location'), '/login');
});

test('a login to one guild is refused the other guild on every endpoint', async t => {
    const looked = [];
    const { request, login, cookieOf, wipes, saved, save, storage } = await setup(t,
        { fetchAvatar: async id => { looked.push(id); return 'https://avatars.example/a.jpg'; } });
    const cookie = cookieOf(await login(A));
    const json = async url => (await request(url, { cookie })).json();

    assert.deepEqual((await json('/api/history/wipes')).map(w => w.guildId), [A]);
    assert.deepEqual((await json('/api/history/saved')).map(s => s.guildId), [A]);
    const own = await json('/api/history/wipe/' + wipes[A]);
    assert.deepEqual([own.wipe.guildId, own.members[0].name, own.tracks[steamId].x], [A, 'Player ' + A, [1]]);
    assert.equal(await (await request('/map/history/' + wipes[A], { cookie })).text(), 'map of ' + A);
    assert.equal((await json('/api/history/saved/' + saved[A])).name, 'Saved ' + A);

    for (const url of ['/api/history/wipe/' + wipes[B], `/api/history/wipe/${wipes[B]}/avatars`,
        '/map/history/' + wipes[B], '/api/history/saved/' + saved[B]]) {
        const response = await request(url, { cookie });
        assert.equal(response.status, 404, url);
        assert.deepEqual(await response.json(), { error: 'Not found.' });
    }
    assert.deepEqual(looked, []);
    assert.equal((await request('/api/history/saved/' + saved[B], { method: 'DELETE', cookie })).status, 404);
    assert.equal((await save(wipes[B], cookie)).status, 404);
    assert.deepEqual(storage.listSaved().map(s => s.id).sort(), [saved[A], saved[B]].sort());

    assert.deepEqual(await json(`/api/history/wipe/${wipes[A]}/avatars`),
        { [steamId]: 'https://avatars.example/a.jpg' });
    const kept = await (await save(wipes[A], cookie)).json();
    assert.deepEqual([kept.name, kept.guildId, kept.fromTs, kept.toTs], ['레이드', A, START, START + 60]);
    assert.equal((await request('/api/history/saved/' + kept.id, { method: 'DELETE', cookie })).status, 200);
    assert.equal(storage.getSaved(kept.id), null);
});

test('a map copy kept by the browser is only used again while the login is valid', async t => {
    const { request, login, cookieOf, wipes } = await setup(t);
    const url = '/map/history/' + wipes[A], cookie = cookieOf(await login(A));
    const first = await request(url, { cookie });
    assert.equal(first.headers.get('cache-control'), 'private, no-cache');
    const headers = { 'if-none-match': first.headers.get('etag'), 'cache-control': 'no-cache' };
    assert.equal((await request(url, { cookie, headers })).status, 304);
    assert.equal((await request(url, { cookie: cookieOf(await login(B)), headers })).status, 404);
    assert.equal((await request(url, { headers })).status, 401);
});

test('saving checks the request and other methods are refused', async t => {
    const { request, login, cookieOf, wipes, save, storage } = await setup(t);
    const cookie = cookieOf(await login(A));
    for (const extra of [{ name: ' ' }, { name: {} }, { fromTs: 'x' }, { fromTs: START + 60, toTs: START }]) {
        assert.equal((await save(wipes[A], cookie, extra)).status, 400);
    }
    for (const body of ['null', '{']) {
        const response = await request('/api/history/saved', { method: 'POST', cookie, body,
            headers: { 'content-type': 'application/json' } });
        assert.ok([400, 404].includes(response.status));
    }
    const plain = await request('/api/history/saved', { method: 'POST', cookie,
        body: JSON.stringify({ wipeId: wipes[A], name: 'x', fromTs: START, toTs: START + 9 }) });
    assert.equal(plain.status, 400);
    assert.equal((await request('/api/history/wipes', { method: 'DELETE', cookie })).status, 405);
    while (storage.countSaved(A) < 100) storage.addSaved(wipes[A], 'x', START, START + 1);
    assert.match((await (await save(wipes[A], cookie)).json()).error, /Only 100/);
});

test('one login persists for 30 days, over restarts and on directly opened addresses', async t => {
    const { request, login, cookieOf, directory, openGuilds } = await setup(t);
    const response = await login(A);
    assert.equal(response.headers.get('location'), '/timeline');
    const header = response.headers.get('set-cookie');
    assert.match(header, /HttpOnly; SameSite=Lax; Max-Age=2592000$/);
    const cookie = cookieOf(response);

    const page = await request('/timeline', { cookie });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Team Timeline/);
    for (const url of ['/', '/login', '/login?g=' + A]) {
        assert.equal((await request(url, { cookie })).headers.get('location'), '/timeline');
    }

    const restarted = new WebAuth(openGuilds(), directory);
    const req = { headers: { cookie }, socket: { remoteAddress: '203.0.113.9' } };
    assert.deepEqual([...restarted.getAccess(req)], [A]);
    if (process.platform !== 'win32') {
        assert.equal(fs.statSync(path.join(directory, 'webSessionSecret')).mode & 0o077, 0);
    }
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 29 * 86_400_000 });
    assert.equal(restarted.getAccess(req).size, 1);
    t.mock.timers.setTime(Date.now() + 2 * 86_400_000);
    assert.equal(restarted.getAccess(req).size, 0);
});

test('a second login adds its guild, keeps the first, and logging out ends both', async t => {
    const { request, login, cookieOf } = await setup(t);
    const first = cookieOf(await login(A));
    assert.equal((await request('/login?g=' + B, { cookie: first })).status, 200);
    const both = cookieOf(await login(B, codes[B], { cookie: first }));
    const wipes = await (await request('/api/history/wipes', { cookie: both })).json();
    assert.deepEqual(wipes.map(w => w.guildId).sort(), [A, B]);
    assert.match((await request('/logout', { cookie: both })).headers.get('set-cookie'), /rpp_session=;.*Max-Age=0/);
});

test('altered and malformed cookies are refused', async t => {
    const { request, login, cookieOf } = await setup(t);
    const cookie = cookieOf(await login(A));
    const [guild, expires, signature] = cookie.split('=')[1].split('.');
    for (const token of [`${B}.${expires}.${signature}`, `${guild}.${Number(expires) + 1}.${signature}`,
        `${guild}.${expires}.${'0'.repeat(64)}`, '%E0%A4%A', '__proto__.9999999999.' + signature, '~~.', '']) {
        assert.equal((await request('/api/history/wipes', { cookie: 'rpp_session=' + token })).status, 401, token);
    }
});

test('changing or removing a code ends the sessions of that guild only', async t => {
    const { request, login, cookieOf, auth, gim, openGuilds } = await setup(t);
    const both = cookieOf(await login(B, codes[B], { cookie: cookieOf(await login(A)) }));
    const visible = async () => (await (await request('/api/history/wipes', { cookie: both })).json())
        .map?.(w => w.guildId).sort();

    auth.setPassword(A, codes[A], null);    // Even the same code again logs everyone out.
    assert.deepEqual(await visible(), [B]);
    assert.match(await (await request('/login?g=' + A, { cookie: both })).text(), /name="g" value="1001"/);
    auth.clearPassword(B);
    assert.equal(await visible(), undefined);
    assert.match(await (await request('/login', { cookie: both })).text(), /name="g" value="1001"/);
    assert.equal((await login(B)).status, 401);
    assert.equal('webPassword' in gim.getGuildInstance(B), false);
    assert.equal(openGuilds().getGuildInstance(B).webPassword, undefined);

    t.mock.method(gim, 'updateGuildInstance', () => false);
    const before = auth.passwordRecord(A);
    assert.equal(auth.setPassword(A, '9999', null), false);
    assert.equal(auth.clearPassword(A), false);
    assert.equal(auth.passwordRecord(A), before);
});

test('an address is paused after five wrong codes, for that guild only', async t => {
    const { login, auth } = await setup(t);
    for (let i = 0; i < 5; i++) assert.equal((await login(A, 'nope')).status, 401);
    assert.equal((await login(A)).status, 429);
    assert.equal((await login(B)).status, 303);
    assert.equal(auth.passwordRecord(A).failedAttempts, 5);
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + ATTEMPT_WINDOW_MS });
    assert.equal(auth.attemptAllowed('127.0.0.1', A), true);
});

test('twenty wrong codes from any address discard the code, end sessions and notify once', async t => {
    const { request, login, cookieOf, auth, locked, openGuilds } = await setup(t);
    const cookie = cookieOf(await login(A));
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
        auth.attemptSucceeded('127.0.0.1', A);      // As if every attempt came from another address.
        const text = await (await login(A, 'wrong')).text();
        assert.equal(/code was locked/.test(text), i === MAX_FAILED_ATTEMPTS - 1);
    }
    assert.deepEqual(locked, [[A, '42']]);
    assert.equal((await login(A)).status, 401);
    assert.equal((await request('/api/history/wipes', { cookie })).status, 401);
    assert.equal(openGuilds().getGuildInstance(A).webPassword, undefined);
    assert.equal(auth.passwordRecord(B).failedAttempts, 0);
});

test('login input is checked', async t => {
    const { request, login } = await setup(t);
    assert.equal((await login('<script>')).status, 400);
    assert.equal((await login('__proto__')).status, 400);
    assert.equal((await login('999', 'x')).status, 401);
    assert.equal((await login(A, 'x'.repeat(200))).status, 401);
    assert.doesNotMatch(await (await request('/login?g=%22%3E%3Cscript%3E')).text(), /"><script>/);
});

test('trusted loopback is opt-in and never covers forwarded requests or other host names', async t => {
    const { base } = await setup(t, { trustLoopback: true });
    const status = headers => new Promise((resolve, reject) => {
        http.get(base + '/api/history/wipes', { headers }, res => { res.resume(); resolve(res.statusCode); })
            .on('error', reject);
    });
    assert.equal(await status({}), 200);
    assert.equal(await status({ host: 'timeline.example.com' }), 401);
    for (const header of ['x-forwarded-for', 'x-real-ip', 'forwarded', 'via', 'x-forwarded-proto']) {
        assert.equal(await status({ [header]: '203.0.113.5' }), 401, header);
    }
});

test('the login page explains the setup instead of asking for a code that does not exist', async t => {
    const { request, login, auth, cookieOf } = await setup(t);
    assert.match(await (await request('/login?g=' + A)).text(), /type="password"/);
    const cookie = cookieOf(await login(A));
    auth.clearPassword(A);
    for (const response of [await request('/login?g=' + A), await request('/login', { cookie }), await login(A)]) {
        const text = await response.text();
        assert.match(text, /아직 코드가 없습니다.*\/web password/);
        assert.doesNotMatch(text, /<form|type="password"/);
    }
    assert.match(await (await request('/login?g=' + B)).text(), /type="password"/);
});

test('the setup notice is posted once in the commands channel, also over restarts', async t => {
    const { gim, auth, openGuilds } = await setup(t);
    const guild = '1003';
    gim.addNewGuildInstance(guild);
    const posted = [];
    let reachable = false;
    const dm = { sendUpdateMessage: async (guildId, content, channel) => {
        if (!reachable) return undefined;
        posted.push([guildId, channel, content]);
        return {};
    } };
    t.after(() => { app.webAuth = null; });

    app.webAuth = null;
    gim.getGuildInstance(guild).guildChannelIds.commands = 'commands';
    await sendWebSetupNotice(dm, guild);
    assert.equal('webSetupNoticeDone' in gim.getGuildInstance(guild), false);

    app.webAuth = auth;
    await sendWebSetupNotice(dm, guild);    // Discord refused it: try again on the next start.
    assert.equal(openGuilds().getGuildInstance(guild).webSetupNoticeDone, undefined);
    reachable = true;
    await Promise.all([sendWebSetupNotice(dm, guild), sendWebSetupNotice(dm, guild)]);
    app.guildInstanceManager = openGuilds();
    await sendWebSetupNotice(dm, guild);
    assert.equal(posted.length, 1);
    assert.deepEqual(posted[0].slice(0, 2), [guild, 'commands']);
    assert.match(posted[0][2].content, /\/web password[^]*\/web link/);
    assert.equal(app.guildInstanceManager.getGuildInstance(guild).webPassword, undefined);
});

test('the setup notice never follows /web password, /web disable or a locked code', async t => {
    const { gim, auth } = await setup(t);
    app.webAuth = auth;
    t.after(() => { app.webAuth = null; });
    gim.addNewGuildInstance('1003');
    for (const id of [A, B, '1003']) gim.getGuildInstance(id).guildChannelIds.commands = 'commands';
    const dm = { sendUpdateMessage: () => assert.fail('posted') };

    await sendWebSetupNotice(dm, A);
    auth.clearPassword(A);
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) auth.registerFailure(B);
    auth.clearPassword('1003');             // Removed without ever having had one.
    for (const id of [A, B, '1003']) {
        assert.equal(auth.passwordRecord(id), null);
        await sendWebSetupNotice(dm, id);
    }
});

test('guild files load with and without a code, and reject a damaged one', async t => {
    const { gim } = await setup(t);
    const guild = gim.getGuildInstanceDeepCopy(A);
    assert.equal(isValidGuildInstance(guild), true);
    delete guild.webPassword;
    assert.equal(isValidGuildInstance(guild), true);
    delete guild.webSetupNoticeDone;
    assert.equal(isValidGuildInstance(guild), true);
    assert.equal(isValidGuildInstance({ ...guild, webSetupNoticeDone: 'yes' }), false);
    assert.equal(isValidGuildInstance({ ...guild, webPassword: { hash: 'x' } }), false);
    assert.equal(isValidGuildInstance({ ...guild, webPassword: null }), false);
    assert.equal(isValidGuildInstance({ ...guild, unknown: 1 }), false);
});

test('/web lets administrators change the code and members read the link', async t => {
    const { auth } = await setup(t);
    const replies = [];
    t.mock.method(messages, 'sendDefaultMessage', async (dm, interaction, title, description, parameters) => {
        replies.push(app.localeManager.getIntl('ko', description, parameters));
    });
    let admin = false;
    const dm = { validPermissions: (interaction, adminRequired) => admin || !adminRequired };
    const run = (subcommand, password) => command.execute(dm, { id: '1', guildId: A, user: { id: '7' },
        deferReply: async () => {}, options: { getSubcommand: () => subcommand, getString: () => password } });

    app.webAuth = null;
    assert.equal(await run('link'), false);
    assert.match(replies.at(-1), /꺼져 있습니다/);
    app.webAuth = auth;
    assert.equal(await run('link'), true);
    assert.equal(replies.at(-1), 'https://example.com/login?g=1001');
    const before = auth.passwordRecord(A);
    assert.equal(await run('password', '5555'), false);
    assert.equal(await run('disable'), false);
    assert.equal(auth.passwordRecord(A), before);

    admin = true;
    assert.equal(await run('password', '5555'), true);
    assert.doesNotMatch(replies.at(-1), /5555/);
    assert.equal(WebAuth.verifyPassword('5555', auth.passwordRecord(A)), true);
    assert.equal(auth.passwordRecord(A).setBy, '7');
    assert.equal(await run('disable'), true);
    assert.equal(auth.passwordRecord(A), null);
    assert.equal(await run('link'), false);
    for (const language of ['en', 'ko']) assert.equal(command.getData(language).toJSON().options.length, 3);
});

test('the code is left out of the interaction log', t => {
    const lines = [];
    t.mock.method(log, 'info', line => lines.push(line));
    DiscordManager.prototype.logInteraction.call({}, { type: 2, channelId: '1', id: '1', guildId: A,
        user: { username: 'helen', id: '7' }, isChatInputCommand: () => true, commandName: 'web',
        options: { getSubcommandGroup: () => null, getSubcommand: () => 'password',
            data: [{ name: 'password', options: [{ name: 'password', value: 'secret-code' }] }] }
    }, 'Initiated');
    assert.match(lines[0], /\[password\]: \(hidden\)/);
    assert.doesNotMatch(lines[0], /secret-code/);
});

test('the lock notice reaches one person and the activity channel', async t => {
    const { gim } = await setup(t);
    gim.getGuildInstance(A).guildChannelIds.activity = 'activity';
    const sent = [], posted = [];
    const dm = { getGuild: async () => ({ name: 'Team', ownerId: 'owner' }),
        getUser: async id => ({ send: async text => {
            if (id === '42') throw new Error('closed');
            sent.push([id, text]);
            return {};
        } }),
        sendUpdateMessage: async (guildId, content, channel) => posted.push([channel, content]) };
    await notifyWebCodeLocked(dm, A, { setBy: '42' });
    assert.equal(sent.length, 1);
    assert.equal(sent[0][0], 'owner');
    assert.match(sent[0][1], /"Team" was locked after 20 wrong attempts/);
    assert.equal(posted[0][0], 'activity');
});
