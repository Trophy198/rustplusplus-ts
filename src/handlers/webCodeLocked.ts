/*
    Copyright (C) 2026 Alexander Emanuelsson (alexemanuelol)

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

import { config, guildInstanceManager as gim, localeManager as lm } from '../../index';
import type { DiscordManager } from '../managers/discordManager';
import type { WebPassword } from '../managers/guildInstanceManager';
import * as types from '../utils/types';
import { MAX_FAILED_ATTEMPTS } from '../web/webAuth';

/*
    Tell the Discord server that its code was discarded: a direct message to whoever set it (the
    server owner when that fails), and a line in the activity channel.
*/
export async function notifyWebCodeLocked(dm: DiscordManager, guildId: types.GuildId, { setBy }: WebPassword) {
    const guild = await dm.getGuild(guildId);
    const gInstance = gim.getGuildInstance(guildId);
    if (!guild || !gInstance) return;

    const text = lm.getIntl(gInstance.generalSettings.language ?? config.general.language, 'webCodeLocked', {
        guild: guild.name, attempts: `${MAX_FAILED_ATTEMPTS}`
    });

    for (const userId of new Set([setBy, guild.ownerId])) {
        const user = userId ? await dm.getUser(userId) : undefined;
        // One person is enough. The owner is the fallback for closed direct messages.
        if (await user?.send(text).catch(() => undefined)) break;
    }

    await dm.sendUpdateMessage(guildId, {
        content: `@everyone ${text}`, allowedMentions: { parse: ['everyone'] }
    }, gInstance.guildChannelIds.activity);
}
