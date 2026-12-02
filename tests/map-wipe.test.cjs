const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createCanvas } = require('@napi-rs/canvas');
const { accounts, guilds, dm, setup, until } = require('./fixtures/smart-devices.cjs');
const app = require('../dist/index');
const views = require('../dist/src/discordUtils/discordMessages');
const { GuildInstanceManager, isValidServerInfo } = require('../dist/src/managers/guildInstanceManager');
const { RustPlusMap } = require('../dist/src/structures/rustPlusMap');

const firstWipe = 1700000000;
function makeMap(color) {
    const canvas = createCanvas(12, 12);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 12, 12);
    return { width: 12, height: 12, jpgImage: canvas.toBuffer('image/jpeg') };
}
async function fixture(t, relay) {
    const { instance, sim, server } = await setup(t, relay);
    const guild = guilds.get(instance.guildId);
    const activity = [];
    let deliver = async () => ({ id: 'sent' });
    const previous = dm.sendUpdateMessage;
    t.mock.method(dm, 'sendUpdateMessage', async (id, content, channel, ...args) => {
        if (channel !== guild.guildChannelIds.activity) return previous(id, content, channel, ...args);
        assert.equal(id, guild.guildId);
        assert.equal(content.enforceNonce, true);
        const notice = { embed: content.embeds[0].toJSON(), image: content.files?.[0].attachment,
            nonce: content.nonce, content: content.content, mentions: content.allowedMentions.parse };
        activity.push(notice);
        return deliver(notice);
    });
    const ticks = t.mock.method(instance, 'startServerPollingHandler', () => {});
    t.mock.method(views, 'sendInformationChannelMapMessage', async () => {});
    t.mock.method(RustPlusMap.prototype, 'writeImage', async () => 'fixture.png');
    const maps = t.mock.method(instance.rustPlus, 'getMapAsync');
    const reconnect = async account => {
        await instance.shutdown();
        server.requesterSteamId = account;
        const count = ticks.mock.callCount();
        await instance.startup();
        await until(() => ticks.mock.callCount() > count);
    };
    sim.map = makeMap('blue');
    sim.info = { wipeTime: firstWipe, seed: 11 };
    return { instance, sim, server, guild, activity, maps, reconnect, setDelivery(fn) { deliver = fn; },
        tick: () => instance.serverPolling(instance.pollVersion) };
}

for (const relay of [false, true]) {
    test('wipe delivery over ' + (relay ? 'relay' : 'direct') + ' survives requester switches', async t => {
        const { guild, sim, server, activity, maps, reconnect, tick } = await fixture(t, relay);
        await reconnect(accounts[0]);
        assert.equal(server.lastWipeTime, firstWipe);
        assert.equal(activity.length, 0);
        sim.map = makeMap('orange'); // A different JPEG with the same save is not a wipe.
        await reconnect(accounts[1]);
        assert.equal(activity.length, 0);
        sim.info.wipeTime++;
        const priorMaps = maps.mock.callCount();
        await reconnect(accounts[0]);
        assert.equal(maps.mock.callCount(), priorMaps + 1);
        assert.equal(activity.length, 1);
        assert.equal(activity[0].embed.title, 'Server wipe detected');
        assert.equal(activity[0].embed.description, '<t:1700000001:F>');
        assert.equal(activity[0].embed.footer.text, server.name);
        assert.deepEqual(activity[0].image, sim.map.jpgImage);
        assert.deepEqual(activity[0].mentions, []);
        await reconnect(accounts[1]);
        const afterReconnect = maps.mock.callCount();
        for (const stamp of [0, firstWipe, firstWipe + 1, 0xffffffff]) {
            sim.info.wipeTime = stamp;
            await tick();
        }
        assert.equal(activity.length, 1);
        assert.equal(maps.mock.callCount(), afterReconnect);
        guild.generalSettings.mapWipeNotifyEveryone = true;
        sim.info.wipeTime = firstWipe + 2;
        sim.map = undefined;
        await Promise.all([tick(), tick()]);
        assert.equal(activity.length, 2);
        assert.equal(maps.mock.callCount(), afterReconnect + 1);
        assert.equal(activity[1].image, undefined);
        assert.equal(activity[1].content, '@everyone');
        assert.deepEqual(activity[1].mentions, ['everyone']);
        assert.notEqual(activity[0].nonce, activity[1].nonce);
        assert.equal(server.lastWipeTime, firstWipe + 2);
    });
}

test('failed Discord delivery retries with the same nonce and the confirmed wipe survives reload', async t => {
    const { server, instance, guild, sim, activity, tick, setDelivery } = await fixture(t, true);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpp-wipe-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const open = () => new GuildInstanceManager(dir, path.resolve('src/templates'));
    const db = open();
    db.addNewGuildInstance(guild.guildId);
    const saved = db.getGuildInstance(guild.guildId);
    const key = instance.serverId;
    saved.serverInfoMap[key] = server;
    t.mock.method(app.guildInstanceManager, 'updateGuildInstance', id => db.updateGuildInstance(id));
    assert.ok(isValidServerInfo(JSON.parse(JSON.stringify(server))));
    await tick();
    assert.equal(open().getGuildInstance(guild.guildId).serverInfoMap[key].lastWipeTime, firstWipe);
    sim.info.wipeTime++;
    setDelivery(async () => undefined);
    await tick();
    assert.equal(activity.length, 2); // Retry without the attachment if the upload fails.
    assert.deepEqual(activity[0].image, sim.map.jpgImage);
    assert.equal(activity[1].image, undefined);
    assert.equal(server.lastWipeTime, firstWipe);
    setDelivery(async () => ({ id: 'sent' }));
    await tick();
    assert.equal(activity.length, 3);
    assert.equal(new Set(activity.map(e => e.nonce)).size, 1);
    guild.serverInfoMap[key] = open().getGuildInstance(guild.guildId).serverInfoMap[key];
    await tick();
    assert.equal(activity.length, 3);
    assert.equal(guild.serverInfoMap[key].lastWipeTime, firstWipe + 1);
    assert.equal(isValidServerInfo({ ...server, lastWipeTime: 'bad' }), false);
});

test('a pending map from a closed session cannot announce a wipe', async t => {
    const { instance, server, sim, activity, tick, maps } = await fixture(t, false);
    await tick();
    sim.info.wipeTime++;
    const hold = Promise.withResolvers();
    let waiting = false;
    maps.mock.mockImplementationOnce(() => { waiting = true; return hold.promise; });
    const work = tick();
    await until(() => waiting);
    await instance.shutdown();
    hold.resolve(require('rustplus-ts').AppResponse.create({ map: sim.map }));
    await work;
    assert.equal(activity.length, 0);
    assert.equal(server.lastWipeTime, firstWipe);
});
