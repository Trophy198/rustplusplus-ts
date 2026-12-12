import { guildInstanceManager as gim, rustPlusManager as rpm } from '../../index';
import { sendServerMessage } from '../discordUtils/discordMessages';
import type { DiscordManager } from '../managers/discordManager';
import { ConnectionStatus } from '../managers/rustPlusManager';
import type { GuildId, SteamId } from '../utils/types';

/* Forget everything the accounts paired in a Discord server, also where they are the requester. */
export async function removePairings(dm: DiscordManager, guildId: GuildId, steamIds: SteamId[]) {
    const gInstance = gim.getGuildInstance(guildId);
    if (!gInstance) return;
    for (const [serverId, pairings] of Object.entries(gInstance.pairingDataMap)) {
        for (const steamId of steamIds) delete pairings[steamId];
        if (Object.keys(pairings).length === 0) delete gInstance.pairingDataMap[serverId];
    }

    for (const [serverId, serverInfo] of Object.entries(gInstance.serverInfoMap)) {
        if (serverInfo.requesterSteamId === null || !steamIds.includes(serverInfo.requesterSteamId)) continue;
        serverInfo.requesterSteamId = null;
        await sendServerMessage(dm, guildId, serverId,
            rpm.getInstance(guildId, serverId)?.connectionStatus ?? ConnectionStatus.Disconnected);
    }
    gim.updateGuildInstance(guildId);
}
