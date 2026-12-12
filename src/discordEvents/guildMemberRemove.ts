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

import { log, credentialsManager as cm, fcmListenerManager as flm } from '../../index';
import { removePairings } from '../handlers/pairings';
import { DiscordManager } from '../managers/discordManager';
import { registeredGuildIds } from '../utils/credentialGuilds';

export const name = 'guildMemberRemove';
export const once = false;

export async function execute(dm: DiscordManager, member: discordjs.GuildMember) {
    const fn = `[discordEvent: ${name}]`;
    const logParam = {
        guildId: member.guild.id
    };

    log.info(`${fn} Member '${member.displayName}' left guild.`, logParam);

    const registeredIds = cm.getCredentialSteamIdsFromDiscordUserId(member.id);
    const guilds = registeredIds.length ? await dm.getGuildIdsForUser(member.id) : [];
    const associatedSteamIds = registeredIds.filter(id => cm.getCredentials(id)?.discordUserId === member.id);
    for (const steamId of associatedSteamIds) {
        const credentials = cm.getCredentials(steamId);
        if (!credentials || registeredGuildIds(credentials, guilds).length > 0) continue;
        flm.stopListener(steamId);
        cm.deleteCredentials(steamId);
    }

    await removePairings(dm, member.guild.id, associatedSteamIds);
}
