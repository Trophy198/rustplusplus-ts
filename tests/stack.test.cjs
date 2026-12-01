const test = require('node:test');
const assert = require('node:assert/strict');
const { MessageFlags } = require('discord.js');
const { setup, until, accounts, guilds, dm } = require('./fixtures/smart-devices.cjs');
const { AppMessage } = require('rustplus-ts');
const slash = require('../dist/src/discordGuildSlashCommands/stack').default;
const catalog = require('../src/staticFiles/items.json');
const stacks = require('../src/staticFiles/rustlabsStackData.json');

async function askDiscord(guildId, options, allowed = true) {
    let reply;
    const ok = await slash.execute(dm, {
        guildId, allowed, options: { getString: key => options[key] ?? null },
        deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
        editReply: async text => { reply = text; }
    });
    assert.equal(ok, allowed);
    return reply;
}

test('/stack looks up inventory items offline and distinguishes missing stack data from unknown inputs', async t => {
    const guildId = 'stack-offline';
    guilds.set(guildId, { generalSettings: { language: 'en' } });
    t.after(() => guilds.delete(guildId));
    const cmd = slash.getData('en').toJSON();
    assert.equal(cmd.name, 'stack');
    assert.deepEqual(cmd.options.map(o => o.name), ['name', 'id']);
    const wood = 'Wood · Maximum per slot: 1000';
    assert.equal(await askDiscord(guildId, { id: '-151838493' }), wood);
    assert.equal(await askDiscord(guildId, { name: 'WOOD', id: '1414245522' }), wood);
    assert.equal(await askDiscord(guildId, { name: 'metal.fragments' }), 'Metal Fragments · Maximum per slot: 1000');
    assert.equal(await askDiscord(guildId, { name: 'Wod Storage Box' }), 'Wood Storage Box · Maximum per slot: 1');
    const component = await askDiscord(guildId, { name: 'component.box.wood.large' });
    assert.match(component, /Wood Storage Box · Maximum per slot: 1$/);
    assert.match(await askDiscord(guildId, { name: 'Apple Pie' }), /Apple Pie · Maximum per slot: 3$/);
    assert.match(await askDiscord(guildId, { name: 'zzzz99999' }), /No item found with the name/);
    assert.match(await askDiscord(guildId, { id: 'wood' }), /No item found with the ID/);
    assert.match(await askDiscord(guildId, {}), /name or ID/);
    assert.doesNotMatch(await askDiscord(guildId, { name: 'Rope' }, false), /50 ft/);
});

test('/stack uses game quantities and preserves legacy units for every bundled ID', async t => {
    const guildId = 'stack-catalog';
    guilds.set(guildId, { generalSettings: { language: 'en' } });
    t.after(() => guilds.delete(guildId));
    for (const [id, { quantity }] of Object.entries(stacks)) {
        const unit = quantity.match(/^\d+(\s+\S+)$/)?.[1] ?? '';
        const value = catalog[id]?.stackable === undefined ? quantity : String(catalog[id].stackable) + unit;
        const expected = `${catalog[id]?.name ?? id} · Maximum per slot: ${value}`;
        assert.equal(await askDiscord(guildId, { id }), expected, id);
    }
});

test('two teammates get the same stack limits as Discord on one mock Rust+ relay', async t => {
    const { instance, sim } = await setup(t, true);
    const guild = guilds.get(instance.guildId);
    guild.blacklist = { steamIds: [] };
    Object.assign(guild.generalSettings, {
        language: 'ko', inGameChatFunctionalityEnabled: true, inGameChatCommandsEnabled: true,
        inGameChatBotUnmuted: true, inGameChatMessageDelay: 0, inGameChatTrademark: ''
    });
    sim.teamReplies = [];
    async function ask(account, text) {
        const next = sim.teamReplies.length + 1;
        sim.socket.send(AppMessage.toBinary(AppMessage.create({ broadcast: { teamMessage: {
            message: { steamId: account, name: 'Player', message: text }
        } } })));
        await until(() => sim.teamReplies.length >= next);
        return sim.teamReplies[next - 1].text;
    }
    const rope = await ask(accounts[0], '!stack Rope');
    assert.equal(rope, 'Rope · 슬롯당 최대 50 ft');
    assert.equal(rope, await askDiscord(instance.guildId, { name: 'rope' }));
    assert.equal(await ask(accounts[1], '!스택 -151387974'), 'Deluxe Christmas Lights · 슬롯당 최대 150 ft');
    assert.equal(await ask(accounts[0], '!스택 Workbench Level 2'), 'Workbench Level 2 · 슬롯당 최대 1');
    assert.equal(await ask(accounts[1], '!stack metal.fragments'), 'Metal Fragments · 슬롯당 최대 1000');
    assert.equal(sim.connections.length, 1);
});
