const test = require('node:test');
const assert = require('node:assert/strict');
const { MessageFlags } = require('discord.js');
const { setup, until, accounts, guilds, dm } = require('./fixtures/smart-devices.cjs');
const { AppMessage } = require('rustplus-ts');
const slash = require('../dist/src/discordGuildSlashCommands/recycle').default;
const { lookupRecycle, recyclerTypes } = require('../dist/src/handlers/recycle');
const recipes = require('../src/staticFiles/rustlabsRecycleData.json');

test('/recycle shows per-item odds and combined expected final quantities for the chosen machine', async t => {
    const guildId = 'recycle-offline';
    guilds.set(guildId, { generalSettings: { language: 'en' } });
    t.after(() => guilds.delete(guildId));
    async function ask(options, allowed = true) {
        let reply;
        const ok = await slash.execute(dm, {
            guildId, allowed,
            options: { getString: key => options[key] ?? null, getInteger: key => options[key] ?? null },
            deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
            editReply: async value => { reply = typeof value === 'string' ? value : value.embeds[0].toJSON(); }
        });
        assert.equal(ok, allowed);
        return reply;
    }
    const options = slash.getData('en').toJSON().options;
    assert.deepEqual(options.map(option => option.name), ['name', 'id', 'quantity', 'recycler-type']);
    assert.equal(options[2].min_value, 1);
    assert.deepEqual(options[3].choices.map(choice => choice.value), recyclerTypes);
    const rifle = await ask({ name: 'rifle.ak', quantity: 10, id: '-151838493' });
    assert.deepEqual(rifle, await ask({ id: '1545779598', quantity: 10 }));
    assert.equal(rifle.title, 'Assault Rifle ×10 (Recycler)');
    assert.deepEqual(rifle.fields, [
        { name: 'Output per item', value: 'High Quality Metal ×30\nWood ×120\nMetal Spring ×3\nRifle Body ×1 (60%)' },
        { name: 'Expected final materials', value: 'High Quality Metal ×372\nWood ×1200\nScrap ×540' }
    ]);
    const safe = await ask({ name: 'Asault Rifle', 'recycler-type': 'safe-zone-recycler' });
    assert.equal(safe.title, 'Assault Rifle (Safe Zone Recycler)');
    assert.match(safe.fields[0].value, /Rifle Body ×1 \(40%\)/);
    assert.equal(safe.fields[1].value, 'High Quality Metal ×22.8\nWood ×80\nScrap ×24');
    const shred = await ask({ name: 'Storage Vehicle Module', quantity: 2, 'recycler-type': 'shredder' });
    assert.equal(shred.fields[1].value, 'Metal Fragments ×50\nWood ×124');
    assert.match(await ask({ name: 'Bandage', 'recycler-type': 'shredder' }), /No output.*Bandage.*Shredder/);
    assert.match(await ask({ name: 'Wood' }), /No recycling data.*Wood/);
    assert.match(await ask({}), /name or ID/);
    assert.match(await ask({ id: 'not-an-id' }), /No item found with the ID/);
    assert.match(await ask({ name: 'zzzz99999' }), /No item found with the name/);
    assert.match(await ask({ name: 'Bandage', quantity: 0 }), /positive whole number/);
    assert.match(await ask({ name: 'Bandage', quantity: Number.MAX_SAFE_INTEGER + 1 }), /positive whole number/);
    assert.equal(typeof await ask({ name: 'Bandage' }, false), 'string');
});

test('every bundled recycle table terminates and keeps produced fuel until it is explicitly recycled', () => {
    assert.deepEqual(lookupRecycle('en', 'Fire Arrow', 5, 'recycler').expected,
        ['Wood ×30', 'Low Grade Fuel ×15', 'Cloth ×3']);
    assert.deepEqual(lookupRecycle('en', 'Low Grade Fuel', 1, 'recycler').expected,
        ['Animal Fat ×0.45', 'Cloth ×0.15']);
    assert.deepEqual(lookupRecycle('en', 'Low Grade Fuel', Number.MAX_SAFE_INTEGER, 'recycler').expected,
        ['Animal Fat ×4053239664633445.95', 'Cloth ×1351079888211148.65']);
    for (const [id, machines] of Object.entries(recipes)) {
        for (const type of recyclerTypes) {
            const result = lookupRecycle('en', id, 1, type, true);
            if (machines[type].yield.length === 0) assert.equal(typeof result, 'string', id);
            else {
                assert.equal(result.direct.length, machines[type].yield.length, id);
                assert.ok(result.expected.length > 0, id);
                assert.ok(result.expected.every(line => / ×\d+(\.\d+)?$/.test(line)), id);
            }
        }
    }
});

test('two teammates use English and Korean recycle commands on the same mock Rust+ relay', async t => {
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
    assert.equal(await ask(accounts[0], '!recycle Workbench Level 2'),
        'Workbench Level 2 (일반 재활용기) · 최종 재료 기대값: Metal Fragments ×300, High Quality Metal ×12');
    assert.equal(await ask(accounts[1], '!재활용 Workbench Level 2 3 safe-zone-recycler'),
        'Workbench Level 2 ×3 (안전 구역 재활용기) · 최종 재료 기대값: Metal Fragments ×600, High Quality Metal ×24');
    assert.match(await ask(accounts[0], '!재활용 -2072273936 4'), /Cloth ×12$/);
    assert.match(await ask(accounts[1], '!recycle bandage 1.5'), /양의 정수/);
    assert.match(await ask(accounts[0], '!recycle bandage -2'), /양의 정수/);
    assert.equal(sim.connections.length, 1);
});
