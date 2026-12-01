const test = require('node:test');
const assert = require('node:assert/strict');
const { MessageFlags } = require('discord.js');
const { setup, until, accounts, guilds, dm } = require('./fixtures/smart-devices.cjs');
const { AppMessage } = require('rustplus-ts');
const slash = require('../dist/src/discordGuildSlashCommands/craft').default;
const { lookupCraft } = require('../dist/src/handlers/craft');

test('/craft works without a paired server and uses recipe runs for quantities', async t => {
    const guildId = 'craft-offline';
    guilds.set(guildId, { generalSettings: { language: 'en' } });
    t.after(() => guilds.delete(guildId));
    async function query(params, allowed = true) {
        let reply;
        await slash.execute(dm, {
            guildId, allowed,
            options: { getString: key => params[key] ?? null, getInteger: key => params[key] ?? null },
            deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
            editReply: async message => { reply = message; }
        });
        return reply;
    }
    const options = slash.getData('en').toJSON().options;
    assert.deepEqual(options.map(o => o.name), ['name', 'id', 'quantity']);
    assert.equal(options[2].min_value, 1);
    const reply = await query({ id: '-2072273936', quantity: 2 });
    const embed = reply.embeds[0].toJSON();
    assert.equal(embed.title, 'Bandage ×2');
    assert.equal(embed.description, 'Cloth ×8');
    assert.deepEqual(embed.fields, [{ name: 'Time', value: '6s' }]);
    assert.equal((await query({ name: 'workbench2' })).embeds[0].data.title, 'Workbench Level 2');
    assert.equal((await query({ name: 'Bandge', id: '-1' })).embeds[0].data.title, 'Bandage');
    assert.match(await query({}), /name or ID/);
    assert.match(await query({ id: 'not-an-id' }), /No item found with the ID/);
    assert.match(await query({ name: 'zzzzz99999' }), /No item found with the name/);
    assert.match(await query({ name: 'Wood' }), /No crafting recipe/);
    assert.match(await query({ name: 'Bandage', quantity: Number.MAX_SAFE_INTEGER }), /positive whole number/);
    assert.equal(typeof await query({ name: 'Bandage' }, false), 'string');
    assert.deepEqual(lookupCraft('en', 'fluid.switch', 1), {
        title: 'Fluid Switch & Pump', time: 'Unknown', ingredients: ['Metal Fragments ×150']
    });
});

test('paired teammates can look up recipes through game chat on the mock relay', async t => {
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
        await until(() => sim.teamReplies.length === next);
        return sim.teamReplies[next - 1].text;
    }
    assert.equal(await ask(accounts[0], '!craft -2072273936'), 'Bandage (1–5 sec): Cloth ×4');
    const errors = t.mock.method(console, 'error', () => {});
    assert.equal(await ask(accounts[1], '!제작 BANDAGE 2'), 'Bandage ×2 (6s): Cloth ×8');
    assert.ok(!errors.mock.calls.some(call => String(call.arguments[0]).includes('prefixCommand-')));
    errors.mock.restore();
    assert.match(await ask(accounts[0], '!craft Workbench Level 2'), /^Workbench Level 2 \(11–45 sec\)/);
    assert.match(await ask(accounts[1], '!craft Workbench Level 2 3'), /Scrap ×1500/);
    assert.match(await ask(accounts[0], '!craft Bandage -2'), /양의 정수/);
    assert.match(await ask(accounts[1], '!craft Bandage 1.5'), /양의 정수/);
    assert.equal(sim.connections.length, 1);
});
