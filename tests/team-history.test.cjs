const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setImmediate: nextTurn } = require('node:timers/promises');
const test = require('node:test');
const rp = require('rustplus-ts');

const requester = '76561198000000001', mate = '76561198000000002';
const log = { info() {}, warn() {}, error() {}, debug() {}, child() { return this; } };
const guild = { guildId: '1001', generalSettings: { language: 'en' }, guildChannelIds: {}, serverToView: null,
    serverInfoMap: { server: { requesterSteamId: requester, active: true, name: 'test', ip: 'local', port: '1' } },
    pairingDataMap: { server: { [requester]: { steamId: requester, playerToken: 7, valid: true } } } };
const index = require.resolve('../index.ts');
const app = { log, config: { general: { serverPollingHandlerIntervalMs: 10000, language: 'en' } }, teamHistory: null,
    guildInstanceManager: { getGuildInstance: () => guild, updateGuildInstance: () => true },
    credentialsManager: { getCredentials: () => ({}) }, discordManager: { connectionStarted: [] } };
require.cache[index] = { id: index, loaded: true, exports: app };
const { LocaleManager } = require('../src/managers/LocaleManager');
app.localeManager = new LocaleManager();
const { TeamHistoryStorage } = require('../src/structures/teamHistoryStorage');
const { collect, monumentLabels, TeamHistoryRecorder, HEARTBEAT_SECONDS, GAP_SECONDS } =
    require('../src/handlers/teamHistoryHandler');
const { RustPlusInstance, ConnectionStatus } = require('../src/managers/rustPlusManager');

const DAY = 86400;
const person = (steamId, x, extra = {}) =>
    ({ steamId, name: steamId === requester ? 'Helen' : 'Ekawa', x, y: 100, isAlive: true, isOnline: true, ...extra });
const tracking = () => ({ members: new Map(), names: new Map() });
function openStorage(t) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'team-history-'));
    const storage = new TeamHistoryStorage(directory);
    t.after(() => { storage.close(); fs.rmSync(directory, { recursive: true, force: true }); });
    return storage;
}
const map = { image: Buffer.from('jpeg'), width: 2000, height: 2000, oceanMargin: 500,
    monuments: [{ name: 'Airfield', x: 1, y: 2 }] };

test('stores first sightings, real movement, state changes and heartbeats only', () => {
    const track = tracking();
    const poll = (ts, ...members) => collect(track, members, ts, 3).points;

    assert.deepEqual(poll(1000, person(requester, 10)),
        [{ ts: 1000, steamId: requester, x: 10, y: 100, alive: true, online: true, brk: true }]);
    assert.deepEqual(poll(1002, person(requester, 12)), []);
    assert.deepEqual(poll(1004, person(requester, 11)), []);
    // The old position is repeated at the last poll that saw it, so the wait is not drawn as a slow walk.
    assert.deepEqual(poll(1006, person(requester, 20)).map(p => [p.ts, p.x]), [[1004, 10], [1006, 20]]);
    assert.deepEqual(poll(1008, person(requester, 20, { isAlive: false })).map(p => [p.ts, p.alive]), [[1008, false]]);

    let heartbeats = 0;
    for (let ts = 1010; ts <= 1008 + HEARTBEAT_SECONDS; ts += 2) {
        heartbeats += poll(ts, person(requester, 20, { isAlive: false })).length;
    }
    assert.equal(heartbeats, 1);
});

test('closes tracks of members who left and starts new segments after an outage', () => {
    const track = tracking();
    collect(track, [person(requester, 10), person(mate, 50)], 1000, 3);
    const left = collect(track, [person(requester, 10)], 1002, 3).points;
    assert.deepEqual(left.map(p => [p.steamId, p.online]), [[mate, false]]);

    const resumed = collect(track, [person(requester, 900)], 1002 + GAP_SECONDS + 1, 3).points;
    assert.deepEqual(resumed.map(p => [p.ts, p.x, !!p.brk]), [[1002, 10, false], [1002 + GAP_SECONDS + 1, 900, true]]);
});

test('monument labels leave out tunnel entrances but keep custom names', () => {
    const labels = monumentLabels([{ token: 'DungeonBase', x: 1, y: 1 },
        { token: 'train_tunnel_display_name', x: 1, y: 1 },
        { token: 'airfield_display_name', x: 1.6, y: 2.2 }, { token: 'DungeonBase', x: 3, y: 4, isCustomName: true }],
    monument => app.localeManager.getMonumentName('en', monument));
    assert.deepEqual(labels.map(l => [l.x, l.y]), [[2, 2], [3, 4]]);
    assert.equal(labels[1].name, 'DungeonBase');
});

test('reads back tracks, names, the map copy and one wipe per guild, server and wipe time', t => {
    const storage = openStorage(t);
    const wipe = storage.ensureWipe('1001', 'server', 500, 'Old name', 4500, 1000);
    assert.equal(storage.ensureWipe('1001', 'server', 500, 'New name', 4500, 1100), wipe);
    assert.notEqual(storage.ensureWipe('1002', 'server', 500, 'Other guild', 4500, 1000), wipe);
    assert.notEqual(storage.ensureWipe('1001', 'server', 900, 'Next wipe', 4500, 1000), wipe);

    storage.write(wipe, 1200, [{ ts: 1200, steamId: requester, x: 1.234, y: 2, alive: true, online: true, brk: true }],
        [{ steamId: requester, name: 'Helen' }]);
    assert.deepEqual({ ...storage.loadTracks(wipe) }, { [requester]: { ts: [1200], x: [1.2], y: [2], state: [7] } });
    assert.equal(storage.listMembers(wipe)[0].name, 'Helen');

    assert.equal(storage.getWipe(wipe).hasMap, false);
    storage.saveMap(wipe, map);
    const stored = storage.getWipe(wipe);
    assert.deepEqual([stored.hasMap, stored.serverName, stored.firstTs, stored.lastTs, stored.mapWidth],
        [true, 'New name', 1000, 1200, 2000]);
    assert.deepEqual(storage.listMonuments(wipe), map.monuments);
});

test('retention deletes idle wipes with their map, keeps saved and recent ones', t => {
    const storage = openStorage(t);
    const now = Math.floor(Date.now() / 1000);
    const add = (server, lastTs) => {
        const id = storage.ensureWipe('1001', server, 1, server, 4500, lastTs - 10);
        storage.write(id, lastTs, [{ ts: lastTs, steamId: mate, x: 1, y: 1, alive: true, online: true }],
            [{ steamId: mate, name: 'Ekawa' }]);
        storage.saveMap(id, map);
        return id;
    };
    const expired = add('expired', now - 31 * DAY), saved = add('saved', now - 31 * DAY),
        recent = add('recent', now - 29 * DAY);
    const keep = storage.addSaved(saved, 'raid', now - 31 * DAY - 10, now - 31 * DAY);

    const recorder = days => new TeamHistoryRecorder(storage, { minDistance: 3, retentionDays: days, intervalMs: 0 },
        message => assert.fail(message));
    recorder(0).prune();
    assert.equal(storage.listWipes().length, 3);

    recorder(30).prune();
    assert.deepEqual(storage.listWipes().map(w => w.id).sort(), [saved, recent].sort());
    assert.deepEqual([storage.hasMap(expired), storage.hasMap(saved)], [false, true]);
    assert.deepEqual([Object.keys(storage.loadTracks(expired)), storage.listMembers(expired)], [[], []]);

    storage.deleteSaved(keep);
    recorder(30).prune();
    assert.deepEqual(storage.listWipes().map(w => w.id), [recent]);
});

test('a failing database never breaks polling and stops recording after repeated failures', () => {
    const warnings = [];
    let calls = 0;
    const recorder = new TeamHistoryRecorder({ ensureWipe() { calls++; throw new Error('disk full'); } },
        { minDistance: 3, retentionDays: 30, intervalMs: 0 }, message => warnings.push(message));
    for (let i = 0; i < 8; i++) recorder.record({ guildId: '1', serverId: 's' }, { wipeTime: 1 }, [], () => undefined);
    assert.equal(calls, 5);
    assert.match(warnings.at(-1), /disk full.*Disabled until restart/);
});

function connectedBot(t, intervalMs = 2000) {
    const storage = openStorage(t);
    app.teamHistory = new TeamHistoryRecorder(storage, { minDistance: 3, retentionDays: 30, intervalMs },
        message => assert.fail(message));
    t.after(() => { app.teamHistory = null; });
    const bot = new RustPlusInstance('1001', 'server');
    t.after(() => bot.shutdown());
    bot.connectionStatus = ConnectionStatus.Connected;
    bot.rpInfo = { appInfo: rp.AppInfo.create({ name: 'Server', mapSize: 4500, wipeTime: 500 }) };
    const requests = [];
    let x = 0;
    bot.rustPlus.getTeamInfoAsync = async (...args) => {
        requests.push(args);
        return rp.AppResponse.create({ teamInfo: rp.AppTeamInfo.create({ members: [person(requester, x += 10)] }) });
    };
    t.mock.method(bot, 'serverPolling', async () => {});
    const stored = () => storage.listWipes().flatMap(w => storage.loadTracks(w.id)[requester]?.x ?? []);
    return { bot, storage, requests, stored };
}

test('polls positions every two seconds between the main polls until the session ends', async t => {
    const { bot, requests, stored } = connectedBot(t);
    t.mock.timers.enable({ apis: ['setInterval'] });
    bot.startServerPollingHandler();
    for (let i = 0; i < 3; i++) { t.mock.timers.tick(2000); await nextTurn(); await nextTurn(); }
    assert.deepEqual(requests[0], [requester, 7, false, 5000]);
    assert.deepEqual(stored(), [10, 20, 30]);

    bot.stopServerPollingHandler();
    t.mock.timers.tick(10000); await nextTurn();
    assert.equal(requests.length, 3);
});

test('skips position polls when requests run low, while one is pending, and for a replaced session', async t => {
    const { bot, requests, stored } = connectedBot(t);
    t.mock.timers.enable({ apis: ['setInterval'] });
    bot.startServerPollingHandler();
    const tick = async () => { t.mock.timers.tick(2000); await nextTurn(); await nextTurn(); };

    t.mock.method(bot.rustPlus, 'availableTokens', () => 7);
    await tick();
    assert.equal(requests.length, 0);
    bot.rustPlus.availableTokens = () => 8;

    const pending = Promise.withResolvers();
    bot.rustPlus.getTeamInfoAsync = (...args) => { requests.push(args); return pending.promise; };
    await tick(); await tick();
    assert.equal(requests.length, 1);
    bot.stopServerPollingHandler();
    pending.resolve(rp.AppResponse.create({ teamInfo: rp.AppTeamInfo.create({ members: [person(requester, 5)] }) }));
    await nextTurn(); await nextTurn();
    assert.deepEqual(stored(), []);
});

test('an interval of 0 or no slower main poll adds no requests', async t => {
    for (const interval of [0, 10000]) {
        const { bot, requests } = connectedBot(t, interval);
        bot.startServerPollingHandler();
        assert.equal(bot.teamHistoryIntervalId, undefined);
        assert.equal(requests.length, 0);
        bot.stopServerPollingHandler();
    }
});

test('the main poll records too, and a map from before the wipe is not kept for the new wipe', async t => {
    const { bot, storage } = connectedBot(t);
    const members = [person(requester, 10), person(mate, 20)];
    bot.serverPolling.mock.restore();
    bot.storageMonitors.poll = async () => {};
    const info = wipeTime => rp.AppInfo.create({ name: 'Server', mapSize: 4500, wipeTime });
    bot.rustPlus.getTimeAsync = async () => rp.AppResponse.create({ time: {} });
    bot.rustPlus.getTeamInfoAsync = async () =>
        rp.AppResponse.create({ teamInfo: rp.AppTeamInfo.create({ members }) });
    bot.rustPlus.getMapMarkersAsync = async () => new Error('not needed');
    bot.rpMap = { appMap: rp.AppMap.create({ jpgImage: new Uint8Array([1]), width: 10, height: 10 }) };
    bot.mapWipeTime = 500;

    await bot.serverPolling(bot.pollVersion, info(500));
    await bot.serverPolling(bot.pollVersion, info(900));
    const wipes = storage.listWipes();
    assert.deepEqual(wipes.map(w => [w.wipeTime, w.hasMap]).sort((a, b) => a[0] - b[0]), [[500, true], [900, false]]);
    assert.equal(Object.keys(storage.loadTracks(wipes[0].id)).length, 2);

    bot.mapWipeTime = 900;
    await bot.serverPolling(bot.pollVersion, info(900));
    assert.ok(storage.listWipes().every(w => w.hasMap));
});
