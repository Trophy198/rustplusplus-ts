const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, until, dm, accounts, guilds, ConnectionStatus } = require('./fixtures/smart-devices.cjs');
const { AppMessage } = require('rustplus-ts');
const { TextChannel } = require('discord.js');
const { DiscordManager } = require('../dist/src/managers/discordManager');
const messageCreate = require('../dist/src/discordEvents/messageCreate');

async function setupChat(t, language) {
    const { instance, sim } = await setup(t, true);
    const guild = guilds.get(instance.guildId);
    guild.serverToView = instance.serverId;
    guild.blacklist = { steamIds: [], userIds: [] };
    guild.teamMemberChatColorMap = {};
    Object.assign(guild.generalSettings, {
        language, inGameChatFunctionalityEnabled: true, inGameChatCommandsEnabled: true,
        inGameChatBotUnmuted: true, inGameChatMessageDelay: 0, inGameChatTrademark: ''
    });
    Object.assign(guild.guildChannelIds, { teamchat: 'team-chat', commands: 'commands' });
    sim.teamReplies = [];
    const posted = [];
    const channels = {};
    for (const id of ['team-chat', 'commands']) {
        const channel = Object.create(TextChannel.prototype);
        channel.send = async payload => { posted.push({ id, payload }); return { id: String(posted.length) }; };
        channels[id] = channel;
    }
    const transport = {
        getChannel: async (_, id) => channels[id], handleMessage: DiscordManager.prototype.handleMessage
    };
    const originalSend = dm.sendUpdateMessage;
    t.mock.method(dm, 'sendUpdateMessage', function(guildId, content, channelId, ...rest) {
        if (channelId && !channels[channelId]) return originalSend.call(this, guildId, content, channelId, ...rest);
        assert.equal(guildId, guild.guildId);
        return DiscordManager.prototype.sendUpdateMessage.call(transport, guildId, content, channelId);
    });
    function broadcast(account, text) {
        const message = { steamId: accounts[account], name: ['Helen', 'Ekawa'][account], message: text };
        sim.socket.send(AppMessage.toBinary(AppMessage.create({ broadcast: { teamMessage: { message } } })));
    }
    async function ask(account, text) {
        const start = sim.teamReplies.length;
        broadcast(account, text);
        await until(() => sim.teamReplies.length > start);
        return sim.teamReplies[start].text;
    }
    return { guild, instance, sim, posted, channels, broadcast, ask };
}

test('paired teammates send one attributed TTS to the guild team chat per command, before and after reconnect',
    async t => {
        const { ask, posted, guild, instance, sim, broadcast } = await setupChat(t, 'ko');
        assert.match(await ask(0, '!tts 북쪽 @everyone 확인'), /보냈습니다/);
        const old = sim.socket;
        old.close();
        await until(() => sim.socket !== old && instance.connectionStatus === ConnectionStatus.Connected);
        assert.match(await ask(1, '!읽어줘 문 열어줘'), /보냈습니다/);
        assert.deepEqual(posted, ['Helen님의 메시지. 북쪽 @everyone 확인', 'Ekawa님의 메시지. 문 열어줘'].map(content =>
            ({ id: 'team-chat', payload: { content, tts: true, allowedMentions: { parse: [] } } })));
        guild.blacklist.steamIds = [accounts[1]];
        broadcast(1, '!tts blocked');
        await until(() => posted.length === 3);
        assert.equal(posted[2].payload.tts, undefined);
        assert.equal(sim.teamReplies.length, 2);
    });

test('TTS reports usage with the current prefix, handles missing channel or permission and drops obsolete replies',
    async t => {
        const { ask, guild, channels, posted, instance, sim } = await setupChat(t, 'en');
        guild.generalSettings.inGameChatCommandPrefix = '?';
        assert.equal(await ask(0, '?tts  '), 'Use ?tts <message>.');
        guild.guildChannelIds.teamchat = null;
        assert.match(await ask(1, '?tts Missing channel'), /Could not send TTS/);
        guild.guildChannelIds.teamchat = 'team-chat';
        channels['team-chat'].send = async () => { throw new Error('Missing Permissions'); };
        assert.match(await ask(0, '?tts Missing permission'), /Send TTS Messages/);
        assert.deepEqual(posted, []);

        let complete;
        channels['team-chat'].send = () => new Promise(resolve => { complete = resolve; });
        const message = { steamId: accounts[0], name: 'Helen', message: '?tts Hi' };
        const pending = instance.prefixCommandHandler(message, true);
        await until(() => complete);
        await instance.shutdown();
        complete({ id: 'accepted' });
        assert.equal(await pending, true);
        assert.equal(instance.inGameTeamChatQueue.length, 0);
        assert.equal(sim.teamReplies.length, 3);
    });

test('Discord commands channel uses the Discord author and rejects oversized content before sending', async t => {
    const { guild, posted } = await setupChat(t, 'en');
    const author = { username: 'Operator', bot: false };
    const issue = cleanContent => messageCreate.execute(dm, {
        guildId: guild.guildId, guild, author, member: { id: 'operator' }, channelId: 'commands', cleanContent
    });
    const text = 'a'.repeat(2000 - 'Operator said, '.length);
    await issue('!tts ' + text);
    await until(() => posted.length === 2);
    assert.deepEqual(posted[0], { id: 'team-chat',
        payload: { content: 'Operator said, ' + text, tts: true, allowedMentions: { parse: [] } } });
    assert.equal(posted[1].id, 'commands');
    assert.match(posted[1].payload.embeds[0].data.title, /Sent TTS/);
    await issue('!tts ' + text + 'a');
    await until(() => posted.length === 3);
    assert.equal(posted[2].id, 'commands');
    assert.match(posted[2].payload.embeds[0].data.title, /2,000/);
});
