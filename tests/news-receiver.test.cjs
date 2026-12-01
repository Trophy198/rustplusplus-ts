const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

test('guild news preferences survive a restart and follow only eligible member accounts', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpp-news-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const index = require.resolve('../dist/index.js');
    const app = { log: { info() {}, warn() {}, error() {} } };
    require.cache[index] = { id: index, loaded: true, exports: app };
    const { GuildInstanceManager } = require('../dist/src/managers/guildInstanceManager');
    const { LocaleManager } = require('../dist/src/managers/LocaleManager');
    const { DiscordManager } = require('../dist/src/managers/discordManager');
    const { autocompleteHandler } = require('../dist/src/handlers/autocompleteHandler');
    const command = require('../dist/src/discordGuildSlashCommands/credentials').default;
    app.localeManager = new LocaleManager();
    const reload = () => { app.guildInstanceManager = new GuildInstanceManager(dir, path.resolve('src/templates')); };
    reload();
    app.guildInstanceManager.addNewGuildInstance('guild');
    const ids = ['steam-a', 'steam-b', 'steam-expired', 'steam-elsewhere'];
    const future = Math.floor(Date.now() / 1000) + 3600;
    const expires = new Map(ids.map(id => [id, future]));
    expires.set(ids[2], 0);
    const members = new Set(['A', 'B']);
    app.credentialsManager = {
        getDiscordUserIdToSteamIdsMap: () => ({ B: [ids[1]], A: [ids[0], ids[2]], C: [ids[3]] }),
        getCredentials: id => expires.has(id) ? { expireDate: expires.get(id) } : null
    };
    let admin = true, reply, choices;
    const dm = { validPermissions: (_, required) => !required || admin,
        getCredentialSteamIdsFromGuildId: DiscordManager.prototype.getCredentialSteamIdsFromGuildId,
        getMember: async (guild, user) => guild === 'guild' && members.has(user) };
    const interaction = { guildId: 'guild', guild: { id: 'guild' }, commandName: 'credentials',
        deferReply: async () => {}, editReply: async text => { reply = text; },
        options: { getSubcommand: () => 'news', getFocused: () => '', getString: () => null },
        respond: async values => { choices = values.map(choice => choice.value); } };
    const invoke = async (id = null) => {
        interaction.options.getString = () => id;
        return command.execute(dm, interaction);
    };
    assert.ok(command.getData('en').toJSON().options.find(opt => opt.name === 'news').options[0].autocomplete);
    await autocompleteHandler(dm, interaction);
    assert.deepEqual(choices, ['auto', ids[0], ids[1]]);
    assert.equal(await invoke(), true);
    assert.match(reply, /Automatic.*steam-a/);
    expires.set(ids[1], future + 1);
    await invoke();
    assert.match(reply, /Automatic.*steam-b/);
    assert.equal(await invoke(ids[0]), true);
    reload();
    await invoke();
    assert.match(reply, /steam-a.*steam-a/);
    for (const id of [ids[2], ids[3], 'invalid']) assert.equal(await invoke(id), false);
    members.delete('A');
    await invoke();
    assert.match(reply, /steam-a.*steam-b/);
    members.add('A');
    expires.delete(ids[0]);
    await invoke();
    assert.match(reply, /steam-a.*steam-b/);
    expires.set(ids[0], future);
    await invoke();
    assert.match(reply, /steam-a.*steam-a/);
    admin = false;
    assert.equal(await invoke('auto'), false);
    await autocompleteHandler(dm, interaction);
    assert.deepEqual(choices, []);
    admin = true;
    const write = t.mock.method(app.guildInstanceManager, 'updateGuildInstance', () => false);
    assert.equal(await invoke('auto'), false);
    assert.equal(app.guildInstanceManager.getGuildInstance('guild').newsReceiver, ids[0]);
    write.mock.restore();
    assert.equal(await invoke('auto'), true);
    reload();
    expires.clear();
    await invoke();
    assert.match(reply, /Automatic.*No eligible account/);
});
