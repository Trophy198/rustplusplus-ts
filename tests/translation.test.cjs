const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, until, accounts, guilds, ConnectionStatus } = require('./fixtures/smart-devices.cjs');
const { AppMessage } = require('rustplus-ts');
const { splitTeamMessage } = require('../dist/src/utils/teamChat');

function teamChat(instance, sim) {
    const guild = guilds.get(instance.guildId);
    guild.blacklist = { steamIds: [] };
    Object.assign(guild.generalSettings, {
        language: 'ko', inGameChatFunctionalityEnabled: true, inGameChatCommandsEnabled: true,
        inGameChatBotUnmuted: true, inGameChatMessageDelay: 0, inGameChatTrademark: 'R'
    });
    sim.teamReplies = [];
    return async (steamId, message, count = 1) => {
        const start = sim.teamReplies.length;
        sim.socket.send(AppMessage.toBinary(AppMessage.create({ broadcast: { teamMessage: {
            message: { steamId, name: 'Player', message }
        } } })));
        await until(() => sim.teamReplies.length >= start + count);
        return sim.teamReplies.slice(start).map(({ text }) => {
            assert.ok(text.startsWith('R | ') && text.length <= 128 && text.isWellFormed());
            return text.slice(4);
        });
    };
}

function googleResponse(...segments) {
    return Response.json([segments.map(text => [text])]);
}

test('both paired accounts use tr, trf and local language lookup through relay team chat', async t => {
    const { instance, sim } = await setup(t, true);
    const ask = teamChat(instance, sim);
    const calls = [];
    const first = '가'.repeat(123) + '🙂' + '힣'.repeat(130);
    t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
        const { hostname, searchParams } = new URL(url);
        assert.equal(hostname, 'translate.googleapis.com');
        assert.ok(signal instanceof AbortSignal);
        calls.push(['sl', 'tl', 'q'].map(key => searchParams.get(key)));
        return calls.length === 1 ? googleResponse(first.slice(0, 123), first.slice(123)) : googleResponse('On my way');
    });
    assert.equal((await ask(accounts[0], '!tr ko At A&B?', 3)).join(''), first);
    assert.deepEqual(await ask(accounts[1], '!지정번역 KOR en 가는 중'), ['On my way']);
    assert.deepEqual(await ask(accounts[1], '!번역 언어 Western Frisian'), ['언어 코드: fy']);
    assert.deepEqual(await ask(accounts[0], '!tr language Korean'), ['언어 코드: ko']);
    assert.deepEqual(await ask(accounts[1], '!trf en en text stays here'), ['text stays here']);
    assert.deepEqual(await ask(accounts[0], '!tr zz hello'), ['zz 언어는 지원되지 않습니다.']);
    assert.deepEqual(await ask(accounts[1], '!trf invalid ko hello'), ['invalid 언어는 지원되지 않습니다.']);
    assert.deepEqual(await ask(accounts[1], '!tr language constructor'), ['constructor 언어를 찾을 수 없습니다.']);
    assert.deepEqual(await ask(accounts[0], '!trf ko en'), ['!trf <from> <to> <text>']);
    assert.deepEqual(await ask(accounts[0], '!tr language'), ['!tr 언어 <English name>']);
    assert.deepEqual(calls, [['en', 'ko', 'At A&B?'], ['ko', 'en', '가는 중']]);
});

test('unavailable or empty provider replies recover and an old translation never crosses a reconnect', async t => {
    const { instance, sim } = await setup(t, true);
    const ask = teamChat(instance, sim);
    let response;
    t.mock.method(globalThis, 'fetch', () => response());
    for (const failure of [() => new Response(null, { status: 429 }), () => googleResponse(),
        () => { throw new DOMException('Timed out', 'TimeoutError'); }]) {
        response = failure;
        assert.match((await ask(accounts[0], '!번역 ko hello'))[0], /잠시 후 다시 시도/);
    }
    let finish;
    response = () => new Promise(resolve => { finish = resolve; });
    const previous = sim.socket;
    const pending = instance.prefixCommandHandler({ steamId: accounts[1], message: '!tr ko old' }, true);
    await until(() => finish);
    previous.close();
    await until(() => instance.connectionStatus === ConnectionStatus.Reconnecting);
    finish(googleResponse('stale'));
    assert.equal(await pending, true);
    await until(() => sim.socket !== previous && instance.connectionStatus === ConnectionStatus.Connected);
    response = () => googleResponse('복구');
    assert.deepEqual(await ask(accounts[0], '!번역 ko again'), ['복구']);
    assert.equal(sim.teamReplies.length, 4);
});

test('team chat handles empty lines, word boundaries and long unbroken Unicode without losing text', () => {
    assert.deepEqual([...splitTeamMessage('\r\n', 10)], []);
    assert.deepEqual([...splitTeamMessage('one two\r\nthree', 5)], ['one ', 'two', 'three']);
    for (const text of ['ab🙂🙂라a', '12345 ' + '한'.repeat(20), 'abc   def', '가'.repeat(50)]) {
        const parts = [...splitTeamMessage(text, 5)];
        assert.equal(parts.join(''), text);
        assert.ok(parts.every(p => p.length && p.length <= 5 && p.isWellFormed()));
    }
});
