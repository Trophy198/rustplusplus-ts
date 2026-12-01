import { credentialsManager as cm } from '../../index';
import type { DiscordManager } from '../managers/discordManager';
import type { GuildId, SteamId } from '../utils/types';

export async function getNewsCandidates(dm: DiscordManager, guildId: GuildId): Promise<SteamId[]> {
    const members = await dm.getCredentialSteamIdsFromGuildId(guildId);
    const now = Math.floor(Date.now() / 1000);
    const valid = members.flatMap(steamId => {
        const credentials = cm.getCredentials(steamId);
        return credentials && credentials.expireDate > now ? [{ steamId, expires: credentials.expireDate }] : [];
    });
    return valid.sort((a, b) => b.expires - a.expires || a.steamId.localeCompare(b.steamId)).map(c => c.steamId);
}

export function selectNewsReceiver(preferred: SteamId | null, candidates: SteamId[]): SteamId | null {
    return preferred && candidates.includes(preferred) ? preferred : candidates[0] ?? null;
}
