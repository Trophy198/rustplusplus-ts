import { once } from 'node:events';
import { createCanvas } from '@napi-rs/canvas';
import { RustPlus, isValidAppResponse, type AppCameraRays } from 'rustplus-ts';
import { credentialsManager as cm, type log } from '../../index';
import type { GuildInstance, PairingData } from '../managers/guildInstanceManager';
import { CameraFrame } from '../structures/cameraFrame';

const CONNECT_TIMEOUT_MS = 6000;
const SUBSCRIBE_TIMEOUT_MS = 6000;
/* A full image takes about two seconds at the rate the server sends rays. */
const FRAME_TIMEOUT_MS = 6000;
const MIN_COVERAGE = 0.5;
const MAX_SIDE = 2048;
const SCALE = 3;

/* Refusals of the account, not of the camera. Another paired account might still be accepted. */
const ACCOUNT_ERRORS = ['player_online', 'no_player', 'access_denied', 'no_team', 'offline'];

const ERROR_PHRASES: Record<string, string> = {
    player_online: 'cameraPlayerOnline',
    not_found: 'cameraNotFound',
    access_denied: 'cameraAccessDenied',
    no_player: 'cameraNoPlayer',
    no_account: 'cameraNoAccount',
    no_image: 'cameraNoImage',
    offline: 'cameraOffline'
};

type Capture = { image: Buffer } | { error: string };

function render(frame: CameraFrame) {
    const source = createCanvas(frame.width, frame.height);
    const pixels = source.getContext('2d').createImageData(frame.width, frame.height);
    pixels.data.set(frame.pixels);
    source.getContext('2d').putImageData(pixels, 0, 0);
    const output = createCanvas(frame.width * SCALE, frame.height * SCALE);
    output.getContext('2d').drawImage(source, 0, 0, output.width, output.height);
    return output.toBuffer('image/png');
}

/* Uses a connection of its own, so the bot's main connection never carries the camera feed. */
async function captureAs(pair: PairingData, camera: string, client: RustPlus,
    relay?: Parameters<RustPlus['connect']>[0]): Promise<Capture> {
    const rays: AppCameraRays[] = [];
    let wake = () => { /* Replaced while a frame is being collected. */ };
    client.on('error', () => { /* Handshake errors reject once(); requests report transport failures. */ });
    client.on('message', message => {
        if (!message.broadcast?.cameraRays) return;
        rays.push(message.broadcast.cameraRays);
        wake();
    });
    try {
        await Promise.all([once(client, 'connected', { signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS) }),
            client.connect(relay)]);
        /* Version 1 sends rays to every account. Version 2 adds data this picture does not use. */
        const response = await client.cameraSubscribeAsync(pair.steamId, pair.playerToken, camera, false,
            SUBSCRIBE_TIMEOUT_MS, { version: 1 });
        if (!isValidAppResponse(response)) return { error: 'offline' };
        if (response.error) return { error: response.error.error };
        const { width = 0, height = 0 } = response.cameraSubscribeInfo ?? {};
        if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) return { error: 'no_image' };

        const frame = new CameraFrame(width, height);
        const end = Date.now() + FRAME_TIMEOUT_MS;
        while (frame.coverage < 1 && Date.now() < end) {
            const next = rays.shift();
            if (next) frame.add(next);
            else {
                await new Promise<void>(resolve => {
                    const timer = setTimeout(resolve, end - Date.now());
                    wake = () => {
                        clearTimeout(timer);
                        resolve();
                    };
                });
            }
        }
        return frame.coverage >= MIN_COVERAGE ? { image: render(frame) } : { error: 'no_image' };
    } catch {
        return { error: 'offline' };
    } finally {
        await client.disconnect();
    }
}

/** Takes one picture, trying every paired account until the server accepts one. */
export async function captureCamera(guild: GuildInstance, serverId: string, camera: string,
    logger: Pick<typeof log, 'info'>): Promise<{ image: Buffer } | { phrase: string; error: string }> {
    const server = guild.serverInfoMap[serverId];
    const pairs = Object.values(guild.pairingDataMap[serverId] ?? {}).filter(pair => pair.valid)
        .sort((a, b) => Number(b.steamId === server.requesterSteamId) - Number(a.steamId === server.requesterSteamId));

    const errors: string[] = [];
    for (const pair of pairs) {
        const credentials = cm.getCredentials(pair.steamId);
        if (!credentials) continue;
        const authToken = credentials.rustplusAuthToken;
        const relay = server.relayServerId && authToken ?
            { serverId: server.relayServerId, steamId: pair.steamId, authToken } : undefined;
        if (!relay && !(server.ip && server.port)) continue;

        const result = await captureAs(pair, camera, new RustPlus(server.ip, server.port), relay);
        if ('image' in result) return result;
        errors.push(result.error);
        logger.info(`Camera refused for account ...${pair.steamId.slice(-4)}: ${result.error}`,
            { guildId: guild.guildId, serverId });
        if (!ACCOUNT_ERRORS.includes(result.error)) break;
    }
    /* The last refusal of the camera itself, or else one that the members can act on. */
    const last = errors.at(-1);
    const error = last && !ACCOUNT_ERRORS.includes(last) ? last :
        errors.find(e => e !== 'offline') ?? last ?? 'no_account';
    return { phrase: ERROR_PHRASES[error] ?? 'cameraRefused', error };
}
