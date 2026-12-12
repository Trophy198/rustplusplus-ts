const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { PermissionsBitField } = require('discord.js');

const log = { info() {}, warn() {}, error() {} };
const index = require.resolve('../dist/index.js');
const app = { log, config: { general: { language: 'en' }, discord: { enforceChannelPermissions: false } } };
require.cache[index] = { id: index, loaded: true, exports: app };
const { LocaleManager } = require('../dist/src/managers/LocaleManager');
const { GuildInstanceManager, ROLE_CHANNELS } = require('../dist/src/managers/guildInstanceManager');
const { DiscordManager } = require('../dist/src/managers/discordManager');
const { default: role } = require('../dist/src/discordGuildSlashCommands/role');
app.localeManager = new LocaleManager();

const { ViewChannel, SendMessages, Administrator } = PermissionsBitField.Flags;
const GUILD = '100', TEAM = '201', RAID = '202', LEAD = '203';

function fixture(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpp-role-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const load = () => new GuildInstanceManager(dir, path.resolve('src/templates'));
    app.guildInstanceManager = load();
    app.guildInstanceManager.addNewGuildInstance(GUILD);
    const state = app.guildInstanceManager.getGuildInstance(GUILD);
    for (const name of Object.keys(state.guildChannelIds)) state.guildChannelIds[name] = 'channel-' + name;

    const existing = new Set([GUILD, TEAM, RAID, LEAD]);
    const guild = { id: GUILD, roles: { cache: existing, everyone: { id: GUILD } } };
    const dm = Object.create(DiscordManager.prototype);
    const setups = [];
    const replies = [];
    dm.setupGuild = async (_guild, enforce) => { setups.push(enforce); };
    dm.handleInteractionReply = async (_interaction, content) => { replies.push(content.embeds[0].toJSON()); };

    // kind: button, command or autocomplete
    const interaction = (roles, channel, kind = 'button', admin = false) => ({
        id: '1', guildId: GUILD, guild, channelId: channel && 'channel-' + channel,
        isCommand: () => kind === 'command', isAutocomplete: () => kind === 'autocomplete',
        member: { id: 'user', permissions: { has: flag => admin && flag === Administrator },
            roles: { cache: roles.map(id => ({ id })) } }
    });
    const may = (...args) => dm.validPermissions(interaction(...args));
    async function run(group, subcommand, options = {}, admin = true) {
        const result = await role.execute(dm, {
            ...interaction([], 'commands', 'command', admin), async deferReply() {},
            options: { getSubcommand: () => subcommand, getSubcommandGroup: () => group,
                getString: name => options[name], getRole: () => ({ id: options.role }) }
        });
        return [result, replies.at(-1)];
    }
    // Who sees a channel: role id -> [can view, can send], for the entries the bot writes.
    const entries = name => {
        const list = dm.getChannelPermissions(guild, name);
        assert.equal(new Set(list.map(entry => entry.id)).size, list.length, 'one entry per role');
        return Object.fromEntries(list.map(({ id, allow, deny }) =>
            [id, [allow.includes(ViewChannel) && !deny.includes(ViewChannel), allow.includes(SendMessages)]]));
    };
    return { state, existing, setups, replies, may, run, entries, load };
}

test('channel roles replace the general roles in that channel only', async t => {
    const { state, setups, run, entries, load } = fixture(t);
    assert.equal(entries('smartAlarms')[GUILD][0], true);
    assert.equal((await run(null, 'add', { type: 'roleIds', role: TEAM }))[0], true);
    const [added, reply] = await run('channel', 'add', { channel: 'smartAlarms', role: RAID });
    assert.ok(added);
    assert.match(reply.description, /<@&202> \(#smartalarms\)/);
    assert.deepEqual(setups, [true, true], 'the existing channels are updated at once');

    assert.deepEqual(entries('smartAlarms'), { [GUILD]: [false, false], [RAID]: [true, false] });
    assert.deepEqual(entries('smartSwitches'), { [GUILD]: [false, false], [TEAM]: [true, false] });
    assert.deepEqual(entries('category'), { [GUILD]: [false, false], [TEAM]: [true, false], [RAID]: [true, false] });
    await run('channel', 'add', { channel: 'commands', role: LEAD });
    assert.deepEqual(entries('commands')[LEAD], [true, true]);
    // Server and settings controls stay with administrators.
    for (const name of ['servers', 'settings']) assert.equal(entries(name)[TEAM][0], false);

    assert.deepEqual(load().getGuildInstance(GUILD).channelRoleIds, { smartAlarms: [RAID], commands: [LEAD] });
    await run('channel', 'remove', { channel: 'smartAlarms', role: RAID });
    await run('channel', 'clear', { channel: 'commands' });
    assert.deepEqual(state.channelRoleIds, {});
    assert.deepEqual(entries('smartAlarms'), { [GUILD]: [false, false], [TEAM]: [true, false] });
    assert.deepEqual(load().getGuildInstance(GUILD).channelRoleIds, {});
});

test('without general roles only the channel with its own roles is closed', async t => {
    const { run, entries, may } = fixture(t);
    await run('channel', 'add', { channel: 'smartSwitches', role: RAID });
    assert.equal(entries('smartSwitches')[GUILD][0], false);
    assert.equal(entries('information')[GUILD][0], true);
    assert.deepEqual(entries('category'), { [GUILD]: [true, false] });
    assert.equal(may([], 'smartSwitches'), false);
    assert.equal(may([], 'smartAlarms'), true);
});

test('a role for one channel may use its buttons, but gets no commands from it', async t => {
    const { state, run, may } = fixture(t);
    await run(null, 'add', { type: 'roleIds', role: TEAM });
    await run('channel', 'add', { channel: 'smartAlarms', role: RAID });
    assert.equal(may([RAID], 'smartAlarms'), true);
    assert.equal(may([TEAM], 'smartAlarms'), false);
    assert.equal(may([RAID], 'smartSwitches'), false);
    for (const kind of ['command', 'autocomplete']) {
        assert.equal(may([RAID], 'smartAlarms', kind), false);
        assert.equal(may([TEAM], 'smartAlarms', kind), true);
    }
    await run('channel', 'add', { channel: 'commands', role: RAID });
    assert.equal(may([RAID], 'commands', 'command'), true);
    assert.equal(may([RAID], null, 'command'), false, 'a channel id that is not set never matches');
    assert.equal(may([], 'smartAlarms', 'button', true), true);
    state.blacklist.userIds.push('user');
    assert.equal(may([RAID], 'smartAlarms'), false);
});

test('a channel stays closed when its role was deleted in Discord', async t => {
    const { existing, run, entries, may } = fixture(t);
    await run('channel', 'add', { channel: 'smartAlarms', role: RAID });
    await run(null, 'add', { type: 'adminIds', role: LEAD });
    existing.delete(RAID);
    assert.deepEqual(entries('smartAlarms'), { [GUILD]: [false, false], [LEAD]: [true, false] });
    assert.equal(may([], 'smartAlarms'), false);
    const [, list] = await run(null, 'list');
    assert.equal(list.fields.at(-1).name, '#smartalarms');
    assert.equal(list.fields.at(-1).value, '(deleted role)');
    await run('channel', 'clear', { channel: 'smartAlarms' });
    assert.equal(entries('smartAlarms')[GUILD][0], true);
});

test('clear, duplicates, @everyone and missing permission', async t => {
    const { state, setups, run, entries } = fixture(t);
    await run(null, 'add', { type: 'roleIds', role: TEAM });
    await run(null, 'add', { type: 'adminIds', role: TEAM });
    assert.deepEqual(entries('smartAlarms'), { [GUILD]: [false, false], [TEAM]: [true, false] });
    assert.equal(entries('settings')[TEAM][0], true);
    setups.length = 0;

    assert.equal((await run(null, 'add', { type: 'roleIds', role: TEAM }))[0], false);
    assert.equal((await run(null, 'remove', { type: 'roleIds', role: RAID }))[0], false);
    for (const options of [{ type: 'adminIds' }, { type: 'roleIds' }]) {
        const [result, reply] = await run(null, 'add', { ...options, role: GUILD });
        assert.equal(result, false);
        assert.match(reply.description, /@everyone cannot/);
    }
    assert.equal((await run('channel', 'add', { channel: 'events', role: GUILD }))[0], false);
    assert.equal((await run(null, 'clear', { type: 'adminIds' }, false))[0], false);
    assert.deepEqual([state.roleIds, state.adminIds, setups], [[TEAM], [TEAM], []]);

    assert.equal((await run(null, 'clear', { type: 'roleIds' }))[0], true);
    assert.deepEqual([state.roleIds, state.adminIds], [[], [TEAM]]);
});

test('guild files load with and without channel roles, and refuse damaged ones', t => {
    const { state, load } = fixture(t);
    assert.ok(app.guildInstanceManager.updateGuildInstance(GUILD));
    assert.equal(load().getGuildInstance(GUILD).channelRoleIds, undefined);
    const { isValidGuildInstance } = require('../dist/src/managers/guildInstanceManager');
    for (const [channelRoleIds, valid] of [[{}, true], [{ events: [TEAM] }, true], [{ events: [] }, false],
        [{ events: TEAM }, false], [{ settings: [TEAM] }, false], [[], false]]) {
        assert.equal(isValidGuildInstance({ ...state, channelRoleIds }), valid, JSON.stringify(channelRoleIds));
    }
});

test('the command is accepted by the Discord builder in English and Korean', () => {
    for (const language of ['en', 'ko']) {
        const { options } = role.getData(language).toJSON();
        const channel = options.find(option => option.name === 'channel').options[0].options[0];
        assert.equal(channel.choices.length, ROLE_CHANNELS.length);
    }
});
