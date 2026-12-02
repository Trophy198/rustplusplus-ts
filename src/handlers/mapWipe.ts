import { discordManager as dm, guildInstanceManager as gim, log } from '../../index';
import { sendMapWipeNotification } from '../discordUtils/discordMessages';
import type { GuildInstance, ServerInfo } from '../managers/guildInstanceManager';

// Keep one delivery in flight per guild/server, including when a new requester replaces the socket.
const deliveries = new Map<string, Promise<void>>();
const unsaved = new WeakSet<ServerInfo>();

function saveObservation(guildId: string, server: ServerInfo, wipeTime: number) {
    server.lastWipeTime = wipeTime;
    if (gim.updateGuildInstance(guildId)) unsaved.delete(server);
    else unsaved.add(server);
}

export async function observeMapWipe(guild: GuildInstance, serverId: string, wipeTime: number,
    current: () => boolean, mapImage: () => Uint8Array | undefined | Promise<Uint8Array | undefined>) {
    const { guildId } = guild;
    const server = guild.serverInfoMap[serverId];
    if (!server?.active || !current() || !Number.isSafeInteger(wipeTime) ||
        wipeTime <= 0 || wipeTime > Math.floor(Date.now() / 1000)) return;
    const prior = server.lastWipeTime;
    if (prior === undefined || unsaved.has(server)) saveObservation(guildId, server, prior ?? wipeTime);
    if (prior === undefined || wipeTime <= prior || !guild.guildChannelIds.activity) return;

    const key = JSON.stringify([guildId, serverId]);
    const delivery = (deliveries.get(key) ?? Promise.resolve()).then(async () => {
        const pending = () => current() && (guild.serverInfoMap[serverId]?.lastWipeTime ?? wipeTime) < wipeTime;
        if (!pending()) return;
        let image: Uint8Array | undefined;
        try { image = await mapImage(); }
        catch (error) { log.warn(`Map image unavailable at wipe: ${error}`, { guildId, serverId }); }
        if (!pending()) return;
        const sent = await sendMapWipeNotification(dm, guild, serverId, wipeTime, image, pending);
        // Pairing another account may have replaced the server object while Discord was sending.
        const registered = guild.serverInfoMap[serverId];
        if (sent && registered?.lastWipeTime !== undefined && registered.lastWipeTime < wipeTime) {
            saveObservation(guildId, registered, wipeTime);
        }
    }).catch(error => { log.warn(`Map wipe notification failed: ${error}`, { guildId, serverId }); });
    deliveries.set(key, delivery);
    try { await delivery; }
    finally { if (deliveries.get(key) === delivery) deliveries.delete(key); }
}
