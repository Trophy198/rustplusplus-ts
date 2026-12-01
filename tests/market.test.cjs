const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, accounts, guilds, dm } = require('./fixtures/smart-devices.cjs');
const { AppMarkerType } = require('rustplus-ts');
const { MessageFlags } = require('discord.js');
const slash = require('../dist/src/discordGuildSlashCommands/market').default;

test('slash and team chat search only the selected server’s last successful vending marker update', async t => {
    const { instance, sim } = await setup(t, true);
    const guild = guilds.get(instance.guildId);
    guild.serverToView = null;
    const discord = async (options = {}, allowed = true) => {
        let text;
        await slash.execute(dm, { guildId: instance.guildId, allowed,
            options: { getString: key => options[key] ?? null },
            deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
            editReply: async r => { text = r.content ?? r; } });
        return text;
    };
    const result = [];
    t.mock.method(instance, 'inGameTeamChatQueueMessage', lines => result.push(...lines));
    const game = async (command, account) => {
        result.length = 0;
        assert.ok(await instance.prefixCommandHandler({ steamId: account, message: command }, true));
        return result.join('\n');
    };
    assert.equal(slash.getData('en').toJSON().options[0].name, 'search');
    assert.match(await discord(), /successful map marker update/);
    sim.info = { mapSize: 3000 };
    sim.team = { members: [] };
    sim.time = { time: 12 };
    sim.markers = [{ type: AppMarkerType.Player, id: 10 }];
    const reads = t.mock.method(instance.rustPlus, 'getMapMarkersAsync');
    const poll = () => instance.serverPolling(instance.pollVersion);
    await poll();
    const noMarkers = await discord({ name: 'wood' });
    assert.match(noMarkers, /No vending markers.*Storage Monitor/);
    assert.equal(await game('!market search sell wood', accounts[0]), noMarkers);

    const shop = { type: AppMarkerType.VendingMachine, id: 11, x: 300, y: 403, sellOrders: [] };
    sim.markers = [shop];
    await poll();
    assert.match(await discord(), /locations were received.*no sell orders/);
    const wood = -151838493, scrap = -932201673;
    const sale = { itemId: wood, quantity: 10, currencyId: scrap, costPerItem: 2, amountInStock: 3 };
    shop.sellOrders.push(sale, { ...sale, itemId: scrap, currencyId: wood, currencyIsBlueprint: true,
        priceMultiplier: 1.5, receivedQuantityMultiplier: 0 }, { ...sale, amountInStock: 0 });
    sim.markers.push({ ...shop, id: 12, outOfStock: true });
    await poll();
    const sell = await discord({ name: 'Wood', order: 'sell' });
    assert.equal(sell, '[C17] 10 × Wood for 2 × Scrap · stock 3');
    assert.equal(await game('!market search sell wood', accounts[0]), sell);
    const buy = await discord({ id: String(wood), order: 'buy' });
    assert.match(buy, /Scrap for 2 × Wood \(BP\).*price factor ×1.5.*received quantity factor ×0/);
    assert.equal(await game('!market search buy ' + wood, accounts[1]), buy);
    assert.equal(await discord({ name: 'wood' }), [sell, buy].join('\n'));
    assert.match(await discord({ name: 'metal.fragments' }), /No in-stock orders/);
    assert.doesNotMatch(await discord({ name: 'wood' }, false), /stock 3/);
    guild.serverToView = 'another-server';
    assert.match(await discord({ name: 'wood' }), /successful map marker update/);
    guild.serverToView = null;
    assert.equal(reads.mock.callCount(), 3);

    shop.sellOrders = Array(11).fill(sale);
    await poll();
    assert.match(await discord({ name: 'wood' }), /\+3 more orders$/);
    assert.match(await game('!market search all wood', accounts[0]), /\+8 more orders$/);
    sim.markers = null;
    await poll();
    assert.match(await discord({ name: 'wood' }), /successful map marker update/);
    sim.markers = [];
    await poll();
    guild.generalSettings.language = 'ko';
    assert.match(await game('!마켓 search sell wood', accounts[1]), /수신된 자판기 마커가 없습니다/);
});
