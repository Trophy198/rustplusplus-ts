const assert = require('node:assert/strict');
const test = require('node:test');
const { once } = require('node:events');
const { accounts, guilds, setup, until, ConnectionStatus } = require('./fixtures/smart-devices.cjs');
const { AppMessage } = require('rustplus-ts');
const views = require('../dist/src/discordUtils/discordMessages');
const { rustRoster } = require('../dist/src/handlers/rustRoster');

const [helen, ekawa] = accounts;
const third = '76561198000000003';
const names = { [helen]: 'Helen', [ekawa]: 'Ekawa', [third]: 'Scout' };
function team(leader, ids, label = 'home') {
    return { leaderSteamId: leader, members: ids.map(steamId => ({ steamId, name: names[steamId], isOnline: true })),
        mapNotes: [{ label }] };
}

async function fixture(t, relay) {
    const { instance, sim, server } = await setup(t, relay);
    const guild = guilds.get(instance.guildId);
    guild.serverToView = 'another-server';
    guild.teamMemberChatColorMap = {};
    guild.trackerMap = {};
    sim.team = team(helen, [helen, ekawa]);
    sim.time = { time: 12 };
    sim.markers = [];
    async function push(playerId, teamInfo) {
        const received = once(instance.rustPlus, 'message');
        sim.socket.send(AppMessage.toBinary(AppMessage.create({ broadcast: { teamChanged: { playerId, teamInfo } } })));
        await received;
    }
    return { instance, sim, server, guild, push, poll: () => instance.serverPolling(instance.pollVersion) };
}

for (const relay of [false, true]) {
    const transport = relay ? 'relay' : 'direct';
    test(`team broadcasts over ${transport} update commands immediately and notify once`, async t => {
        const { instance, sim, push, poll } = await fixture(t, relay);
        const reads = t.mock.method(instance.rustPlus, 'getTeamInfoAsync');
        const alerts = [];
        let release;
        const delivery = new Promise(resolve => { release = resolve; });
        t.mock.method(views, 'sendActivityNotificationMessage', async (_dm, _guild, _server, text) => {
            alerts.push(text);
            await delivery;
        });
        await push(ekawa, team(ekawa, [ekawa], 'private'));
        assert.equal(instance.rpTeamInfo, null);
        await push(helen, sim.team);
        const ready = await rustRoster(instance);
        assert.equal(ready.team.leaderSteamId, helen);
        assert.ok(ready.info);
        const next = team(third, [third, helen]);
        await push(helen, next);
        try {
            await push(ekawa, team(third, [third, helen], 'private'));
            await push(helen, next);
            await until(() => alerts.length === 1);
            assert.equal(instance.rpTeamInfo.appTeamInfo.leaderSteamId, third);
            const answer = t.mock.method(instance, 'inGameTeamChatQueueMessage', () => {});
            assert.ok(await instance.prefixCommandHandler({ steamId: helen, message: '!team' }, true));
            assert.equal(answer.mock.calls.at(-1).arguments[0], 'Helen, Scout.');
            const roster = await rustRoster(instance, false);
            assert.equal(roster.team.mapNotes[0].label, 'home');
            assert.equal(reads.mock.callCount(), 0);
        } finally { release(); }
        sim.team = next;
        await poll();
        assert.equal(alerts.length, 2);
        assert.match(alerts[0], /Ekawa.*left/i);
        assert.match(alerts[1], /Scout.*joined/i);
        await push(helen, team(helen, [helen, third])); // Pure leader transfer and roster reorder.
        assert.equal(instance.rpTeamInfo.appTeamInfo.leaderSteamId, helen);
        assert.equal(alerts.length, 2);
    });
}

test('an older poll cannot roll back a broadcast, while its marker and time updates still complete', async t => {
    const { instance, sim, push, poll } = await fixture(t, true);
    const activity = t.mock.method(views, 'sendActivityNotificationMessage', async () => {});
    await poll();
    sim.time = { time: 16 };
    sim.holdTeam = true;
    const pendingPoll = poll();
    await until(() => sim.pending);
    const next = team(ekawa, [ekawa, helen, third]);
    await push(helen, next);
    sim.holdTeam = false;
    sim.pending();
    await pendingPoll;
    assert.equal(instance.rpTeamInfo.appTeamInfo.leaderSteamId, ekawa);
    assert.equal(instance.rpTeamInfo.members.size, 3);
    assert.ok(instance.lastServerPollSuccessful && instance.rpMapMarkers);
    assert.equal(instance.rpTime.appTime.time, 16);
    sim.team = team(helen, [helen, ekawa]);
    await poll();
    assert.equal(instance.rpTeamInfo.members.size, 2);
    assert.equal(activity.mock.callCount(), 2);
});

test('broadcast supersedes a pending read and reconnect switches the roster owner', async t => {
    const { instance, server, guild, sim, push } = await fixture(t, true);
    const activity = t.mock.method(views, 'sendActivityNotificationMessage', async () => {});
    sim.holdTeam = true;
    const pending = rustRoster(instance);
    await until(() => sim.pending);
    await push(helen, team(ekawa, [ekawa, helen]));
    sim.pending();
    sim.holdTeam = false;
    assert.equal((await pending).team.leaderSteamId, ekawa);
    const oldListener = instance.rustPlus.listeners('message')[0];
    await instance.shutdown();
    assert.deepEqual(await rustRoster(instance), {});
    server.requesterSteamId = ekawa;
    await instance.startup();
    await until(() => instance.connectionStatus === ConnectionStatus.Connected);
    const ownTeam = team(ekawa, [ekawa], 'alt');
    await push(ekawa, ownTeam);
    await push(helen, sim.team);
    await push(ekawa, undefined);
    const pair = guild.pairingDataMap[instance.serverId][ekawa];
    pair.valid = false;
    await push(ekawa, sim.team);
    assert.deepEqual(await rustRoster(instance), {});
    pair.valid = true;
    await oldListener(AppMessage.create({ broadcast: { teamChanged: { playerId: ekawa, teamInfo: sim.team } } }));
    const current = await rustRoster(instance, false);
    assert.equal(current.team.mapNotes[0].label, 'alt');
    assert.equal(current.team.members.length, 1);
    assert.equal(activity.mock.callCount(), 0);
    await push(ekawa, team('0', []));
    assert.equal((await rustRoster(instance, false)).team.members.length, 0);
    assert.equal(activity.mock.callCount(), 1);
});

test('the selected Discord team card follows a burst of leader transfers and coalesces concurrent edits', async t => {
    const { guild, instance, sim, push } = await fixture(t, false);
    guild.serverToView = instance.serverId;
    guild.guildChannelIds.information = 'information';
    guild.informationChannelMessageIds = { team: 'team-card' };
    const edits = [];
    let release;
    const delayed = new Promise(resolve => { release = resolve; });
    const { dm } = require('./fixtures/smart-devices.cjs');
    const previous = dm.sendUpdateMessage;
    t.mock.method(dm, 'sendUpdateMessage', async (guildId, content, channel, id, ...rest) => {
        if (channel !== 'information') return previous(guildId, content, channel, id, ...rest);
        assert.equal(id, 'team-card');
        edits.push(content.embeds[0].toJSON().fields[0].value);
        await delayed;
    });
    await push(helen, sim.team);
    try {
        await push(helen, team(ekawa, [ekawa, helen]));
        await push(helen, team(helen, [helen, ekawa]));
        await push(helen, team(ekawa, [ekawa, helen]));
        assert.equal(edits.length, 1);
    } finally { release(); }
    const { LEADER_EMOJI } = require('../dist/src/utils/constants');
    await until(() => edits.length === 2);
    assert.ok(edits[0].split('\n').find(line => line.includes('Helen')).endsWith(LEADER_EMOJI));
    assert.ok(edits[1].split('\n').find(line => line.includes('Ekawa')).endsWith(LEADER_EMOJI));
    await push(helen, team(ekawa, [ekawa, helen]));
    assert.equal(edits.length, 2);
});
