const test = require('node:test');
const assert = require('node:assert/strict');
const { MessageFlags } = require('discord.js');
const { setup, until, accounts, guilds, dm } = require('./fixtures/smart-devices.cjs');
const { AppMessage } = require('rustplus-ts');
const slash = require('../dist/src/discordGuildSlashCommands/decay').default;

test('/decay uses reference HP and per-environment times without a Rust connection', async t => {
    const guildId = 'decay-offline';
    guilds.set(guildId, { generalSettings: { language: 'en' } });
    t.after(() => guilds.delete(guildId));
    async function ask(params, allowed = true) {
        let reply;
        const ok = await slash.execute(dm, {
            guildId, allowed,
            options: { getString: key => params[key] ?? null, getInteger: key => params[key] ?? null },
            deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
            editReply: async result => { reply = result; }
        });
        assert.equal(ok, allowed);
        return reply;
    }
    const options = slash.getData('en').toJSON().options;
    assert.deepEqual(options.map(o => o.name), ['name', 'id', 'hp']);
    assert.equal(options[2].min_value, 0);
    assert.equal(await ask({ name: 'Sheet Metal Door' }), 'Sheet Metal Door (250/250) Decay: 8h');
    assert.equal(await ask({ id: '-2067472972', hp: 125 }), 'Sheet Metal Door (125/250) Decay: 4h');
    assert.equal(await ask({ name: 'door.hinged.metal', hp: 0 }), 'Sheet Metal Door (0/250) Decay: 0s');
    assert.equal(await ask({ name: 'ARMORED WALL', hp: 450 }), 'Armored Wall (450/2000) Decay: 2h 42m');
    assert.equal(await ask({ name: 'Minicopter', hp: 375 }), 'Minicopter (375/750) Outside: 4h, Inside: 1d');
    assert.equal(await ask({ name: 'Tug Boat', hp: 100 }), 'Tugboat (100/3000) Outside: 1h 12m');
    assert.match(await ask({ name: 'Stone Wall', hp: 501 }), /501 exceeds the maximum of 500/);
    assert.match(await ask({ name: 'Stone Wall', hp: -1 }), /whole number/);
    assert.match(await ask({ name: 'Wood' }), /No decay data/);
    assert.match(await ask({ id: '__proto__' }), /No item found with the ID/);
    assert.match(await ask({ name: 'zzzz99999' }), /No item found with the name/);
    assert.match(await ask({}), /name or ID/);
    assert.doesNotMatch(await ask({ name: 'Stone Wall' }, false), /Stone Wall/);
});

test('two teammates can use !decay and !부식 over the same mock relay', async t => {
    const { instance, sim } = await setup(t, true);
    const guild = guilds.get(instance.guildId);
    guild.blacklist = { steamIds: [] };
    Object.assign(guild.generalSettings, {
        language: 'ko', inGameChatFunctionalityEnabled: true, inGameChatCommandsEnabled: true,
        inGameChatBotUnmuted: true, inGameChatMessageDelay: 0, inGameChatTrademark: ''
    });
    sim.teamReplies = [];
    async function ask(steamId, message) {
        const next = sim.teamReplies.length + 1;
        sim.socket.send(AppMessage.toBinary(AppMessage.create({ broadcast: { teamMessage: {
            message: { steamId, name: 'Player', message }
        } } })));
        await until(() => sim.teamReplies.length >= next);
        return sim.teamReplies[next - 1].text;
    }
    assert.equal(await ask(accounts[0], '!decay Workbench Level 2'), 'Workbench Level 2 (500/500) 부식: 4d');
    assert.equal(await ask(accounts[1], '!부식 Workbench Level 2 250'), 'Workbench Level 2 (250/500) 부식: 2d');
    assert.equal(await ask(accounts[0], '!부식 Solo Submarine 250'), 'Solo Submarine (250/500) 실외: 1h 30m, 수중: 1h');
    assert.equal(await ask(accounts[1], '!decay -2067472972 125'), 'Sheet Metal Door (125/250) 부식: 4h');
    assert.match(await ask(accounts[0], '!부식 Stone Wall 12.5'), /0 이상의 정수/);
    assert.match(await ask(accounts[1], '!decay Stone Wall 501'), /최대 HP 500/);
    assert.equal(sim.connections.length, 1);
});
