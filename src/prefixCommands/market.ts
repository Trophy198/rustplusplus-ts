import type { Message } from 'discord.js';
import type { AppTeamMessage } from 'rustplus-ts';
import { guildInstanceManager as gim } from '../../index';
import { searchMarket } from '../handlers/market';
import type { RustPlusInstance } from '../managers/rustPlusManager';

export const name = 'market';

export async function execute(instance: RustPlusInstance, args: string[], message: AppTeamMessage | Message) {
    if (!('steamId' in message)) return false;
    const guild = gim.getGuildInstance(instance.guildId);
    if (!guild) return false;
    const [action, side, ...item] = args;
    const rows = searchMarket(guild.generalSettings.language, instance, action === 'search' ? side : '',
        item.join(' '), 3);
    instance.sendPrefixCommandResponse(rows, true);
    return true;
}
