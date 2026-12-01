const test = require('node:test');
const assert = require('node:assert/strict');
const { MessageFlags } = require('discord.js');
const { setup, until, accounts, guilds, dm } = require('./fixtures/smart-devices.cjs');
const { AppMessage } = require('rustplus-ts');
const slash = require('../dist/src/discordGuildSlashCommands/despawn').default;

test('/despawn looks up dropped items by name, short name and signed ID without a paired server', async t => {
    const guildId = 'despawn-offline';
    guilds.set(guildId, { generalSettings: { language: 'en' } });
    t.after(() => guilds.delete(guildId));
    async function ask(options, allowed = true) {
        let reply;
        const ok = await slash.execute(dm, {
            guildId, allowed, options: { getString: key => options[key] ?? null },
            deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
            editReply: async content => { reply = content; }
        });
        assert.equal(ok, allowed);
        return reply;
    }
    const command = slash.getData('en').toJSON();
    assert.match(command.description, /despawn/);
    assert.deepEqual(command.options.map(option => option.name), ['name', 'id']);
    assert.equal(await ask({ name: 'torch', id: '-151838493' }), 'The default despawn time for Torch is 30 seconds.');
    assert.equal(await ask({ id: '-151838493' }), 'The default despawn time for Wood is 5 minutes.');
    assert.equal(await ask({ name: 'rifle.ak' }), 'The default despawn time for Assault Rifle is 1 hour.');
    assert.equal(await ask({ name: 'sunglasses' }), 'The default despawn time for Sunglasses is 20 minutes.');
    assert.match(await ask({ name: 'Apple Pie' }), /No despawn time is listed for Apple Pie/);
    assert.match(await ask({ id: '0' }), /No item found with the ID/);
    assert.match(await ask({ name: 'zzzz99999' }), /No item found with the name/);
    assert.match(await ask({}), /name or ID/);
    assert.doesNotMatch(await ask({ name: 'Torch' }, false), /30 seconds/);
});

test('two teammates get localized despawn times on one mock relay', async t => {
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
    assert.equal(await ask(accounts[0], '!despawn Workbench Level 2'), 'Workbench Level 2의 기본 소멸 시간은 40분입니다.');
    assert.equal(await ask(accounts[1], '!소멸 -151838493'), 'Wood의 기본 소멸 시간은 5분입니다.');
    assert.equal(await ask(accounts[0], '!소멸 torch'), 'Torch의 기본 소멸 시간은 30초입니다.');
    assert.equal(await ask(accounts[1], '!despawn Apple Pie'), 'Apple Pie의 소멸 시간 데이터가 없습니다.');
    assert.equal(sim.connections.length, 1);
});
