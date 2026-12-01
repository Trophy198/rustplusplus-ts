const test = require('node:test');
const assert = require('node:assert/strict');
const { MessageFlags } = require('discord.js');
const { setup, until, accounts, guilds, dm, light, pump, ConnectionStatus } = require('./fixtures/smart-devices.cjs');
const { AppEntityType, AppMessage } = require('rustplus-ts');
const slash = require('../dist/src/discordGuildSlashCommands/upkeep').default;
const costs = require('../src/staticFiles/rustlabsUpkeepData.json');
const catalog = require('../src/staticFiles/items.json');

test('/upkeep resolves item and building costs offline, preserving every material and quantity range', async t => {
    const guildId = 'upkeep-offline';
    guilds.set(guildId, { generalSettings: { language: 'en' } });
    t.after(() => guilds.delete(guildId));
    async function ask(options, allowed = true) {
        let reply;
        const ok = await slash.execute(dm, {
            guildId, allowed, options: { getString: key => options[key] ?? null },
            deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
            editReply: async text => { reply = text; }
        });
        assert.equal(ok, allowed);
        return reply;
    }
    assert.deepEqual(slash.getData('en').toJSON().options.map(option => option.name), ['name', 'id']);
    for (const [category, entries] of Object.entries(costs)) {
        for (const [key, materials] of Object.entries(entries)) {
            const name = catalog[key]?.name ?? key;
            const expected = materials.map(row => catalog[row.id].name + ' ×' + row.quantity).join(', ');
            assert.equal(await ask(category === 'items' ? { id: key } : { name: key }), name + ' upkeep: ' + expected);
        }
    }
    assert.equal(await ask({ name: 'Stone Wal', id: '-2067472972' }), 'Stone Wall upkeep: Stones ×30–100');
    assert.equal(await ask({ name: 'door.hinged.metal' }), 'Sheet Metal Door upkeep: Metal Fragments ×15–50');
    assert.equal(await ask({ name: 'Elevator' }), 'Elevator upkeep: High Quality Metal ×1, Metal Fragments ×20–67');
    assert.match(await ask({ name: 'Stone Stairs Spiral Triangle' }), /No upkeep cost/);
    assert.match(await ask({ name: 'Wood' }), /No upkeep cost/);
    assert.match(await ask({ name: 'zzzz99999' }), /No item found with the name/);
    assert.match(await ask({ id: 'Stone Wall' }), /No item found with the ID/);
    assert.match(await ask({}), /name or ID/);
    assert.doesNotMatch(await ask({ name: 'Stone Wall' }, false), /Stones/);
});

function teamChat(instance, sim) {
    const guild = guilds.get(instance.guildId);
    guild.blacklist = { steamIds: [] };
    Object.assign(guild.generalSettings, {
        language: 'ko', inGameChatFunctionalityEnabled: true, inGameChatCommandsEnabled: true,
        inGameChatBotUnmuted: true, inGameChatMessageDelay: 0, inGameChatTrademark: ''
    });
    sim.teamReplies = [];
    return async (steamId, message, count = 1) => {
        const start = sim.teamReplies.length;
        sim.socket.send(AppMessage.toBinary(AppMessage.create({ broadcast: { teamMessage: {
            message: { steamId, name: 'Player', message }
        } } })));
        await until(() => sim.teamReplies.length >= start + count);
        return sim.teamReplies.slice(start).map(reply => reply.text);
    };
}

test('!upkeep lists each current-server TC once and uses the monitor cache for both paired teammates', async t => {
    const { instance, sim, devices, states, requests, pair } = await setup(t, false, AppEntityType.StorageMonitor);
    const guild = guilds.get(instance.guildId);
    const ask = teamChat(instance, sim);
    devices[light].name = 'Main';
    devices[pump].name = 'Annex';
    guild.serverToView = 'other';
    guild.serverInfoMap.other = { storageMonitorConfigMap: { '123': { ...devices[light], name: 'Foreign TC' } } };
    await pair(light, 1);
    let count = requests.length;
    const active = await ask(accounts[0], '!upkeep');
    assert.equal(active.length, 1);
    assert.ok(active[0].startsWith(`Main [${light}] · `) && active[0].endsWith(' 남음'));
    // Advance wall time to expiry without refreshing the cached monitor or pausing socket timers.
    const realNow = Date.now;
    let offset = states.get(light).protectionExpiry * 1000 - realNow() - 65_000;
    const clock = t.mock.method(Date, 'now', () => realNow() + offset);
    try {
        const [remaining] = await ask(accounts[1], '!유지시간');
        assert.ok(remaining.startsWith(`Main [${light}] · 1m`) && remaining.endsWith(' 남음'));
        offset += 65_000;
        assert.deepEqual(await ask(accounts[0], '!upkeep'), [`Main [${light}] · 부식 중`]);
    } finally {
        clock.mock.restore();
    }
    assert.equal(requests.length, count);

    states.set(pump, { capacity: 29, protectionExpiry: Math.floor(Date.now() / 1000) - 1 });
    await instance.storageMonitors.refresh(pump);
    states.set(light, { capacity: 0 });
    await instance.storageMonitors.refresh(light);
    count = requests.length;
    assert.deepEqual(await ask(accounts[1], '!유지시간', 2), [
        `Main [${light}] · 저장 모니터 신호 없음`, `Annex [${pump}] · 부식 중`
    ]);
    assert.equal(requests.length, count);

    sim.readError = true;
    await instance.storageMonitors.refresh(light);
    assert.deepEqual(await ask(accounts[0], '!upkeep', 2), [
        `Main [${light}] · 재고를 조회할 수 없습니다`, `Annex [${pump}] · 부식 중`
    ]);
    sim.readError = false;
    for (const id of [light, pump]) {
        states.set(id, { capacity: 48, items: [] });
        await instance.storageMonitors.refresh(id);
    }
    assert.deepEqual(await ask(accounts[1], '!유지시간'), ['이 서버에 등록된 공구함 모니터가 없습니다.']);
});

test('!upkeep uses the newly restored expiry after a relay reconnect without extra entity requests', async t => {
    const { instance, sim, states, devices, requests } = await setup(t, true, AppEntityType.StorageMonitor);
    const ask = teamChat(instance, sim);
    devices[light].name = 'Base';
    await ask(accounts[1], '!유지시간');
    const previous = sim.socket;
    const count = requests.length;
    previous.close();
    await until(() => instance.connectionStatus === ConnectionStatus.Reconnecting);
    assert.equal(instance.storageMonitors.value(light), undefined);
    states.set(light, { capacity: 29, protectionExpiry: 0 });
    await until(() => sim.socket !== previous && instance.storageMonitors.value(light)?.capacity === 29);
    assert.deepEqual(await ask(accounts[0], '!upkeep'), [`Base [${light}] · 부식 중`]);
    assert.deepEqual(requests.slice(count).map(r => [r.entityId, r.playerId]), [[light, accounts[0]]]);
});
