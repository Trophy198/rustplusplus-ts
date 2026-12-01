const test = require('node:test');
const assert = require('node:assert/strict');
const { MessageFlags } = require('discord.js');
const { setup, until, accounts, guilds, dm } = require('./fixtures/smart-devices.cjs');
const { AppMessage } = require('rustplus-ts');
const slash = require('../dist/src/discordGuildSlashCommands/research').default;
const catalog = require('../src/staticFiles/items.json');
const research = require('../src/staticFiles/rustlabsResearchData.json');

async function askDiscord(guildId, options, allowed = true) {
    let reply;
    const ok = await slash.execute(dm, {
        guildId, allowed, options: { getString: key => options[key] ?? null },
        deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
        editReply: async payload => { reply = typeof payload === 'string' ? payload : payload.embeds[0].toJSON(); }
    });
    assert.equal(ok, allowed);
    return reply;
}

test('/research works offline, resolves item variants and distinguishes missing costs from unknown items', async t => {
    const id = 'research-offline';
    guilds.set(id, { generalSettings: { language: 'en' } });
    t.after(() => guilds.delete(id));
    const command = slash.getData('en').toJSON();
    assert.equal(command.name, 'research');
    assert.deepEqual(command.options.map(o => o.name), ['name', 'id']);
    const arrow = await askDiscord(id, { name: 'Fire Arrow', id: '-151838493' });
    assert.deepEqual(arrow.fields, [{ name: 'Scrap', value: 'T1: 22 (Total 730)\nResearch table: 20' }]);
    assert.deepEqual(arrow, await askDiscord(id, { name: 'arrow.fire' }));
    assert.deepEqual(arrow, await askDiscord(id, { name: 'Firre Arrow' }));
    assert.deepEqual(await askDiscord(id, { name: 'Wood Storage Box' }), await askDiscord(id, { id: '-180129657' }));
    assert.match(await askDiscord(id, { name: 'Wood' }), /No research cost is listed for Wood/);
    assert.match(await askDiscord(id, { name: 'zzzz99999' }), /No item found with the name/);
    assert.match(await askDiscord(id, { id: 'torch' }), /No item found with the ID/);
    assert.match(await askDiscord(id, {}), /name or ID/);
    assert.equal(typeof await askDiscord(id, { name: 'Fire Arrow' }, false), 'string');
});

test('/research returns every recorded table cost, workbench tier, individual cost and cumulative cost', async t => {
    const guildId = 'research-catalog';
    guilds.set(guildId, { generalSettings: { language: 'en' } });
    t.after(() => guilds.delete(guildId));
    for (const [id, { researchTable, workbench }] of Object.entries(research)) {
        const card = await askDiscord(guildId, { id });
        assert.equal(card.title, catalog[id].name);
        const expected = [];
        if (workbench) {
            const tier = catalog[workbench.type].name.match(/^Workbench Level (\d+)$/)[1];
            expected.push(`T${tier}: ${workbench.scrap} (Total ${workbench.totalScrap})`);
        }
        if (researchTable !== null) expected.push(`Research table: ${researchTable}`);
        assert.deepEqual(card.fields, [{ name: 'Scrap', value: expected.join('\n') }], id);
    }
});

test('two teammates can query research costs in English and Korean over a single mock relay', async t => {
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
    const card = await askDiscord(instance.guildId, { name: 'ptz.cctv.camera' });
    const [costs] = card.fields;
    const ptz = await ask(accounts[0], '!research PTZ CCTV Camera');
    assert.equal(ptz, `${card.title} (${costs.name}) · ${costs.value.split('\n').join(', ')}`);
    assert.equal(ptz, 'PTZ CCTV Camera (스크랩) · T2: 90 (누적 366), 연구대: 75');
    assert.equal(await ask(accounts[1], '!연구 -2072273936'), 'Bandage (스크랩) · 연구대: 10');
    assert.equal(await ask(accounts[0], '!연구 rifle.ak'), 'Assault Rifle (스크랩) · T3: 500 (누적 2500), 연구대: 500');
    assert.equal(await ask(accounts[1], '!research Wood'), 'Wood의 연구 비용 데이터가 없습니다.');
    assert.equal(sim.connections.length, 1);
});
