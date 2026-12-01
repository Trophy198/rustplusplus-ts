const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { setImmediate: tick, setTimeout: sleep } = require('node:timers/promises');
const tls = require('node:tls');
const test = require('node:test');
const receiverRequire = require('node:module').createRequire(require.resolve('@liamcottle/push-receiver/src/client'));
const protobuf = receiverRequire('protobufjs');
const Receiver = require('@liamcottle/push-receiver/src/client');
const { kMCSVersion, kLoginResponseTag, kDataMessageStanzaTag } = require('@liamcottle/push-receiver/src/constants');

test('two credentials receive only their subscriptions through replacement, removal and a late check-in', async t => {
    const root = await protobuf.load(require.resolve('@liamcottle/push-receiver/src/mcs.proto'));
    const login = root.lookupType('mcs_proto.LoginRequest');
    const data = root.lookupType('mcs_proto.DataMessageStanza');
    const sockets = new Map();
    const accounts = ['76561198000000001', '76561198000000002'];
    const credentials = Object.fromEntries(accounts.map((steamId, i) => [steamId, {
        expireDate: Math.floor(Date.now() / 1000) + 3600, discordUserId: 'user' + i,
        gcm: { androidId: '100000000' + i, securityToken: 'token' + i }
    }]));
    const guilds = accounts.map((steamId, i) => ({
        newsReceiver: steamId, generalSettings: { language: 'en' },
        guildChannelIds: { activity: 'channel' + i, servers: null },
        serverInfoMap: {}, pairingDataMap: {}, serverToView: null
    }));
    const sent = [];
    const alarmPosts = [];
    const newsNonces = new Map();
    const dm = {
        getGuildIdsForUser: async () => ['0', '1'],
        getCredentialSteamIdsFromGuildId: async () => accounts.slice().reverse(),
        sendUpdateMessage: async (guild, content, channel) => {
            if (content.enforceNonce && !content.components) {
                alarmPosts.push([guild, channel, content.embeds[0].data.description]);
                return { id: String(alarmPosts.length) };
            }
            const message = content.embeds[0].data.description;
            if (content.enforceNonce) {
                const previous = newsNonces.get(content.nonce);
                if (previous) {
                    assert.deepEqual(previous, [guild, message]);
                    return { id: content.nonce };
                }
                newsNonces.set(content.nonce, [guild, message]);
            }
            return sent.push([channel, message]);
        }
    };
    const index = require.resolve('../index.ts');
    // Everything between the two I/O boundaries uses the actual receiver and the bot's dispatch code.
    require.cache[index] = { id: index, loaded: true, exports: {
        log: { info() {}, warn() {}, error() {} },
        localeManager: { getIntl: (_, key) => key },
        guildInstanceManager: { getGuildInstance: id => guilds[Number(id)], updateGuildInstance() {} },
        rustPlusManager: { getInstance: () => null },
        discordManager: dm, credentialsManager: {
            getCredentials: id => credentials[id], getCredentialSteamIds: () => accounts
        }
    } };
    t.after(() => delete require.cache[index]);
    let waitForCheckIn = null, entered;
    t.mock.method(Receiver.prototype, '_checkIn', () => {
        if (entered) entered();
        return waitForCheckIn || Promise.resolve();
    });
    t.mock.method(tls, 'connect', (_options, connected) => {
        const socket = new EventEmitter();
        socket.destroy = () => { socket.destroyed = true; };
        socket.write = frame => {
            const req = login.decodeDelimited(frame.subarray(2));
            sockets.set(req.user, socket);
            const index = req.user.at(-1);
            assert.equal(req.authToken, 'token' + index);
        };
        setImmediate(() => { if (!socket.destroyed) connected(); });
        return socket;
    });
    const { FcmListenerManager } = require('../src/managers/fcmListenerManager');
    const views = require('../src/discordUtils/discordMessages');
    t.mock.method(views, 'sendServerMessage', async () => {});
    t.mock.method(require('../src/utils/validationUtils'), 'isValidImageUrl', async () => false);
    const manager = new FcmListenerManager(dm);
    t.after(() => accounts.forEach(id => manager.stopListener(id)));
    async function connected(androidId) {
        for (let i = 0; i < 200 && !sockets.has(androidId); i++) await sleep(5);
        const socket = sockets.get(androidId);
        assert.ok(socket, 'expected a logged-in receiver for ' + androidId);
        socket.emit('data', Buffer.from([kMCSVersion, kLoginResponseTag, 0]));
        return socket;
    }
    function frame(socket, persistentId, message, channelId, body, timestamp = Date.now(), ttl = 60,
        id = persistentId) {
        const appData = Object.entries({ channelId, title: 'news', message, body: JSON.stringify(body) })
            .map(([key, value]) => ({ key, value }));
        const bytes = data.encodeDelimited({
            from: 'rust', category: 'rust', id, token: 'fixture', appData, persistentId,
            ttl, sent: timestamp
        }).finish();
        socket.emit('data', Buffer.concat([Buffer.from([kDataMessageStanzaTag]), bytes]));
    }
    function notify(socket, id, message, playerId) {
        frame(socket, id, message, 'news', { type: 'news', url: 'https://rust.facepunch.com/', playerId });
    }
    const [first, second] = await Promise.all(['1000000000', '1000000001'].map(connected));
    assert.notEqual(first, second);
    const id = '12345678-aaaa-bbbb-cccc-123456789012';
    for (const [i, socket] of [first, second].entries()) {
        frame(socket, 'server', 'pair', 'pairing', {
            type: 'server', id, playerId: accounts[i], playerToken: String(100 + i),
            name: 'Server', desc: '', img: '', logo: '', url: ''
        });
    }
    await tick();
    for (const guild of guilds) {
        const key = 'relay-' + id;
        assert.equal(guild.serverInfoMap[key].relayServerId, id);
        assert.equal(guild.pairingDataMap[key][accounts[0]].playerToken, 100);
        assert.equal(guild.pairingDataMap[key][accounts[1]].playerToken, 101);
    }
    const linked = guilds[0].serverInfoMap['relay-' + id];
    linked.battlemetricsId = '9150';
    const history = { server: '9150', history: [{ source: 'bm', server: '9150', id: '57', name: 'Observer',
        onlineSeconds: 60, updatedAt: 180, lastOnlineAt: 180, events: [] }] };
    linked.rosterHistory = history;
    frame(second, 'repair-server', 'pair', 'pairing', {
        type: 'server', id, playerId: accounts[1], playerToken: '101', name: 'Repaired',
        desc: '', img: '', logo: '', url: ''
    });
    await tick();
    const repaired = guilds[0].serverInfoMap['relay-' + id];
    assert.equal(repaired.name, 'Repaired');
    assert.equal(repaired.rosterHistory, history);
    const unknownServer = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const entityId = '18446744073709551615';
    const pairDevice = (socket, notificationId, owner, entity) => frame(socket, notificationId, 'pair', 'pairing', {
        type: 'entity', entityType: '1', entityName: 'Smart Switch', id: unknownServer,
        entityId: entity, playerId: accounts[owner], playerToken: String(100 + owner),
        name: 'Switch server', desc: '', img: '', logo: '', url: ''
    });
    // The first notification may be for the device before anyone pairs the server.
    pairDevice(first, 'entity-first', 0, entityId);
    await tick();
    const key = 'relay-' + unknownServer;
    for (const guild of guilds) {
        const device = guild.serverInfoMap[key].smartSwitchConfigMap[entityId];
        assert.deepEqual(device.pairedSteamIds, [accounts[0]]);
        device.name = 'My light';
        device.messageId = 'existing-card';
    }
    pairDevice(second, 'entity-second-owner', 1, entityId);
    pairDevice(second, 'entity-repeat', 1, entityId);
    pairDevice(first, 'mismatched-owner', 1, '42');
    pairDevice(first, 'malformed-id', 0, '18446744073709551616');
    await tick();
    for (const guild of guilds) {
        const devices = guild.serverInfoMap[key].smartSwitchConfigMap;
        assert.deepEqual(Object.keys(devices), [entityId]);
        assert.deepEqual(devices[entityId].pairedSteamIds, accounts);
        assert.equal(devices[entityId].name, 'My light');
        assert.equal(devices[entityId].messageId, 'existing-card');
        assert.equal(guild.pairingDataMap[key][accounts[1]].playerToken, 101);
    }
    notify(first, 'shared-id', 'A');
    notify(second, 'shared-id', 'B');
    notify(first, 'shared-id', 'duplicate');
    notify(first, 'wrong-account', 'wrong', accounts[1]);
    await tick();
    assert.deepEqual(sent, [['channel0', 'A'], ['channel1', 'B']]);

    const latest = credentials[accounts[0]].expireDate;
    notify(first, 'first-copy', 'same bulletin');
    await tick();
    credentials[accounts[0]].expireDate = 0;
    notify(second, 'second-copy', 'same bulletin');
    await tick();
    assert.deepEqual(sent.splice(2), [['channel0', 'same bulletin'], ['channel1', 'same bulletin']]);
    credentials[accounts[0]].expireDate = latest;

    const storageServer = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    const monitor = { type: 'entity', entityType: '3', entityName: 'Storage Monitor', id: storageServer, entityId,
        name: 'Storage server', desc: '', img: '', logo: '', url: '' };
    const pairMonitor = (socket, key, account, device = entityId) => frame(socket, key, 'pair', 'pairing', {
        ...monitor, entityId: device, playerId: accounts[account], playerToken: String(100 + account)
    });
    pairMonitor(first, 'storage-first', 0);
    await tick();
    for (const guild of guilds) {
        const device = guild.serverInfoMap['relay-' + storageServer].storageMonitorConfigMap[entityId];
        device.messageId = 'my-storage-card';
        device.name = 'West TC';
    }
    pairMonitor(second, 'storage-second', 1);
    pairMonitor(second, 'storage-repeat', 1);
    pairMonitor(first, 'storage-other-owner', 1, '21');
    await tick();
    for (const guild of guilds) {
        const devices = guild.serverInfoMap['relay-' + storageServer].storageMonitorConfigMap;
        assert.deepEqual(Object.keys(devices), [entityId]);
        assert.deepEqual(devices[entityId].pairedSteamIds, accounts);
        assert.equal(devices[entityId].messageId, 'my-storage-card');
        assert.equal(devices[entityId].name, 'West TC');
    }

    const alarm = { type: 'entity', entityType: '2', entityName: 'Smart Alarm', entityId, id,
        name: 'Server', desc: '', img: '', logo: '', url: '' };
    for (const [i, socket] of [first, second].entries()) {
        frame(socket, 'alarm-pair-' + i, 'pair', 'pairing', {
            ...alarm, playerId: accounts[i], playerToken: String(100 + i)
        });
    }
    await tick();
    // Only guild 0 opts into notifications from this inactive server.
    guilds[0].generalSettings.fcmAlarmNotify = true;
    const alarmAt = Date.now() - 15000;
    const trigger = { id, entityId, type: 'alarm' };
    frame(second, 'alarm-b', 'pulse', 'alarm', trigger, alarmAt);
    frame(first, 'alarm-a', 'pulse', 'alarm', trigger, alarmAt + 10);
    frame(first, 'expired', 'expired', 'alarm', trigger, alarmAt, 1);
    await tick();
    assert.deepEqual(alarmPosts, [['0', 'channel0', 'pulse']]);
    const device = guilds[0].serverInfoMap['relay-' + id].smartAlarmConfigMap[entityId];
    assert.deepEqual(device.pairedSteamIds, accounts);
    assert.equal(device.lastTrigger, Math.floor(alarmAt / 1000));

    // Exercise the receiver's own retry after losing A's TLS stream.
    sockets.delete('1000000000');
    t.mock.timers.enable({ apis: ['setTimeout'] });
    first.emit('close');
    t.mock.timers.tick(2000);
    t.mock.timers.reset();
    const retried = await connected('1000000000');
    assert.notEqual(retried, first);
    assert.equal(first.eventNames().length, 0);
    assert.equal(second.listenerCount('data'), 1);
    assert.equal(retried.listenerCount('data'), 1);
    frame(retried, 'alarm-a', 'pulse', 'alarm', trigger, alarmAt + 10);
    frame(retried, 'new-transport-id', 'pulse', 'alarm', trigger, alarmAt + 10, 60, 'alarm-a');
    frame(second, 'second-pulse', 'pulse', 'alarm', trigger);
    await tick();
    assert.equal(alarmPosts.length, 2);
    notify(retried, 'retried', 'reconnected A');
    await tick();
    assert.deepEqual(sent.pop(), ['channel0', 'reconnected A']);

    credentials[accounts[0]].gcm = { androidId: '1000000002', securityToken: 'token2' };
    manager.startListener(accounts[0]);
    const replacement = await connected('1000000002');
    assert.ok(first.destroyed);
    assert.equal(retried.eventNames().length, 0);
    notify(first, 'old', 'stale');
    notify(second, 'still-B', 'B active');
    notify(replacement, 'new-A', 'A replaced');
    await tick();
    assert.deepEqual(sent.slice(2).sort(), [['channel0', 'A replaced'], ['channel1', 'B active']]);

    let finish;
    waitForCheckIn = new Promise(resolve => { finish = resolve; });
    const checking = new Promise(resolve => { entered = resolve; });
    credentials[accounts[0]].gcm = { androidId: '1000000003', securityToken: 'token3' };
    manager.startListener(accounts[0]);
    await checking;
    manager.stopListener(accounts[0]);
    finish();
    await tick();
    notify(replacement, 'after-stop', 'removed');
    notify(second, 'after-stop', 'only B');
    await tick();
    assert.deepEqual(sent.slice(4), [['channel1', 'only B']]);
    assert.equal(sockets.get('1000000002'), replacement);
    assert.equal(sockets.has('1000000003'), false);
    assert.equal(replacement.destroyed, true);
    assert.equal(manager.isListenerActive(accounts[0]), false);
    assert.equal(manager.isListenerActive(accounts[1]), true);

    // An existing guild with a null preference starts receiving automatically.
    guilds[0].newsReceiver = null;
    credentials[accounts[0]].expireDate = Math.floor(Date.now() / 1000);
    notify(second, 'new-bulletin', 'news for both guilds');
    await tick();
    assert.deepEqual(sent.slice(-2), [['channel0', 'news for both guilds'], ['channel1', 'news for both guilds']]);
    guilds[0].newsReceiver = accounts[0];
    const before = sent.length;
    notify(second, 'other-delivery', 'news for both guilds');
    await tick();
    assert.equal(sent.length, before);
    credentials[accounts[1]].expireDate = 0;
    notify(second, 'all-expired', 'expired');
    await tick();
    assert.equal(sent.length, before);
});
