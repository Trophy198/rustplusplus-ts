const test = require('node:test');
const assert = require('node:assert/strict');
const { MessageFlags } = require('discord.js');
const { guilds, dm } = require('./fixtures/smart-devices.cjs');
const slash = require('../dist/src/discordGuildSlashCommands/item').default;

function client(t, language) {
    const guildId = 'item-' + language;
    guilds.set(guildId, { generalSettings: { language } });
    t.after(() => guilds.delete(guildId));
    return async (options, allowed = true) => {
        let reply;
        const ok = await slash.execute(dm, {
            guildId, allowed, options: { getString: key => options[key] ?? null },
            deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
            editReply: async payload => { reply = typeof payload === 'string' ? payload : payload.embeds[0].toJSON(); }
        });
        assert.equal(ok, allowed);
        return reply;
    };
}

function fields(card) {
    return Object.fromEntries(card.fields.map(({ name, value }) => [name, value]));
}

test('/item resolves inventory items offline and reports quantities, probabilities and research costs', async t => {
    const ask = client(t, 'en');
    const command = slash.getData('en').toJSON();
    assert.equal(command.name, 'item');
    assert.deepEqual(command.options.map(option => option.name), ['name', 'id']);
    const card = await ask({ name: 'Assault Rifle', id: '-151838493' });
    assert.deepEqual(card, await ask({ name: 'rifle.ak' }));
    assert.deepEqual(card, await ask({ id: '1545779598' }));
    assert.deepEqual(card, await ask({ name: 'Asault Rifle' }));
    assert.equal(card.title, 'Assault Rifle (1545779598)');
    assert.deepEqual(fields(card), {
        'Despawn time': '1 hour', 'Stack size': '1',
        'Craft (T3)': 'High Quality Metal ×50\nWood ×200\nRifle Body ×1\nMetal Spring ×4',
        Recycle: 'High Quality Metal ×30\nWood ×120\nMetal Spring ×3\nRifle Body ×1 (60%)',
        'Research (Scrap)': 'T3: 500 (Total 2500)\nResearch table: 500'
    });
    const door = fields(await ask({ id: '-2067472972' }));
    assert.equal(door.HP, '250');
    assert.equal(door.Decay, '8 hours');
    assert.equal(door['Upkeep cost'], 'Metal Fragments ×15–50');
});

test('/item distinguishes world objects from inventory variants and missing stats from a failed lookup', async t => {
    const ask = client(t, 'ko');
    const wall = await ask({ name: 'stone wall' });
    assert.equal(wall.title, 'Stone Wall');
    assert.deepEqual(fields(wall), { HP: '500', 부식: '5시간', '유지 비용': 'Stones ×30–100' });
    const heli = await ask({ name: 'Attack Helicopter' });
    assert.deepEqual(fields(heli), { HP: '850', 부식: '실외: 8시간\n실내: 48시간' });
    const inventoryHeli = await ask({ id: '1113514903' });
    assert.equal(inventoryHeli.title, 'Attack Helicopter (1113514903)');
    assert.match(inventoryHeli.description, /helicopter/i);
    assert.equal(inventoryHeli.footer.text, '저장소 데이터에 이 항목의 세부 수치가 없습니다.');
    assert.equal((await ask({ name: 'Bradley APC' })).footer.text, inventoryHeli.footer.text);
    assert.equal(await ask({}), '아이템 이름이나 ID를 입력하세요.');
    assert.match(await ask({ id: 'Stone Wall' }), /찾을 수 없습니다/);
    assert.match(await ask({ name: 'zzzz99999' }), /찾을 수 없습니다/);
    const refused = await ask({ name: 'Stone Wall' }, false);
    assert.equal(typeof refused, 'string');
    assert.doesNotMatch(refused, /Stone Wall/);
});
