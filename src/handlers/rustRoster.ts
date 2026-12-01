import { isValidAppResponse, type AppInfo, type AppTeamInfo } from 'rustplus-ts';
import { guildInstanceManager as gim } from '../../index';
import { ConnectionStatus, type RustPlusInstance } from '../managers/rustPlusManager';

type TeamObservation = { team?: AppTeamInfo; observedAt?: number };
type Snapshot = TeamObservation & { info?: AppInfo };
type Read<T> = { result: Promise<T>; expires: number };
type RosterCache = {
    session: number; requester: string; token: number;
    team?: Read<TeamObservation>; info?: Read<AppInfo | undefined>; observed?: TeamObservation;
};
const caches = new WeakMap<RustPlusInstance, RosterCache>();
const freshnessMs = 10000;

function rosterCache(instance: RustPlusInstance, requester: string, token: number) {
    let cache = caches.get(instance);
    if (!cache || cache.session !== instance.sessionId || cache.requester !== requester || cache.token !== token) {
        cache = { session: instance.sessionId, requester, token };
        caches.set(instance, cache);
    }
    return cache;
}

function shareRead<T>(result: Promise<T>): Read<T> {
    const read = { result, expires: Infinity };
    void result.then(() => { read.expires = Date.now() + freshnessMs; });
    return read;
}

export function clearRoster(instance: RustPlusInstance) {
    caches.delete(instance);
}

export function observeRoster(instance: RustPlusInstance, requester: string, token: number,
    team: AppTeamInfo, observedAt: number) {
    const cache = rosterCache(instance, requester, token);
    cache.observed = { team, observedAt };
    cache.team = { result: Promise.resolve(cache.observed), expires: Date.now() + freshnessMs };
}

export async function rustRoster(instance: RustPlusInstance | null, includePopulation = true): Promise<Snapshot> {
    if (!instance || instance.connectionStatus !== ConnectionStatus.Connected) return {};
    const { guildId, serverId } = instance;
    const guild = gim.getGuildInstance(guildId);
    const server = guild?.serverInfoMap[serverId];
    const requester = server?.requesterSteamId;
    const pair = requester ? guild?.pairingDataMap[serverId]?.[requester] : undefined;
    if (!server?.active || !requester || !pair?.valid ||
        (instance.connectedRelayAccount && instance.connectedRelayAccount !== requester)) return {};

    const cache = rosterCache(instance, requester, pair.playerToken);
    const polled = instance.rpTeamInfo;
    if (instance.lastServerPollSuccessful && polled && (!includePopulation || instance.rpInfo) &&
        (!instance.teamRequester || (instance.teamRequester.steamId === requester &&
            instance.teamRequester.token === pair.playerToken))) {
        return { team: polled.appTeamInfo, observedAt: polled.observedAt, info: instance.rpInfo?.appInfo };
    }
    // A slow map can delay normal polling even when team and population reads work.
    const now = Date.now();
    const observedBeforeRead = cache.observed;
    if (!cache.team || cache.team.expires <= now) {
        cache.team = shareRead(instance.rustPlus.getTeamInfoAsync(requester, pair.playerToken, true, 5000)
            .then(r => isValidAppResponse(r) && !r.error && r.teamInfo ?
                { team: r.teamInfo, observedAt: Math.floor(Date.now() / 1000) } : {}, () => ({})));
    }
    if (includePopulation && (!cache.info || cache.info.expires <= now)) {
        cache.info = shareRead(instance.rustPlus.getInfoAsync(requester, pair.playerToken, false, 5000)
            .then(r => isValidAppResponse(r) && !r.error ? r.info : undefined, () => undefined));
    }
    const [team, info] = await Promise.all([cache.team.result, includePopulation ? cache.info?.result : undefined]);
    const current = gim.getGuildInstance(guildId);
    return caches.get(instance) === cache && instance.sessionId === cache.session &&
        instance.connectionStatus === ConnectionStatus.Connected &&
        current?.serverInfoMap[serverId]?.active && current.serverInfoMap[serverId].requesterSteamId === requester &&
        current.pairingDataMap[serverId]?.[requester]?.valid &&
        current.pairingDataMap[serverId][requester].playerToken === cache.token ?
        { ...(cache.observed !== observedBeforeRead ? cache.observed : team), info } : {};
}
