/*
    Copyright (C) 2025 Alexander Emanuelsson (alexemanuelol)

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>.

    https://github.com/alexemanuelol/rustplusplus

*/

import * as discordjs from 'discord.js';

import {
    log, credentialsManager as cm, fcmListenerManager as flm, guildInstanceManager as gim,
    rustPlusManager as rpm
} from '../../index';
import { hasLinkedRoster } from '../handlers/publicRosterPoll';
import { updateTrackerPolling } from '../handlers/trackerPolling';
import { DiscordManager } from '../managers/discordManager';
import { GuildInstance } from '../managers/guildInstanceManager';
import { registeredGuildIds } from '../utils/credentialGuilds';

export const name = 'guildDelete';
export const once = false;

export async function execute(dm: DiscordManager, guild: discordjs.Guild) {
    const fn = `[discordEvent: ${name}]`;
    const logParam = {
        guildId: guild.id
    };

    log.info(`${fn} Client left guild.`, logParam);

    /* Check if credentials have no associated guilds */
    for (const [owner, steamIds] of Object.entries(cm.getDiscordUserIdToSteamIdsMap())) {
        const memberGuildIds = await dm.getGuildIdsForUser(owner);
        for (const steamId of steamIds) {
            const credentials = cm.getCredentials(steamId);
            if (credentials?.discordUserId !== owner) continue;
            if (registeredGuildIds(credentials, memberGuildIds).length > 0) continue;
            flm.stopListener(steamId);
            cm.deleteCredentials(steamId);
        }
    }

    /* Remove RustPlus instance */
    const gInstance = gim.getGuildInstance(guild.id) as GuildInstance;
    for (const serverId of Object.keys(gInstance.serverInfoMap)) {
        rpm.removeInstance(guild.id, serverId);
    }

    /* Delete guild instance file last */
    gim.deleteGuildInstance(guild.id);
    if (Object.keys(gInstance.trackerMap).length || hasLinkedRoster(gInstance)) updateTrackerPolling(dm);
}