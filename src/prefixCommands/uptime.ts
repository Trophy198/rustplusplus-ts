import type { Message } from 'discord.js';
import type { AppTeamMessage } from 'rustplus-ts';
import { discordManager as dm, guildInstanceManager as gim } from '../../index';
import { formatUptime } from '../handlers/uptime';
import type { RustPlusInstance } from '../managers/rustPlusManager';

export const name = 'uptime';

export async function execute(instance: RustPlusInstance, args: string[], message: AppTeamMessage | Message) {
    const guild = gim.getGuildInstance(instance.guildId);
    if (args.length || !guild) return false;
    const language = guild.generalSettings.language;
    const bot = formatUptime(language, 'bot', dm.readySinceMs);
    const server = formatUptime(language, 'uptimeConnection', instance.connectedSinceMs);
    instance.sendPrefixCommandResponse(bot + ' · ' + server, 'steamId' in message);
    return true;
}
