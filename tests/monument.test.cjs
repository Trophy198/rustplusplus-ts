const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, until, accounts, guilds, ConnectionStatus } = require('./fixtures/smart-devices.cjs');
const rp = require('rustplus-ts');
const { RustPlusMap } = require('../dist/src/structures/rustPlusMap');
const { RustPlusMapMarkers } = require('../dist/src/structures/rustPlusMapMarkers');
const views = require('../dist/src/discordUtils/discordMessages');

const monument = (token, x, y, isCustomName = false) => ({ token, x, y, isCustomName });
const member = (steamId, x, y) => ({ steamId, x, y, isAlive: true, isOnline: true });
const tunnels = ['DungeonBase', 'train_tunnel_display_name', 'train_tunnel_link_display_name'];

async function setupChat(t, relay) {
    const { instance, sim } = await setup(t, relay);
    const guild = guilds.get(instance.guildId);
    guild.blacklist = { steamIds: [] };
    Object.assign(guild.generalSettings, {
        language: 'ko', inGameChatFunctionalityEnabled: true, inGameChatCommandsEnabled: true,
        inGameChatBotUnmuted: true, inGameChatMessageDelay: 0, inGameChatTrademark: ''
    });
    sim.teamReplies = [];
    sim.info = { mapSize: 3000 };
    sim.team = { members: [member(accounts[0], 304, 403), member(accounts[1], -10, 20)] };
    sim.map = { monuments: [...tunnels.map(token => monument(token, 304, 403)),
        monument('airfield_display_name', 300, 400), monument('oil_rig_small', -10, 19.4)] };
    // Keep the real getMap wire response; the command uses only monument metadata.
    const renders = t.mock.method(RustPlusMap.prototype, 'writeImage', async () => 'map.png');
    t.mock.method(views, 'sendInformationChannelMapMessage', async () => {});
    const ask = async (id, command) => {
        const start = sim.teamReplies.length;
        const message = { steamId: id, name: 'Player', message: command };
        sim.socket.send(rp.AppMessage.toBinary(rp.AppMessage.create({ broadcast: { teamMessage: { message } } })));
        await until(() => sim.teamReplies.length > start);
        return sim.teamReplies[start].text;
    };
    return { instance, sim, guild, renders, ask };
}

for (const relay of [false, true]) {
    test('both senders locate different monuments without another map request on ' + (relay ? 'relay' : 'direct'),
        async t => {
            const { instance, sim, renders, ask } = await setupChat(t, relay);
            assert.match(await ask(accounts[0], '!monument'), /지도를 받지/);
            const maps = t.mock.method(instance.rustPlus, 'getMapAsync');
            await instance.setupRequesting();
            const reads = t.mock.method(instance.rustPlus, 'getTeamInfoAsync');
            assert.equal(await ask(accounts[0], '!기념물'), '가장 가까운 기념물은 비행장 · 5m [C17]');
            assert.equal(await ask(accounts[1], '!monument'), '가장 가까운 기념물은 석유 굴착지 · 1m');
            assert.match(await ask('76561198000000003', '!monument'), /내 현재 위치/);
            assert.equal(await ask(accounts[0], '!monument ignored'), '!monument만 입력해 주세요.');
            assert.equal(reads.mock.callCount(), 1);
            assert.equal(maps.mock.callCount(), 1);
            assert.equal(renders.mock.callCount(), 1);

            const old = sim.socket;
            sim.map = { monuments: [monument('새 항구', 0, 0, true)] };
            sim.team.members[1] = member(accounts[1], 0, 0);
            old.close();
            await until(() => sim.socket !== old && instance.rpMap?.appMap.monuments[0]?.token === '새 항구');
            assert.equal(await ask(accounts[1], '!기념물'), '가장 가까운 기념물은 새 항구 · 0m [A19]');
            assert.equal(reads.mock.callCount(), 2);
            assert.equal(maps.mock.callCount(), 2);
            assert.equal(renders.mock.callCount(), 2);
        });
}

test('handles empty maps, invalid positions, custom names and equal-distance markers deterministically', async t => {
    const { instance, ask, sim, guild } = await setupChat(t, false);
    guild.generalSettings.language = 'en';
    await instance.setupRequesting();
    // The fixture owns the cached positions below. Discard the in-flight poll before installing them.
    instance.stopServerPollingHandler();
    instance.lastServerPollSuccessful = true;
    instance.rpTeamInfo = { appTeamInfo: sim.team };
    const caller = sim.team.members[0];
    const reads = t.mock.method(instance.rustPlus, 'getTeamInfoAsync');
    for (const markers of [[], [...tunnels.map(token => monument(token, 0, 0)),
        monument('  ', 304, 403), monument('bad', Infinity, 403)]]) {
        instance.rpMap.updateMap(rp.AppMap.create({ monuments: markers }));
        assert.match(await ask(accounts[0], '!monument'), /no named monuments/);
    }
    instance.rpMap.updateMap(rp.AppMap.create({ monuments: [
        monument('airfield_display_name', 307, 403, true), monument('outpost', 301, 403)] }));
    assert.equal(await ask(accounts[0], '!monument'), 'Nearest monument: airfield_display_name · 3 m [C17]');
    for (const invalid of [{ isAlive: false }, { isOnline: false }, { x: NaN }, { y: Infinity }]) {
        sim.team.members[0] = { ...caller, ...invalid };
        assert.match(await ask(accounts[0], '!monument'), /no current position/);
    }
    assert.equal(reads.mock.callCount(), 0);
});

test('two senders share a pending roster and get no stale replies after the connection closes', async t => {
    const { instance, sim } = await setupChat(t, true);
    await instance.setupRequesting();
    sim.holdTeam = true;
    const message = { steamId: accounts[0], name: 'Player', message: '!monument' };
    const send = t.mock.method(instance, 'sendPrefixCommandResponse');
    const reads = t.mock.method(instance.rustPlus, 'getTeamInfoAsync');
    const pending = instance.prefixCommandHandler(message, true);
    await until(() => sim.pending);
    const second = instance.prefixCommandHandler({ ...message, steamId: accounts[1] }, true);
    sim.socket.close();
    await until(() => instance.connectionStatus === ConnectionStatus.Reconnecting);
    assert.deepEqual(await Promise.all([pending, second]), [true, true]);
    assert.equal(reads.mock.callCount(), 1);
    assert.equal(send.mock.callCount(), 0);
});

test('marker updates on a map with no monuments keep tracking the CH47 without reporting a crate', async t => {
    const { instance, sim, guild } = await setupChat(t, false);
    guild.generalSettings.language = 'en';
    sim.map = { monuments: [] };
    await instance.setupRequesting();
    const notify = t.mock.method(instance, 'sendEventNotification', () => {});
    const markers = new RustPlusMapMarkers(instance, rp.AppMapMarkers.create());
    for (const x of [100, 120]) {
        const ch47 = { type: rp.AppMarkerType.CH47, id: 1, x, y: 100 };
        markers.updateMapMarkers(rp.AppMapMarkers.create({ markers: [ch47] }));
    }
    assert.equal(markers.ch47s[0].x, 120);
    assert.equal(markers.ch47MetaData[1].lockedCrateNotified, false);
    assert.ok(!notify.mock.calls.some(call => call.arguments[0] === 'ch47MaybeDroppedLockedCrate'));
});
