const assert = require('node:assert/strict');
const test = require('node:test');
const { existsSync, mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');

const index = require.resolve('../index.ts');
const context = { log: { info() {}, warn() {}, error() {} }, config: { discord: {}, general: { language: 'en' } },
    localeManager: { getIntl: (_, key) => key }, rustPlusManager: { getInstance: () => undefined } };
require.cache[index] = { id: index, loaded: true, exports: context };
const { CredentialsManager, isValidCredentials } = require('../src/managers/credentialsManager');
const { createLogger } = require('../src/managers/loggerManager');
const { DiscordManager } = require('../src/managers/discordManager');
const { FcmListenerManager } = require('../src/managers/fcmListenerManager');
const views = require('../src/discordUtils/discordMessages');
const command = require('../src/discordGuildSlashCommands/credentials').default;
const ready = require('../src/discordEvents/ready');
const memberRemove = require('../src/discordEvents/guildMemberRemove');

const steamId = '76561198000000001';
const guildIds = ['A', 'B'];

function temporary(t) {
    const dir = mkdtempSync(join(tmpdir(), 'rustplus-credential-test-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

function setup(t) {
    const guilds = Object.fromEntries(guildIds.map(id => [id, { guildId: id, generalSettings: { language: 'en' },
        guildChannelIds: {}, serverInfoMap: {}, pairingDataMap: {}, serverToView: null }]));
    const credentials = context.credentialsManager = new CredentialsManager(temporary(t));
    context.guildInstanceManager = { getGuildInstance: id => guilds[id] ?? null, updateGuildInstance: () => true,
        getGuildInstanceGuildIds: () => guildIds };
    const listening = new Set();
    context.fcmListenerManager = { startListener: id => listening.add(id), stopListener: id => listening.delete(id) };
    const messages = [];
    t.mock.method(views, 'sendDefaultMessage', async (_dm, _interaction, title, _desc, parameters) => {
        messages.push([title, parameters?.guilds]);
    });
    t.mock.method(views, 'sendServerMessage', async () => {});
    t.mock.method(require('../src/utils/validationUtils'), 'isValidImageUrl', async () => false);
    const member = new Set(guildIds);
    const dm = { client: { guilds: { cache: new Map() } }, validPermissions: () => true,
        getGuildIds: async () => guildIds, registerGlobalSlashCommands: async () => {},
        getGuildIdsForUser: async () => [...member], getGuild: async id => ({ id, name: id }),
        getMember: async id => member.has(id) };
    t.after(() => credentials.cancelExpireTimeout(steamId));
    const run = (guildId, subcommand) => command.execute(dm, { id: '1', guildId, guild: { id: guildId, name: guildId },
        user: { id: 'owner' }, deferReply: async () => {}, editReply: async () => {}, options: {
            getSubcommand: () => subcommand,
            getString: name => name === 'steam_id' ? steamId : name === 'rustplus_auth_token' ? null : 'value',
            getNumber: () => Math.floor(Date.now() / 1000) + 3600 } });
    const listener = new FcmListenerManager(dm);
    const pair = () => {
        context.discordManager = dm;
        return listener.onDataReceived(steamId, { persistentId: 'p', id: 'p', sent: Date.now(), appData: [
            { key: 'channelId', value: 'pairing' }, { key: 'title', value: 'Server' }, { key: 'message', value: 'm' },
            { key: 'body', value: JSON.stringify({ type: 'server', id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
                playerId: steamId, playerToken: '123', name: 'Server', desc: '', img: '', logo: '', url: '' }) }] });
    };
    const paired = () => guildIds.filter(id => Object.keys(guilds[id].pairingDataMap).length > 0);
    return { credentials, dm, guilds, listening, member, messages: messages, pair, paired, run };
}

test('a pairing reaches only the Discord servers the credentials were added in', async t => {
    const { credentials, dm, guilds, listening, messages, pair, paired, run } = setup(t);
    const seen = id => DiscordManager.prototype.getCredentialSteamIdsFromGuildId.call(dm, id);
    assert.equal(await run('A', 'add'), true);
    assert.match(messages.at(-1)[1], /^\[A\]\([^,]*$/);
    await pair();
    assert.deepEqual(paired(), ['A']);
    assert.deepEqual(guilds.B.serverInfoMap, {});
    assert.deepEqual([await seen('A'), await seen('B')], [[steamId], []]);
    assert.equal(await run('B', 'remove'), false, 'nothing was added there');

    // Refreshing the token in one server keeps the other one.
    assert.equal(await run('B', 'add'), true);
    assert.equal(await run('A', 'add'), true);
    await pair();
    assert.deepEqual(paired(), ['A', 'B']);

    const serverId = Object.keys(guilds.A.serverInfoMap)[0];
    guilds.A.serverInfoMap[serverId].requesterSteamId = steamId;
    assert.equal(await run('A', 'remove'), true);
    assert.deepEqual(paired(), ['B']);
    assert.equal(guilds.A.serverInfoMap[serverId].requesterSteamId, null);
    // The card stays without any pairing and must still render.
    const { getRequesterSteamIdSelectMenu } = require('../src/discordUtils/discordSelectMenus');
    const [menu] = (await getRequesterSteamIdSelectMenu(dm, 'A', serverId)).toJSON().components;
    assert.equal(menu.disabled, true);
    assert.deepEqual(menu.options.map(option => option.value), ['none']);
    assert.ok(listening.has(steamId));
    assert.deepEqual(credentials.getCredentials(steamId).guildIds, ['B']);
    assert.equal(await run('B', 'remove'), true);
    assert.equal(credentials.getCredentials(steamId), null);
    assert.ok(!listening.has(steamId));
});

test('startup clears pairings of other Discord servers and leaving the only registered one ends them', async t => {
    const { credentials, dm, guilds, listening, member, pair, paired, run } = setup(t);
    await run('A', 'add');
    // Files from before the list was stored keep working everywhere.
    delete credentials.getCredentials(steamId).guildIds;
    await pair();
    assert.deepEqual(paired(), ['A', 'B']);
    await ready.execute(dm);
    assert.deepEqual(paired(), ['A', 'B']);

    credentials.getCredentials(steamId).guildIds = ['A'];
    await ready.execute(dm);
    assert.deepEqual(paired(), ['A']);
    member.delete('A');
    await memberRemove.execute(dm, { id: 'owner', displayName: 'owner', guild: { id: 'A' } });
    assert.deepEqual(paired(), []);
    assert.equal(credentials.getCredentials(steamId), null);
    assert.ok(!listening.has(steamId));
    assert.ok(guilds.A.serverInfoMap);
});

test('credential files accept only a list of Discord server IDs', () => {
    const file = { version: 1, steamId, gcm: { androidId: '1', securityToken: '2' }, discordUserId: 'owner',
        issueDate: 1, expireDate: 2, expirationNotified: false };
    assert.ok(isValidCredentials(file));
    assert.ok(isValidCredentials({ ...file, guildIds: ['A'] }));
    for (const bad of ['A', [1], null]) assert.ok(!isValidCredentials({ ...file, guildIds: bad }));
});

test('the log hides tokens of commands and of payloads that could not be handled', async t => {
    const file = join(temporary(t), 'bot.log');
    const logger = createLogger(file);
    logger.transports.find(transport => transport.name === 'console').silent = true;
    const previous = context.log;
    context.log = logger;
    t.after(() => { context.log = previous; });
    const data = [['steam_id', steamId], ['gcm_android_id', 'secret-1'], ['gcm_security_token', 'secret-2'],
        ['rustplus_auth_token', 'secret-3'], ['password', 'secret-4']].map(([name, value]) => ({ name, value }));
    const kind = chat => ({ isChatInputCommand: () => chat });
    DiscordManager.prototype.logInteraction.call({}, { ...kind(true), type: 2, channelId: 'c', id: 'i',
        user: { id: 'owner', username: 'owner' }, commandName: 'credentials', options: { data,
            getSubcommandGroup: () => null, getSubcommand: () => 'add' } }, 'Initiated');
    const body = JSON.stringify({ name: 'Server', playerToken: 'secret-5', port: 28083 });
    logger.warn('Data: ' + JSON.stringify({ body, gcm: { securityToken: 'secret-6' }, playerToken: -99887766,
        webPassword: { salt: 'secret-7', hash: 'secret-8' } }));
    const written = () => existsSync(file) && readFileSync(file, 'utf8').includes('webPassword');
    for (let i = 0; i < 100 && !written(); i++) await sleep(10);
    const text = readFileSync(file, 'utf8');
    assert.match(text, /\[steam_id\]: 76561198000000001/);
    assert.match(text, /28083/);
    assert.doesNotMatch(text, /secret-|99887766/);
    logger.close();
});
