const assert = require('node:assert/strict');
const test = require('node:test');
const { setup, until, accounts, guilds, dm, ConnectionStatus } = require('./fixtures/smart-devices.cjs');
const { AppResponse } = require('rustplus-ts');

for (const relay of [false, true]) {
    test('paired team tracker activity shares the existing notification over ' + (relay ? 'relay' : 'direct Rust+'),
        async t => {
            const { instance, sim, server } = await setup(t, relay);
            const guild = guilds.get(instance.guildId);
            guild.serverToView = 'another-server';
            guild.teamMemberChatColorMap = {};
            guild.generalSettings.inGameChatNotifyConnection = true;
            guild.trackerMap = {
                team: { name: 'Home', serverId: instance.serverId, teamRoster: true, players: [], inGame: true },
                member: { name: 'Scout', serverId: instance.serverId, players: [{ steamId: accounts[1] }],
                    everyone: true, inGame: true },
                foreign: { name: 'Other server', serverId: 'elsewhere', teamRoster: true }
            };
            const game = t.mock.method(instance, 'inGameTeamChatQueueMessage', () => {});
            t.mock.method(require('../dist/src/api/steam'), 'fetchSteamProfile', async () => null);
            const activity = [];
            const previous = dm.sendUpdateMessage;
            dm.sendUpdateMessage = async (gid, data, cid, ...rest) => {
                if (cid !== guild.guildChannelIds.activity) return previous(gid, data, cid, ...rest);
                activity.push({ ...data, embed: data.embeds[0].toJSON() });
                return { id: 'delivered' };
            };
            t.mock.method(instance.rustPlus, 'getTimeAsync', async () => AppResponse.create({ time: {} }));
            t.mock.method(instance.rustPlus, 'getMapMarkersAsync', async () => AppResponse.create({ mapMarkers: {} }));
            sim.team = { leaderSteamId: accounts[0], members: [
                { steamId: accounts[0], name: 'Helen', isOnline: true },
                { steamId: accounts[1], name: 'Ekawa', isOnline: false }
            ] };
            const tick = () => instance.serverPolling(instance.pollVersion);
            await tick();
            assert.equal(activity.length, 0);
            sim.team.members[1].isOnline = true;
            await tick();
            await tick();
            assert.equal(activity.length, 1);
            assert.match(activity[0].embed.author.name, /Ekawa just connected/);
            assert.equal(activity[0].embed.description, 'Trackers · Home, Scout');
            assert.deepEqual(activity[0].allowedMentions.parse, ['everyone']);
            assert.equal(game.mock.callCount(), 1);
            await instance.shutdown();
            server.requesterSteamId = accounts[1];
            sim.team.members[1].isOnline = false;
            await instance.startup();
            await until(() => instance.connectionStatus === ConnectionStatus.Connected);
            await tick(); // First sample of the newly paired session is silent.
            assert.equal(activity.length, 1);
            sim.team.members[1].isOnline = true;
            await tick();
            sim.team.members[1].isOnline = false;
            await tick();
            await tick();
            assert.equal(activity.length, 3);
            assert.match(activity[2].embed.author.name, /Ekawa just disconnected/);
            assert.equal(game.mock.callCount(), 3);
        });
}
