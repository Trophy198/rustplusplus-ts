const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { loadImage, createCanvas } = require('@napi-rs/canvas');
const { setup, until, dm, accounts, guilds } = require('./fixtures/smart-devices.cjs');
const { default: slash } = require('../dist/src/discordGuildSlashCommands/camera');
const { CameraFrame, decodeCameraRays } = require('../dist/src/structures/cameraFrame');

const [main, alt] = accounts;
const width = 8, height = 10, samples = 80;
const refuse = error => ({ error: { error } });
const accept = { cameraSubscribeInfo: { width, height, version: 1 } };

// Uncompressed samples for four tiles, two per row. Rows arrive bottom-up, so the first two tiles of every pass
// are the bottom of the image: near, red and facing the camera. The rest is sky.
function picture(from, count) {
    const bytes = [1];
    for (let i = from; i < from + count; i++) bytes.push(...(i % 4 < 2 ? [0, 63, 7] : [255, 192, 0]));
    return { rayData: Uint8Array.from(bytes), sampleOffset: from, sampleCount: count };
}

async function setupCamera(t, relay) {
    const { instance, sim } = await setup(t, relay);
    const guild = guilds.get(instance.guildId);
    guild.serverToView = instance.serverId;
    const replies = [];
    const take = (id = ' DOOR_1 ', allowed = true) => slash.execute(dm, {
        guildId: guild.guildId, allowed, async deferReply() {},
        options: { getString: key => key === 'id' ? id : null },
        async editReply(message) { replies.push(message); }
    });
    return { guild, instance, sim, replies, take, text: () => replies.at(-1).content ?? replies.at(-1) };
}

for (const relay of [false, true]) {
    test((relay ? 'relay' : 'direct') + ' camera picture falls back to an account outside the game', async t => {
        const { sim, replies, take, text } = await setupCamera(t, relay);
        const asked = [];
        sim.camera = (request, send) => {
            asked.push([request.playerId, request.cameraSubscribe.cameraId, request.cameraSubscribe.version]);
            if (request.playerId === main) return refuse('player_online');
            setTimeout(() => { send(picture(40, 40)); send(picture(0, 40)); }, 10);
            return accept;
        };
        assert.equal(await take(), true);
        assert.deepEqual(asked, [[main, 'DOOR_1', 1], [alt, 'DOOR_1', 1]]);
        assert.match(text(), /DOOR\\_1.*Local server/);

        const image = await loadImage(replies.at(-1).files[0].attachment);
        assert.deepEqual([image.width, image.height], [24, 30]);
        const context = createCanvas(24, 30).getContext('2d');
        context.drawImage(image, 0, 0);
        const top = context.getImageData(12, 2, 1, 1).data, bottom = context.getImageData(12, 27, 1, 1).data;
        assert.deepEqual([...top], [22, 30, 40, 255]);
        assert.ok(bottom[0] > 240 && bottom[1] < 40 && bottom[2] < 40);

        // Temporary sockets close and the main connection stays up.
        await until(() => sim.connections.slice(1).every(c => c.socket.readyState === 3));
        assert.equal(sim.connections.length, 3);
        assert.equal(sim.connections[0].socket.readyState, 1);
    });
}

test('camera refusals explain the cause and stop once the camera itself is the problem', async t => {
    const { guild, instance, sim, take, text } = await setupCamera(t, true);
    let asked = 0;
    const answer = error => { asked = 0; sim.camera = () => { asked++; return refuse(error); }; };
    answer('not_found');
    assert.equal(await take(), false);
    assert.match(text(), /was not found/);
    assert.equal(asked, 1);
    answer('player_online');
    assert.equal(await take(), false);
    assert.match(text(), /playing on this server/);
    assert.equal(asked, 2);
    answer('brand_new_error');
    assert.equal(await take(), false);
    assert.match(text(), /brand_new_error/);

    assert.equal(await take('DOOR', false), false);
    for (const pair of Object.values(guild.pairingDataMap[instance.serverId])) pair.valid = false;
    assert.equal(await take(), false);
    assert.match(text(), /No paired account/);
    assert.equal(asked, 1);
});

test('one picture at a time per guild', async t => {
    const { sim, take, replies } = await setupCamera(t, true);
    let send;
    sim.camera = (_request, sender) => { send = sender; return accept; };
    const first = take();
    await until(() => send);
    assert.equal(await take(), false);
    assert.match(replies.at(-1), /Another picture/);
    send(picture(0, samples));
    assert.equal(await first, true);
});

test('range decoder reads a compressed image and drops damaged or misplaced samples', () => {
    // Encoded from random samples. The digest comes from the encoder side and matches the browser decoder.
    const data = Buffer.from('AEv1gqr1FwK1cm6UjwSyBiu0DZeZfk1z7iXmnce1UDSf+Omwd4yLE6zx3n298kahyXMNVH/5MSx3d69a' +
        'Ekwoph2W/gzXeeYAd2if9xfdMka22kk6YrkxY4hS+QwAAA==', 'base64');
    const { distance, alignment, material } = decodeCameraRays(data, samples, 0, width, height);
    const digest = createHash('sha256').update(new Uint8Array(distance.buffer)).update(alignment).update(material);
    assert.equal(digest.digest('hex'), '6609705d01c007d527f60a4480dbb49dbcca46b65b652fdf4da6ca6dad58bfb0');

    const frame = new CameraFrame(width, height);
    const damaged = new Uint8Array(40).fill(255);
    damaged[0] = 0;
    frame.add({ rayData: damaged, sampleOffset: 0, sampleCount: samples });
    frame.add({ ...picture(0, 40), sampleCount: undefined });
    frame.add({ ...picture(0, 40), sampleOffset: -1 });
    frame.add({ ...picture(0, 40), sampleCount: samples + 1 });
    assert.equal(frame.coverage, 0);
    frame.add({ rayData: data, sampleOffset: 0, sampleCount: samples });
    assert.equal(frame.coverage, 1);
});
