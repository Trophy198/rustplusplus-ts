import type { DiscordManager } from '../managers/discordManager';
import type { Credentials } from '../managers/credentialsManager';
import type { GuildId } from './types';

type Registration = Pick<Credentials, 'guildIds'>;

/*
    Credentials work only in the Discord servers they were added in. Files from before the list was stored have none
    and work in every server of their owner, until the owner adds the credentials again.
*/
export function registeredGuildIds(credentials: Registration, memberGuildIds: GuildId[]): GuildId[] {
    return memberGuildIds.filter(guildId => credentials.guildIds?.includes(guildId) ?? true);
}

export async function getCredentialGuildIds(dm: DiscordManager,
    credentials: Registration & Pick<Credentials, 'discordUserId'>): Promise<GuildId[]> {
    return registeredGuildIds(credentials, await dm.getGuildIdsForUser(credentials.discordUserId));
}
