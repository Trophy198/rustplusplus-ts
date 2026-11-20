const test = require('node:test');
const assert = require('node:assert/strict');
const { MessageFlags } = require('discord.js');
const { setup, until, accounts, guilds, dm, ConnectionStatus } = require('./fixtures/smart-devices.cjs');
const { AppMessage } = require('rustplus-ts');
const app = require('../dist/index');
const ready = require('../dist/src/discordEvents/ready');
const slash = require('../dist/src/discordGuildSlashCommands/uptime').default;

async function query(guildId, command, allowed = true) {
    let text;
    const ok = await slash.execute(dm, { guildId, allowed, options: { getSubcommand: () => command },
        deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
        editReply: async content => { text = content; }
    });
    return { ok, text };
}

test('bot uptime starts at the first Discord ready and works without a Rust server', async t => {
    const guildId = 'uptime-no-rust';
    guilds.set(guildId, { guildId, serverToView: null, serverInfoMap: {}, generalSettings: { language: 'ko' } });
    t.after(() => guilds.delete(guildId));
    let now = 25000;
    t.mock.method(performance, 'now', () => now);
    dm.readySinceMs = null;
    assert.equal((await query(guildId, 'bot')).text, '봇 오프라인');
    const offline = await query(guildId, 'server');
    assert.equal(offline.text, 'Rust+ 연결 오프라인');
    // Exercise the production ready handler with an empty Discord guild list.
    dm.client = { guilds: { cache: new Map() } };
    dm.getGuildIds = async () => [];
    dm.registerGlobalSlashCommands = async () => {};
    app.config.discord = {};
    app.guildInstanceManager.getGuildInstanceGuildIds = () => [];
    app.credentialsManager.getDiscordUserIdToSteamIdsMap = () => ({});
    assert.equal(ready.once, true);
    await ready.execute(dm);
    assert.equal((await query(guildId, 'bot')).text, '봇 0s');
    now += 90061000;
    await ready.execute(dm);
    assert.equal((await query(guildId, 'bot')).text, '봇 1d 1h 1m 1s');
    assert.equal((await query(guildId, 'bot', false)).ok, false);
    assert.deepEqual(slash.getData('ko').toJSON().options.map(o => o.name), ['bot', 'server']);
});

for (const relay of [false, true]) {
    test('slash and game uptime across an automatic ' + (relay ? 'relay' : 'direct') + ' reconnect', async t => {
        let now = 90000;
        t.mock.method(performance, 'now', () => now);
        dm.readySinceMs = 0;
        const { instance, sim } = await setup(t, relay);
        await until(() => sim.connections?.length === 1 && instance.connectionStatus === ConnectionStatus.Connected);
        const guild = guilds.get(instance.guildId);
        guild.serverToView = instance.serverId;
        guild.blacklist = { steamIds: [] };
        Object.assign(guild.generalSettings, {
            inGameChatFunctionalityEnabled: true, inGameChatCommandsEnabled: true, inGameChatBotUnmuted: true,
            inGameChatMessageDelay: 0, inGameChatTrademark: ''
        });
        sim.teamReplies = [];
        const game = async () => {
            const next = sim.teamReplies.length + 1;
            sim.socket.send(AppMessage.toBinary(AppMessage.create({ broadcast: { teamMessage: {
                message: { steamId: accounts[1], name: 'Ekawa', message: '!uptime' }
            } } })));
            await until(() => sim.teamReplies.length === next);
            return sim.teamReplies[next - 1].text;
        };
        const discord = async sub => (await query(guild.guildId, sub)).text;
        now = 120000;
        assert.equal(await discord('server'), 'Rust+ connection 30s');
        assert.equal(await game(), 'Bot 2m · Rust+ connection 30s');
        sim.socket.terminate();
        await until(() => instance.connectionStatus === ConnectionStatus.Reconnecting);
        now += 15000;
        assert.equal(await discord('server'), 'Rust+ connection Offline');
        assert.equal(await discord('bot'), 'Bot 2m 15s');
        await until(() => sim.connections.length === 2 && instance.connectionStatus === ConnectionStatus.Connected);
        assert.equal(await discord('server'), 'Rust+ connection 0s');
        assert.equal(await game(), 'Bot 2m 15s · Rust+ connection 0s');
        now += 7000;
        assert.equal(await game(), 'Bot 2m 22s · Rust+ connection 7s');
        assert.equal(await discord('server'), 'Rust+ connection 7s');
        guild.serverToView = null;
        assert.equal(await discord('server'), 'Rust+ connection 7s');
        guild.serverInfoMap.other = { active: true };
        assert.equal((await query(guild.guildId, 'server')).ok, false);
        guild.serverToView = 'other';
        assert.equal(await discord('server'), 'Rust+ connection Offline');
        guild.serverToView = instance.serverId;
        await instance.shutdown();
        assert.equal(await discord('server'), 'Rust+ connection Offline');
        assert.equal(await discord('bot'), 'Bot 2m 22s');
    });
}
