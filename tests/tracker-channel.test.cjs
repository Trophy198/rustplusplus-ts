const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { ChannelType, ComponentType, DiscordAPIError } = require('discord.js');

const index = require.resolve('../dist/index.js');
const app = { config: { general: { language: 'en' } }, log: { warn() {}, info() {}, error() {} },
    credentialsManager: { getCredentials() { return null; } } };
require.cache[index] = { id: index, loaded: true, exports: app };
const { LocaleManager } = require('../dist/src/managers/LocaleManager');
const { GuildInstanceManager } = require('../dist/src/managers/guildInstanceManager');
const { DiscordManager } = require('../dist/src/managers/discordManager');
const { ConnectionStatus } = require('../dist/src/managers/rustPlusManager');
const { buttonHandler } = require('../dist/src/handlers/buttonHandler');
const { modalHandler } = require('../dist/src/handlers/modalHandler');
const { stopTrackerPolling } = require('../dist/src/handlers/trackerPolling');
const discordMessages = require('../dist/src/discordUtils/discordMessages');
const reset = require('../dist/src/discordGuildSlashCommands/reset').default;
app.localeManager = new LocaleManager();

function fixture(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpp-trackers-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const previousToken = process.env.RPP_BATTLEMETRICS_TOKEN;
    delete process.env.RPP_BATTLEMETRICS_TOKEN;
    t.after(() => {
        if (previousToken === undefined) delete process.env.RPP_BATTLEMETRICS_TOKEN;
        else process.env.RPP_BATTLEMETRICS_TOKEN = previousToken;
    });
    // Each test must explicitly opt into a response fixture. No requests leave the process.
    const fetch = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected network request'); });
    const restart = () => { app.guildInstanceManager = new GuildInstanceManager(dir, path.resolve('src/templates')); };
    restart();
    app.guildInstanceManager.addNewGuildInstance('guild');
    const state = () => app.guildInstanceManager.getGuildInstance('guild');
    const guild = { id: 'guild', available: true };
    const player = '76561198000000001';
    const server = { name: 'Test server', desc: 'Fixture', img: 'https://example.org/icon.png', logo: '',
        url: 'https://example.org', ip: '127.0.0.1', port: '0', messageId: 'server-card', pairedDate: 1,
        requesterSteamId: player, active: true, connect: null, markerMap: {}, noteMap: {}, battlemetricsId: null,
        smartSwitchConfigMap: {}, smartAlarmConfigMap: {}, storageMonitorConfigMap: {}, smartSwitchGroupConfigMap: {},
        dayDurationSeconds: null, nightDurationSeconds: null, customVariables: { cargoShipEgressTimeMs: 0,
            cargoShipHarborDockingTimeMs: 0, cargoShipLootRounds: 0, cargoShipLootRoundsSpacingTimeMs: 0,
            deepSeaDurationTimeMs: 0, lockedCrateUnlockTimeMs: 0, travellingVendorDurationTimeMs: 0 } };
    state().guildChannelIds.servers = 'servers';
    state().guildChannelIds.trackers = 'trackers';
    state().serverInfoMap.rust = server;
    state().serverInfoMap.other = { ...server, messageId: 'other-server', name: 'Other server' };
    state().serverToView = 'other';
    state().pairingDataMap.rust = { [player]: { steamId: player, playerToken: 1, valid: true,
        serverIp: '127.0.0.1', appPort: '0' } };
    const members = [{ name: 'Helen', steamId: player, isOnline: true },
        { name: 'Ekawa', steamId: '76561198000000002', isOnline: false }];
    const instance = { guildId: guild.id, serverId: 'rust', connectionStatus: ConnectionStatus.Connected,
        lastServerPollSuccessful: true, rpTeamInfo: { appTeamInfo: { members } } };
    app.rustPlusManager = { getInstance(gid, sid) {
        assert.equal(gid, guild.id);
        assert.equal(sid, 'rust');
        return instance;
    } };

    let next = 0;
    const blocked = new Set();
    const makeChannel = messages => ({ type: ChannelType.GuildText, messages: { async fetch({ message: id }) {
        if (blocked.has(id)) throw Error('Temporary Discord error');
        if (messages.has(id)) return messages.get(id);
        throw new DiscordAPIError({ code: 10008, message: 'Unknown Message' }, 10008, 404, 'GET', '/', {});
    } }, async send(content) {
        const message = { id: 'card-' + ++next, author: { id: 'bot' }, async edit(data) {
            this.embed = data.embeds[0].toJSON();
            this.components = data.components.map(row => ({ type: ComponentType.ActionRow,
                components: row.toJSON().components.map(c => ({ type: c.type, customId: c.custom_id })) }));
            assert.deepEqual(data.allowedMentions.parse, []);
        }, async delete() { messages.delete(this.id); } };
        await message.edit(content);
        messages.set(message.id, message);
        return message;
    } });
    const messages = new Map();
    const channel = makeChannel(messages);
    const dm = Object.assign(Object.create(DiscordManager.prototype), { client: { user: { id: 'bot' },
        guilds: { cache: new Map([[guild.id, guild]]) }, isReady: () => true },
        getChannel: async (gid, id) => id === state().guildChannelIds.trackers ? channel : null,
        validPermissions: (interaction, admin) => !interaction.denied && (!admin || interaction.admin) });
    t.after(() => stopTrackerPolling(dm));
    const interaction = (customId, overrides = {}) => ({ guild, guildId: guild.id, customId,
        id: 'submission', channelId: 'servers', message: { id: 'server-card' }, admin: true,
        isButton() { return true; }, isModalSubmit() { return false; },
        async deferReply() {}, async reply(data) { this.response = data.content; },
        async editReply(data) { this.response = data; }, async showModal(modal) { this.modal = modal.toJSON(); },
        ...overrides });
    const create = (ids = '', overrides = {}) => modalHandler(dm, interaction('Tracker:create', {
        isButton: () => false, isModalSubmit: () => true,
        fields: { getTextInputValue: key => key === 'name' ? 'Watch list' : ids }, ...overrides }));
    const card = (id = 'submission') => messages.get(state().trackerMap[id]?.messageId);
    const click = (action, options = {}) => buttonHandler(dm, interaction('Tracker:' + action,
        { channelId: state().guildChannelIds.trackers, message: card(), ...options }));
    return { dm, guild, instance, members, state, channel, makeChannel, messages, blocked, interaction, create, click, card,
        fetch, restart };
}

test('server button and blank player list show the paired team, with no BattleMetrics credentials or requests', async t => {
    const { dm, instance, members, state, interaction, create, click, card, fetch, messages } = fixture(t);
    let serverCard;
    dm.sendUpdateMessage = async (gid, data) => { serverCard = data; };
    await discordMessages.sendServerMessage(dm, 'guild', 'rust', ConnectionStatus.Connected);
    const button = serverCard.components.flatMap(row => row.toJSON().components).find(c => c.custom_id === 'Tracker:create');
    assert.ok(button);
    const open = interaction(button.custom_id);
    assert.equal(await buttonHandler(dm, open), true);
    assert.equal(open.modal.components[1].components[0].required, false);
    assert.equal(await create(), true);
    assert.equal(state().trackerMap.submission.serverId, 'rust');
    assert.equal(state().trackerMap.submission.teamRoster, true);
    assert.equal(card().embed.description, 'Helen · Online\nEkawa · Offline');
    assert.match(card().embed.footer.text, /Rust\+ team/);
    members[1].isOnline = true;
    await click('refresh', { admin: false });
    assert.match(card().embed.description, /Ekawa · Online/);
    instance.connectionStatus = ConnectionStatus.Disconnected;
    await click('refresh');
    assert.match(card().embed.description, /team data is unavailable/);
    assert.doesNotMatch(card().embed.description, /Helen|Ekawa|Offline/);
    instance.connectionStatus = ConnectionStatus.Connected;
    members.pop();
    await click('refresh');
    assert.equal(card().embed.description, 'Helen · Online');
    assert.equal(messages.size, 1);
    assert.equal(fetch.mock.callCount(), 0);
});

test('selected IDs handle no mapping, missing token, public/private players, denial and rate limits offline', async t => {
    const { state, create, click, card, fetch } = fixture(t);
    assert.equal(await create('11, 22 11'), true);
    assert.deepEqual(state().trackerMap.submission.players.map(p => p.playerId), ['11', '22']);
    assert.match(card().embed.description, /players link/);
    state().serverInfoMap.rust.battlemetricsId = '101';
    await click('refresh');
    assert.match(card().embed.description, /token is not configured/);
    assert.match(card().embed.description, /11 · Status unknown/);
    assert.equal(fetch.mock.callCount(), 0);
    process.env.RPP_BATTLEMETRICS_TOKEN = 'offline-test';
    fetch.mock.mockImplementation(async (url, options) => {
        assert.equal(options.headers.Authorization, 'Bearer offline-test');
        const id = new URL(url).pathname.split('/').pop();
        if (id === '102') return new Response(null, { status: 403 });
        if (id === '103') return new Response(null, { status: 429 });
        assert.equal(id, '101');
        return Response.json({ data: { id, type: 'server', attributes: { status: 'online', name: 'Test' } },
            included: [{ type: 'player', id: '11', attributes: { name: 'Public', private: false } },
                { type: 'player', id: '22', attributes: { name: 'Private', private: true } }] });
    });
    await click('refresh');
    assert.equal(card().embed.description, 'Public · Online\n22 · Status unknown');
    await click('refresh');
    assert.equal(fetch.mock.callCount(), 1);
    state().serverInfoMap.rust.battlemetricsId = '102';
    await click('refresh');
    assert.match(card().embed.description, /denied|reject|permission|unauthoriz/i);
    state().serverInfoMap.rust.battlemetricsId = '103';
    await click('refresh');
    assert.match(card().embed.description, /busy\. Try again later/);
    assert.doesNotMatch(card().embed.description, /Offline|Private/);
});

test('startup reuses persisted cards and reset restores one copy of each saved tracker', async t => {
    const { guild, state, dm, channel, messages, create, card, restart, blocked, interaction } = fixture(t);
    await create();
    await create('33', { id: 'second' });
    const legacy = state().trackerMap.second;
    delete legacy.teamRoster;
    legacy.battlemetricsId = '202';
    assert.equal(app.guildInstanceManager.updateGuildInstance(guild.id), true);
    const first = card();
    const second = card('second');
    restart();
    for (const method of ['setupGuildCategory', 'setupGuildChannels', 'setupGuildSettingsChannel',
        'setupGuildServersChannel', 'setupGuildSmartSwitchesChannel', 'setupGuildSmartSwitchGroupsChannel',
        'setupGuildSmartAlarmsChannel', 'setupGuildStorageMonitorsChannel']) t.mock.method(dm, method, async () => {});
    await dm.setupGuild(guild);
    assert.equal(card(), first);
    assert.equal(card('second'), second);
    await first.delete();
    blocked.add(second.id);
    await Promise.all([dm.setupGuildTrackersChannel(guild), dm.setupGuildTrackersChannel(guild)]);
    assert.notEqual(card(), first);
    assert.equal(card('second'), second);
    assert.equal(messages.size, 2);
    blocked.clear();
    second.components = []; // Unrelated message by the same bot: leave it alone.
    await dm.setupGuildTrackersChannel(guild);
    assert.notEqual(card('second'), second);
    assert.equal(messages.get(second.id), second);
    const before = card().id;
    t.mock.method(discordMessages, 'sendDefaultMessage', async () => {});
    t.mock.method(dm, 'deleteChannel', async () => { messages.clear(); });
    t.mock.method(dm, 'setupGuildChannel', async (_, name) => { state().guildChannelIds[name] = 'new-trackers'; });
    assert.equal(await reset.execute(dm, interaction('reset', { options: {
        getSubcommand: () => 'channel', getString: () => 'trackers' } })), true);
    assert.equal(messages.size, 2);
    assert.notEqual(before, card().id);
    restart();
    assert.equal(state().guildChannelIds.trackers, 'new-trackers');
    assert.ok(card() && card('second'));
    // Recover a manually removed channel through /reset missing_channels too.
    for (const name of Object.keys(state().guildChannelIds)) {
        state().guildChannelIds[name] ??= name;
    }
    messages.clear();
    state().guildChannelIds.trackers = null;
    t.mock.method(dm, 'getChannel', async (_, id) => id === 'new-trackers' ? channel : {});
    assert.equal(await reset.execute(dm, interaction('reset', { options: {
        getSubcommand: () => 'missing_channels' } })), true);
    assert.equal(messages.size, 2);
    assert.ok(card() && card('second'));
});

test('invalid IDs, stale cards and permissions cannot change saved trackers; deletion survives restart', async t => {
    const { create, click, card, messages, state, restart } = fixture(t);
    assert.equal(await create('not-an-id'), false);
    assert.equal(await create('', { channelId: 'other-channel' }), false);
    assert.equal(await create('', { admin: false }), false);
    assert.deepEqual(state().trackerMap, {});
    assert.equal(await create(), true);
    assert.equal(await create(), true);
    assert.equal(messages.size, 1);
    assert.equal(await click('refresh', { denied: true }), false);
    assert.equal(await click('delete', { admin: false }), false);
    assert.equal(await click('delete', { channelId: 'old-channel' }), false);
    assert.equal(await click('delete', { message: { id: 'old-card' } }), false);
    const diskFailure = t.mock.method(app.guildInstanceManager, 'updateGuildInstance', () => false);
    assert.equal(await click('delete'), false);
    assert.ok(card());
    diskFailure.mock.restore();
    assert.equal(await click('delete'), true);
    restart();
    assert.deepEqual(state().trackerMap, {});
    assert.equal(messages.size, 0);
});

let nextPollStart = Date.now();
function pollClock(t) {
    // Start beyond the API cache and Retry-After deadlines established by earlier fixtures.
    nextPollStart += 24 * 3600_000;
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: nextPollStart });
    return async (ms = 60_000) => {
        t.mock.timers.tick(ms);
        await new Promise(resolve => setImmediate(resolve));
    };
}

test('one timer shares the paired roster, skips unchanged cards and stops at the last deletion', async t => {
    const { dm, guild, create, click, card, fetch, members, instance } = fixture(t);
    const advance = pollClock(t);
    const timers = t.mock.method(globalThis, 'setTimeout');
    await create();
    await create('', { id: 'second' });
    await dm.setupGuildTrackersChannel(guild);
    await dm.setupGuildTrackersChannel(guild);
    assert.equal(timers.mock.callCount(), 1);
    const read = t.mock.method(require('../dist/src/handlers/rustRoster'), 'rustRoster');
    const channelLookups = t.mock.method(dm, 'getChannel');
    const edit = t.mock.method(card(), 'edit');
    const secondEdit = t.mock.method(card('second'), 'edit');
    await advance(59_999);
    assert.equal(read.mock.callCount(), 0);
    await advance(1);
    assert.equal(read.mock.callCount(), 1);
    assert.equal(channelLookups.mock.callCount(), 0);
    members[1].isOnline = true;
    await advance();
    assert.equal(read.mock.callCount(), 2);
    assert.equal(edit.mock.callCount(), 1);
    assert.equal(secondEdit.mock.callCount(), 1);
    assert.match(card().embed.description, /Ekawa · Online/);
    guild.available = false;
    await advance();
    guild.available = true;
    dm.client.isReady = () => false;
    await advance();
    dm.client.isReady = () => true;
    assert.equal(read.mock.callCount(), 2);
    instance.connectionStatus = ConnectionStatus.Disconnected;
    await advance();
    assert.match(card().embed.description, /team data is unavailable/);
    instance.connectionStatus = ConnectionStatus.Connected;
    await advance();
    assert.match(card('second').embed.description, /Ekawa · Online/);
    await click('delete', { message: card('second') });
    await click('delete');
    read.mock.resetCalls();
    timers.mock.resetCalls();
    await advance(30 * 60_000);
    assert.equal(timers.mock.callCount(), 0);
    assert.equal(read.mock.callCount(), 0);
    assert.equal(fetch.mock.callCount(), 0);
});

test('automatic BattleMetrics polling shares a public response, isolates unlinked servers and honors Retry-After',
    async t => {
        const { dm, state, create, card, fetch, guild, messages, makeChannel } = fixture(t);
        const advance = pollClock(t);
        process.env.RPP_BATTLEMETRICS_TOKEN = 'offline-fixture';
        state().serverInfoMap.rust.battlemetricsId = '7101';
        let status = 200;
        let name = 'Before';
        fetch.mock.mockImplementation(async url => {
            assert.equal(new URL(url).pathname, '/servers/7101');
            if (status === 429) return new Response(null, { status, headers: { 'retry-after': '180' } });
            return Response.json({ data: { id: '7101', type: 'server', attributes: { status: 'online', name: 'Test' } },
                included: [{ type: 'player', id: '41', attributes: { name, private: false } }] });
        });
        await create('41');
        await create('41 42', { id: 'other-list' });
        await create('41', { id: 'unlinked', message: { id: 'other-server' } });
        // The same BattleMetrics server in a second Discord guild uses the same public response.
        app.guildInstanceManager.addNewGuildInstance('guild2');
        const second = app.guildInstanceManager.getGuildInstance('guild2');
        second.guildChannelIds.trackers = 'guild2-trackers';
        const otherMessages = new Map();
        const otherChannel = makeChannel(otherMessages);
        const getChannel = dm.getChannel.bind(dm);
        dm.getChannel = (gid, id) => gid === 'guild2' ?
            (id === second.guildChannelIds.trackers ? otherChannel : null) : getChannel(gid, id);
        second.serverInfoMap.rust = structuredClone(state().serverInfoMap.rust);
        second.trackerMap.copy = { ...structuredClone(state().trackerMap.submission), messageId: null };
        dm.client.guilds.cache.set('guild2', { ...guild, id: 'guild2' });
        const api = t.mock.method(require('../dist/src/api/battlemetrics'), 'getBattleMetricsRoster');
        name = 'After';
        await advance();
        assert.equal(fetch.mock.callCount(), 2); // One at creation, one in the entire poll.
        assert.equal(api.mock.callCount(), 1);
        for (const server of [state().serverInfoMap.rust, second.serverInfoMap.rust]) {
            assert.deepEqual(server.rosterHistory.history.map(row => [row.id, row.name]), [['41', 'After']]);
        }
        assert.equal(card().embed.description, 'After · Online');
        assert.match(card('other-list').embed.description, /42 · Status unknown/);
        assert.match(card('unlinked').embed.description, /players link/);
        assert.equal(otherMessages.get(second.trackerMap.copy.messageId).embed.description, 'After · Online');
        assert.equal(messages.has(second.trackerMap.copy.messageId), false);
        status = 429;
        await advance();
        assert.match(card().embed.description, /busy.*\n41 · Status unknown/);
        await advance();
        await advance();
        assert.equal(fetch.mock.callCount(), 3);
        status = 200;
        await advance();
        assert.equal(fetch.mock.callCount(), 4);
        assert.equal(card().embed.description, 'After · Online');
    });

test('a failed card can retry while other cards update; an unchanged but deleted message is restored', async t => {
    const { create, card, blocked, members, messages } = fixture(t);
    const advance = pollClock(t);
    await create();
    await create('', { id: 'second' });
    const first = card();
    blocked.add(first.id);
    members[0].isOnline = false;
    await advance();
    assert.match(first.embed.description, /Helen · Online/);
    assert.match(card('second').embed.description, /Helen · Offline/);
    blocked.clear();
    await advance();
    assert.match(first.embed.description, /Helen · Offline/);
    const edit = t.mock.method(card('second'), 'edit');
    await first.delete();
    await advance(15 * 60_000);
    assert.notEqual(card().id, first.id);
    assert.equal(edit.mock.callCount(), 0);
    assert.equal(messages.size, 2);
});

test('slow polls never overlap and a manual refresh during the poll uses fresh data', async t => {
    const { dm, card, members, create, click } = fixture(t);
    const advance = pollClock(t);
    await create();
    const roster = require('../dist/src/handlers/rustRoster');
    const gate = Promise.withResolvers();
    const captured = structuredClone(members);
    const read = t.mock.method(roster, 'rustRoster');
    read.mock.mockImplementationOnce(() => gate.promise);
    await advance();
    await advance(180_000);
    assert.equal(read.mock.callCount(), 1);
    const manual = click('refresh');
    members[1].isOnline = true;
    gate.resolve({ team: { members: captured } });
    assert.equal(await manual, true);
    assert.match(card().embed.description, /Ekawa · Online/);
    assert.equal(read.mock.callCount(), 2);
    const stopped = Promise.withResolvers();
    read.mock.mockImplementationOnce(() => stopped.promise);
    await advance();
    assert.equal(read.mock.callCount(), 3);
    dm.eventListeners = [];
    await dm.unloadEvents();
    stopped.resolve({ team: { members: captured } });
    await advance(180_000);
    assert.match(card().embed.description, /Ekawa · Online/);
    assert.equal(read.mock.callCount(), 3);
});

test('revoking a Rust+ pairing mid-pass prevents a second tracker from reusing its roster', async t => {
    const { create, state, members, card, fetch } = fixture(t);
    const advance = pollClock(t);
    await create();
    await create('', { id: 'second' });
    const first = card();
    const originalEdit = first.edit.bind(first);
    t.mock.method(first, 'edit', async data => {
        await originalEdit(data);
        const requester = state().serverInfoMap.rust.requesterSteamId;
        state().pairingDataMap.rust[requester].valid = false;
    });
    members[1].isOnline = true;
    await advance();
    assert.match(first.embed.description, /Ekawa · Online/);
    assert.match(card('second').embed.description, /team data is unavailable/);
    await advance();
    assert.match(first.embed.description, /team data is unavailable/);
    assert.equal(fetch.mock.callCount(), 0);
});

test('notification buttons require an admin and persist the selected destination without flipping on replay', async t => {
    const { create, card, click, state, restart } = fixture(t);
    await create();
    const controls = () => card().components[0].components.map(b => b.customId);
    assert.ok(controls().includes('Tracker:everyone:on') && controls().includes('Tracker:inGame:on'));
    assert.equal(await click('everyone:on', { admin: false }), false);
    assert.equal(await click('inGame:on', { channelId: 'old' }), false);
    assert.equal(await click('everyone:on'), true);
    assert.equal(await click('everyone:on'), true);
    const disk = t.mock.method(app.guildInstanceManager, 'updateGuildInstance', () => false);
    assert.equal(await click('inGame:on'), false);
    assert.equal(state().trackerMap.submission.inGame, false);
    disk.mock.restore();
    assert.equal(await click('inGame:on'), true);
    restart();
    assert.equal(state().trackerMap.submission.everyone, true);
    assert.equal(state().trackerMap.submission.inGame, true);
    assert.equal(await click('everyone:off'), true);
    assert.ok(controls().includes('Tracker:everyone:on') && controls().includes('Tracker:inGame:off'));
});

test('overlapping public watches announce one roster change, retry with the same nonce, and reset after gaps', async t => {
    const { dm, state, instance, create, card, click, fetch } = fixture(t);
    const advance = pollClock(t);
    process.env.RPP_BATTLEMETRICS_TOKEN = 'offline-only';
    const other = { type: 'player', id: '99', attributes: { name: 'Other', private: false } };
    const watched = { type: 'player', id: '41', attributes: { name: 'Public Name', private: false } };
    let listed = false, denied = false;
    fetch.mock.mockImplementation(async url => {
        const id = new URL(url).pathname.split('/').pop();
        if (denied) return new Response(null, { status: 403 });
        return Response.json({ data: { id, type: 'server', attributes: { name: 'Test', status: 'online' } },
            included: [other, listed ? watched : { ...watched, attributes: { name: 'Secret', private: true } }] });
    });
    state().serverInfoMap.rust.battlemetricsId = '8101';
    state().guildChannelIds.activity = 'activity';
    await create('41');
    await create('41', { id: 'other', fields: { getTextInputValue: k => k === 'name' ? 'Scout' : '41' } });
    const deliveries = [];
    let reject = false;
    dm.sendUpdateMessage = async (guildId, content, channelId) => {
        assert.equal(guildId, 'guild');
        assert.equal(channelId, 'activity');
        const embed = content.embeds[0].toJSON();
        assert.doesNotMatch(JSON.stringify(embed), /Secret/);
        assert.equal(content.enforceNonce, true);
        deliveries.push({ ...content, embed });
        return reject ? undefined : { id: 'message' };
    };
    const game = [];
    instance.inGameTeamChatQueueMessage = text => game.push(text);
    await advance();
    assert.equal(deliveries.length, 0);
    listed = true;
    await click('refresh'); // Manual refresh must not consume the pending change.
    await advance();
    assert.equal(deliveries.length, 1);
    assert.match(deliveries[0].embed.title, /Public Name.*appeared/);
    assert.match(deliveries[0].embed.description, /Watch list, Scout/);
    assert.deepEqual(deliveries[0].allowedMentions.parse, []);
    assert.equal(game.length, 0);
    await advance();
    assert.equal(deliveries.length, 1);
    await click('everyone:on', { message: card('other') });
    await click('inGame:on', { message: card('other') });
    reject = true;
    listed = false;
    await advance();
    assert.equal(deliveries.length, 2);
    assert.match(deliveries[1].embed.title, /left the public roster/);
    assert.doesNotMatch(deliveries[1].embed.title, /offline|disconnect/i);
    assert.equal(game.length, 0);
    reject = false;
    await advance();
    assert.equal(deliveries.length, 3);
    assert.equal(deliveries[1].nonce, deliveries[2].nonce);
    assert.notEqual(deliveries[0].nonce, deliveries[1].nonce);
    assert.equal(deliveries[2].content, '@everyone');
    assert.deepEqual(deliveries[2].allowedMentions.parse, ['everyone']);
    assert.equal(game.length, 1);
    denied = true;
    await advance();
    denied = false;
    listed = true;
    await advance();
    assert.equal(deliveries.length, 3);
    listed = false;
    state().serverInfoMap.rust.battlemetricsId = '8102';
    await advance();
    assert.equal(deliveries.length, 3);
    assert.match(card().embed.description, /Status unknown/);
    listed = true;
    await advance();
    assert.equal(deliveries.length, 4);
    dm.client.isReady = () => false;
    await advance();
    listed = false;
    dm.client.isReady = () => true;
    await advance();
    assert.equal(deliveries.length, 4);
});

test('dual-ID watches use Rust+ for teammates and the public roster for outsiders with matching names', async t => {
    const { dm, state, create, fetch, members } = fixture(t);
    const advance = pollClock(t);
    process.env.RPP_BATTLEMETRICS_TOKEN = 'offline-only';
    state().serverInfoMap.rust.battlemetricsId = '8180';
    let listed = false;
    fetch.mock.mockImplementation(async () => Response.json({ data: { id: '8180', type: 'server',
        attributes: { name: 'Mock', status: 'online', players: listed ? 2 : 0 } },
        included: listed ? ['81', '82'].map(id => ({ type: 'player', id,
            attributes: { name: 'Ekawa', private: false } })) : [] }));
    await create('81 82');
    const players = state().trackerMap.submission.players;
    players[0].steamId = members[1].steamId;
    players[1].steamId = '76561198000000003';
    const notices = [];
    dm.sendUpdateMessage = async (_, content) => { notices.push(content.embeds[0].toJSON().title); return { id: 'ok' }; };
    state().guildChannelIds.activity = 'activity';
    await advance();
    listed = true;
    await advance();
    assert.equal(notices.length, 1);
    assert.match(notices[0], /#82.*appeared/);
    members.pop(); // Losing membership establishes a fresh public baseline for ID 81.
    await advance();
    assert.equal(notices.length, 1);
    listed = false;
    await advance();
    assert.equal(notices.length, 3);
    assert.match(notices[1], /#81.*left/);
    assert.match(notices[2], /#82.*left/);
});

test('team history counts fresh online intervals, survives restart and never bridges a coverage gap', async t => {
    const { instance, members, guild, state, create, click, card, restart, fetch } = fixture(t);
    const advance = pollClock(t);
    const sample = async (ms = 60_000) => {
        instance.rpTeamInfo.observedAt = Math.floor((Date.now() + ms) / 1000);
        await advance(ms);
    };
    const row = index => state().trackerMap.submission.history.find(r => r.id === members[index].steamId);
    const history = async (options = {}) => {
        let reply;
        assert.equal(await click('history', { admin: false, editReply: async data => { reply = data; }, ...options }), true);
        return reply;
    };
    await create();
    assert.ok(card().components[0].components.some(b => b.customId === 'Tracker:history'));
    assert.match((await history()).content, /No history yet/);
    const edit = t.mock.method(card(), 'edit');
    await sample();
    await sample();
    assert.equal(edit.mock.callCount(), 0);
    assert.equal(row(0).onlineSeconds, 60);
    assert.equal(row(1).onlineSeconds, 0);
    await advance(); // Only a cached team snapshot was available.
    await click('refresh');
    await history();
    assert.equal(row(0).onlineSeconds, 60);
    await sample(); // The last two actual observations are 120s apart.
    assert.equal(row(0).onlineSeconds, 60);
    members[0].name = members[1].name;
    members[0].isOnline = false;
    members[1].isOnline = true;
    await sample();
    assert.deepEqual(row(0).events.map(e => e.kind), ['down', 'rename']);
    assert.deepEqual(row(1).events.map(e => e.kind), ['up']);
    assert.deepEqual([row(0).onlineSeconds, row(1).onlineSeconds], [60, 0]);
    await sample();
    instance.connectionStatus = ConnectionStatus.Disconnected;
    await sample();
    instance.connectionStatus = ConnectionStatus.Connected;
    await sample();
    instance.sessionId = 2; // Reconnect between ticks without an observable offline tick.
    await sample();
    guild.available = false;
    await sample();
    guild.available = true;
    await sample();
    assert.equal(row(1).onlineSeconds, 60);
    await sample();
    assert.equal(row(1).onlineSeconds, 120);
    restart();
    await sample();
    assert.equal(row(1).onlineSeconds, 120);
    await sample();
    assert.equal(row(1).onlineSeconds, 180);
    const reply = await history();
    assert.match(reply.content, /Helen → Ekawa/);
    assert.match(reply.content, /Observed online time · 3m/);
    assert.match(reply.content, /Last seen online/);
    assert.match(reply.content, /UTC/);
    assert.deepEqual(reply.allowedMentions.parse, []);
    assert.equal(await click('history', { admin: false, denied: true }), false);
    assert.equal(await click('history', { channelId: 'other' }), false);
    assert.equal(fetch.mock.callCount(), 0);
});

test('public history separates server and player IDs, handles unavailable and private entries and never refetches on read', async t => {
    const { state, create, click, fetch, restart } = fixture(t);
    const advance = pollClock(t);
    process.env.RPP_BATTLEMETRICS_TOKEN = 'offline-only';
    const server = state().serverInfoMap.rust;
    server.battlemetricsId = '8201';
    let name = 'One', listed = true, denied = false;
    fetch.mock.mockImplementation(async url => denied ? new Response(null, { status: 403 }) : Response.json({
        data: { id: new URL(url).pathname.split('/').pop(), type: 'server',
            attributes: { name: 'Mock', status: 'online', players: listed ? 2 : 0 } },
        included: listed ? [{ id: '81', type: 'player', attributes: { name, private: false } },
            { id: '82', type: 'player', attributes: { name: 'Private account', private: true } }] : []
    }));
    await create('81 82');
    const rows = () => state().trackerMap.submission.history;
    await advance();
    await advance();
    assert.equal(rows()[0].onlineSeconds, 60);
    denied = true;
    await advance();
    name = 'Two';
    denied = false;
    await advance();
    assert.equal(rows()[0].onlineSeconds, 60);
    listed = false;
    await advance();
    listed = true;
    await advance();
    assert.deepEqual(rows()[0].events.map(e => e.kind), ['rename', 'down', 'up']);
    server.battlemetricsId = '8202';
    name = 'Other server';
    await advance();
    await advance();
    restart();
    assert.deepEqual(rows().map(r => [r.server, r.id, r.onlineSeconds]).sort(),
        [['8201', '81', 60], ['8202', '81', 60]]);
    const calls = fetch.mock.callCount();
    let reply;
    const read = () => click('history', { admin: false, editReply: async data => { reply = data.content; } });
    await read();
    assert.match(reply, /Other server · BattleMetrics #8202/);
    assert.doesNotMatch(reply, /Two|Private account/);
    state().serverInfoMap.rust.battlemetricsId = '8201';
    await read();
    assert.match(reply, /One → Two/);
    assert.match(reply, /Appeared on the public roster/);
    assert.match(reply, /Left the public roster/);
    assert.doesNotMatch(reply, /Other server|Private account|offline/i);
    assert.equal(fetch.mock.callCount(), calls);
});

test('a poll writes both trackers together and retries a failed guild file replacement on an unchanged pass', async t => {
    const { instance, state, create, restart } = fixture(t);
    const advance = pollClock(t);
    await create();
    await create('', { id: 'other' });
    const save = t.mock.method(app.guildInstanceManager, 'updateGuildInstance');
    const rename = t.mock.method(fs, 'renameSync', () => { throw Error('disk full'); });
    instance.rpTeamInfo.observedAt = Math.floor(Date.now() / 1000) + 60;
    await advance();
    assert.equal(save.mock.callCount(), 1);
    const file = rename.mock.calls[0].arguments[1];
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).trackerMap.submission.history, undefined);
    rename.mock.restore();
    await advance();
    assert.equal(save.mock.callCount(), 2);
    restart();
    assert.equal(state().trackerMap.submission.history.length, 2);
    assert.deepEqual(state().trackerMap.other.history, state().trackerMap.submission.history);
    assert.doesNotMatch(JSON.stringify(state().trackerMap.other.history), /token|session/i);
});

test('tracker history bounds name changes and former members, and attaches long histories in full', async t => {
    const { TrackerHistory } = require('../dist/src/structures/trackerHistory');
    const { state, create, click } = fixture(t);
    await create();
    const tracker = state().trackerMap.submission;
    const history = new TrackerHistory();
    const observe = (at, ids) => {
        const observations = ids.map(id => ({ source: 'rust', server: 'rust', id, name: 'Name ' + at, online: true,
            at, session: 's' }));
        history.record(state(), new Map([[tracker, { observations, current: () => true }]]), at);
    };
    observe(1, Array.from({ length: 150 }, (_, i) => String(i + 1)));
    for (let at = 2; at <= 120; at++) observe(at, ['1']);
    assert.equal(tracker.history.length, 101);
    const player = tracker.history.find(r => r.id === '1');
    assert.equal(player.events.length, 100);
    assert.equal(player.events[0].at, 21);
    let data;
    await click('history', { editReply: async reply => { data = reply; } });
    assert.equal(data.files.length, 1);
    assert.equal(data.files[0].name, 'tracker-history.txt');
    const file = data.files[0].attachment.toString('utf8');
    assert.match(file, /Name 119 → Name 120/);
    assert.match(file, /Name 20 → Name 21/);
    assert.doesNotMatch(file, /Name 19 → Name 20/);
});

test('cached roster samples cannot backdate a new session or bridge a paused worker', async t => {
    const { TrackerHistory } = require('../dist/src/structures/trackerHistory');
    const { state, create } = fixture(t);
    await create();
    const tracker = state().trackerMap.submission;
    const history = new TrackerHistory();
    const record = (now, at, session) => {
        const observations = [{ source: 'rust', server: 'rust', id: '1', name: 'Helen', online: true, at, session }];
        history.record(state(), new Map([[tracker, { observations, current: () => true }]]), now);
        return tracker.history[0].onlineSeconds;
    };
    assert.equal(record(100, 80, 'first'), 0);
    assert.equal(record(160, 155, 'first'), 55);
    assert.equal(record(280, 240, 'first'), 55); // Source stamps are 85s apart but the worker missed two minutes.
    assert.equal(record(310, 300, 'new'), 55);
    assert.equal(record(370, 360, 'new'), 105);
});

function publicList(id, entries) {
    return Response.json({ data: { id, type: 'server', attributes: {
        status: 'online', name: 'Mock Rust', players: entries.length
    } }, included: entries.map(([id, name, hidden = false]) => ({
        type: 'player', id, attributes: { name, private: hidden }
    })) });
}

function playersCommand(dm, interaction) {
    const slash = require('../dist/src/discordGuildSlashCommands/players').default;
    return async (action, options = {}, overrides = {}) => {
        let reply;
        const ok = await slash.execute(dm, interaction('players', {
            options: { getSubcommand: () => action, getString: key => options[key] ?? null },
            editReply: async data => { assert.deepEqual(data.allowedMentions.parse, []); reply = data; }, ...overrides
        }));
        return { ok, content: reply.content };
    };
}

test('a linked server records untracked public players without a tracker channel and searches previous names offline', async t => {
    const { dm, guild, state, fetch, restart, interaction, messages } = fixture(t);
    const advance = pollClock(t);
    const command = playersCommand(dm, interaction);
    state().guildChannelIds.trackers = null;
    process.env.RPP_BATTLEMETRICS_TOKEN = 'offline-only';
    let entries = [['10', 'Alpha'], ['99', 'Hidden', true]];
    let denied = false;
    fetch.mock.mockImplementation(async url => denied ? new Response(null, { status: 403 }) :
        publicList(new URL(url).pathname.split('/').pop(), entries));
    const rows = () => state().serverInfoMap.other.rosterHistory.history;
    const row = id => rows().find(row => row.id === id);
    await command('link', { battlemetricsid: '8501' });
    await dm.setupGuildTrackersChannel(guild);
    await advance();
    assert.equal(rows().length, 1);
    assert.deepEqual(row('10').events, []);
    entries = [['10', 'Beta'], ['11', 'Beta'], ['99', 'Hidden', true]];
    await advance();
    assert.equal(row('10').onlineSeconds, 60);
    assert.deepEqual(row('10').events.map(e => e.kind), ['rename']);
    assert.deepEqual(row('11').events.map(e => e.kind), ['up']);
    entries = [];
    await advance();
    assert.deepEqual(row('11').events.map(e => e.kind), ['up', 'down']);
    denied = true;
    await advance();
    denied = false;
    entries = [['11', 'Beta']];
    await advance();
    assert.equal(row('11').events.length, 2);
    assert.equal(row('11').onlineSeconds, 0);
    assert.equal(fetch.mock.callCount(), 5);
    delete process.env.RPP_BATTLEMETRICS_TOKEN;
    const prior = await command('history', { name: 'aLPha' }, { admin: false });
    assert.match(prior.content, /Alpha → Beta/);
    assert.match(prior.content, /#10/);
    assert.match(prior.content, /Observed online time · 1m/);
    assert.match(prior.content, /Left the public roster/);
    const both = await command('history', { name: 'bet' });
    assert.match(both.content, /#10/);
    assert.match(both.content, /#11/);
    assert.doesNotMatch(both.content, /#99|Hidden/);
    assert.doesNotMatch((await command('history', { name: 'Hidden' })).content, /Hidden/);
    assert.equal((await command('history', { playerid: '11' }, { denied: true })).ok, false);
    assert.equal(fetch.mock.callCount(), 5);
    assert.equal(messages.size, 0);
    restart();
    process.env.RPP_BATTLEMETRICS_TOKEN = 'offline-only';
    await advance();
    assert.equal(row('11').onlineSeconds, 0);
    await advance();
    assert.equal(row('11').onlineSeconds, 60);
    assert.deepEqual(state().trackerMap, {});
    assert.equal(state().serverInfoMap.rust.rosterHistory, undefined);
});

test('unlink and same-ID relink cannot import an in-flight roster or count the unlinked interval', async t => {
    const { dm, state, fetch, interaction, restart } = fixture(t);
    const advance = pollClock(t);
    const command = playersCommand(dm, interaction);
    process.env.RPP_BATTLEMETRICS_TOKEN = 'offline-only';
    let delayed;
    const live = async url => publicList(new URL(url).pathname.split('/').pop(), [['21', 'Visible']]);
    fetch.mock.mockImplementation(live);
    await command('link', { battlemetricsid: '8511' });
    await advance();
    await advance();
    const history = () => state().serverInfoMap.other.rosterHistory.history;
    assert.equal(history()[0].onlineSeconds, 60);
    fetch.mock.mockImplementationOnce(() => new Promise(resolve => { delayed = resolve; }));
    await advance();
    assert.equal(typeof delayed, 'function');
    await command('unlink');
    assert.match((await command('history')).content, /players link/);
    await command('link', { battlemetricsid: '8511' });
    delayed(publicList('8511', [['22', 'Stale response']]));
    await new Promise(r => setImmediate(r));
    assert.deepEqual(history().map(r => r.id), ['21']);
    await advance();
    assert.equal(history()[0].onlineSeconds, 60);
    const fail = t.mock.method(app.guildInstanceManager, 'updateGuildInstance', () => false);
    assert.equal((await command('link', { battlemetricsid: '8512' })).ok, false);
    assert.equal(state().serverInfoMap.other.battlemetricsId, '8511');
    assert.equal(history()[0].onlineSeconds, 60);
    fail.mock.restore();
    await command('link', { battlemetricsid: '8512' });
    assert.deepEqual(history(), []);
    await advance();
    assert.equal(history()[0].server, '8512');
    assert.equal(history()[0].onlineSeconds, 0);
    await command('unlink');
    const calls = fetch.mock.callCount();
    await advance();
    assert.equal(fetch.mock.callCount(), calls);
    restart();
    await command('link', { battlemetricsid: '8512' });
    assert.equal(history()[0].name, 'Visible');
});

test('server history keeps current players and 100 former IDs even when the first roster after restart is empty', async t => {
    const { dm, guild, state, fetch, restart } = fixture(t);
    const advance = pollClock(t);
    state().serverInfoMap.other.battlemetricsId = '8531';
    process.env.RPP_BATTLEMETRICS_TOKEN = 'offline-only';
    let entries = Array.from({ length: 160 }, (_, i) => [String(1000 + i), 'Public ' + i]);
    fetch.mock.mockImplementation(async () => publicList('8531', entries));
    await dm.setupGuildTrackersChannel(guild);
    await advance();
    assert.equal(state().serverInfoMap.other.rosterHistory.history.length, 160);
    restart();
    entries = [];
    await advance();
    const rows = state().serverInfoMap.other.rosterHistory.history;
    assert.equal(rows.length, 100);
    assert.ok(rows.every(r => !r.events.length && r.onlineSeconds === 0));
    restart();
    assert.equal(state().serverInfoMap.other.rosterHistory.history.length, 100);
});
