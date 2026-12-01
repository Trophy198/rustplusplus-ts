const test = require('node:test');
const assert = require('node:assert/strict');
const { MessageFlags } = require('discord.js');
const { guilds, dm } = require('./fixtures/smart-devices.cjs');
const slash = require('../dist/src/discordGuildSlashCommands/item').default;

function client(t, language) {
    const guildId = 'item-' + language;
    guilds.set(guildId, { generalSettings: { language } });
    t.after(() => guilds.delete(guildId));
    return async (options, allowed = true, full = false) => {
        let reply;
        const ok = await slash.execute(dm, {
            guildId, allowed, options: { getString: key => options[key] ?? null },
            deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
            editReply: async payload => {
                reply = typeof payload === 'string' || full ? payload : payload.embeds[0].toJSON();
            }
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
    assert.deepEqual(command.options.map(option => option.name), ['name', 'id', 'detail', 'filter']);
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
    assert.equal(fields(inventoryHeli)['최대 중첩 수량'], '1');
    assert.equal((await ask({ name: 'Bradley APC' })).footer.text, '저장소 데이터에 이 항목의 세부 수치가 없습니다.');
    assert.equal(await ask({}), '아이템 이름이나 ID를 입력하세요.');
    assert.match(await ask({ id: 'Stone Wall' }), /찾을 수 없습니다/);
    assert.match(await ask({ name: 'zzzz99999' }), /찾을 수 없습니다/);
    const refused = await ask({ name: 'Stone Wall' }, false);
    assert.equal(typeof refused, 'string');
    assert.doesNotMatch(refused, /Stone Wall/);
});

test('/item durability reads one target, lists all rows and distinguishes item condition', async t => {
    const ask = client(t, 'en');
    const files = t.mock.method(require('node:fs/promises'), 'readFile');
    await ask({ name: 'Stone Wall' });
    assert.equal(files.mock.callCount(), 0);
    const all = await ask({ name: 'Stone Wall', detail: 'durability' }, true, true);
    assert.equal(files.mock.callCount(), 1);
    assert.match(String(files.mock.calls[0].arguments[0]), /durability[/\\]buildingBlocks-/);
    const card = all.embeds[0].toJSON();
    assert.ok(card.description.length <= 4096);
    assert.match(card.footer.text, /RustLabs/);
    const attachment = all.files[0].attachment.toString('utf8');
    assert.equal(attachment.split('\n').length - 1, 267);
    assert.match(attachment, /Assault Rifle \(guns \/ hard\).*5\.56 Rifle Ammo ×2,000/);
    assert.match(attachment, /melee \/ soft/);
    const filtered = await ask({ name: 'Stone Wall', detail: 'durability', filter: 'PIckaxe' });
    assert.ok(filtered.description.split('\n').every(s => s.toLowerCase().includes('pickaxe')));
    const vest = await ask({ name: 'ballistic.vest', detail: 'durability' });
    assert.equal(fields(vest)['Maximum item condition (game data)'], '300');
    const furnace = await ask({ id: '-1999722522', detail: 'durability', filter: 'nonexistent' });
    assert.match(furnace.description, /No matching rows/);
    assert.equal(typeof await ask({ name: 'Stone Wall', detail: 'durability' }, false), 'string');
});

test('/item smelting searches by device, input or output and preserves time, wood, quantity and chance', async t => {
    const ask = client(t, 'en');
    const query = (name, filter) => ask({ name, detail: 'smelting', filter });
    const oven = await query('furnace', 'metal.ore');
    assert.match(oven.description, /Furnace · Metal Ore → Metal Fragments ×1 · 3\.33 sec · Wood ×1\.67/);
    const input = await query('metal.ore', 'electric');
    assert.match(input.description, /Electric Furnace · Metal Ore → Metal Fragments/);
    assert.doesNotMatch(input.description, /Wood/);
    const output = await query('charcoal', 'furnace.large');
    assert.match(output.description, /Large Furnace · Wood → Charcoal ×1 · 75%/);
    assert.match((await query('rifle.ak', '')).description, /No matching rows/);
    assert.match(await ask({ name: 'furnace', filter: 'metal' }), /Choose a detail/);
});
