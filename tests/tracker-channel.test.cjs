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
    const guild = { id: 'guild' };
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
    const messages = new Map();
    const blocked = new Set();
    const channel = { type: ChannelType.GuildText, messages: { async fetch({ message: id }) {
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
    } };
    const dm = Object.assign(Object.create(DiscordManager.prototype), { client: { user: { id: 'bot' } },
        getChannel: async (gid, id) => id === state().guildChannelIds.trackers ? channel : null,
        validPermissions: (interaction, admin) => !interaction.denied && (!admin || interaction.admin) });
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
    return { dm, guild, instance, members, state, channel, messages, blocked, interaction, create, click, card,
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
