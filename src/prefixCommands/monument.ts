import type { Message } from 'discord.js';
import type { AppTeamMessage } from 'rustplus-ts';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { rustRoster } from '../handlers/rustRoster';
import type { RustPlusInstance } from '../managers/rustPlusManager';
import { GRID_DIAMETER } from '../utils/constants';
import { getDistance, getGridPos } from '../utils/map';

export const name = 'monument';

export async function execute(instance: RustPlusInstance, args: string[], message: AppTeamMessage | Message) {
    if (!('steamId' in message)) return false;
    const guild = gim.getGuildInstance(instance.guildId);
    if (!guild) return false;
    const { language, inGameChatCommandPrefix } = guild.generalSettings;
    const reply = (text: string) => instance.sendPrefixCommandResponse(text, true);
    if (args.length) {
        reply(lm.getIntl(language, 'monumentUsage', { command: inGameChatCommandPrefix + name }));
        return true;
    }
    const map = instance.rpMap;
    if (!map) {
        reply(lm.getIntl(language, 'monumentMapUnavailable'));
        return true;
    }
    const session = instance.sessionId;
    const { team } = await rustRoster(instance, false);
    if (instance.sessionId !== session || instance.rpMap !== map) return true;
    if (!team) {
        reply(lm.getIntl(language, 'players_noTeam'));
        return true;
    }
    const caller = team.members.find(m => m.steamId === message.steamId);
    if (!caller?.isOnline || !caller.isAlive || !Number.isFinite(caller.x) || !Number.isFinite(caller.y)) {
        reply(lm.getIntl(language, 'monumentPositionUnavailable'));
        return true;
    }
    const closest = map.getClosestMonument(caller);
    if (!closest) {
        reply(lm.getIntl(language, 'monumentMapEmpty'));
        return true;
    }
    const distance = Math.round(getDistance(caller.x, caller.y, closest.x, closest.y));
    const size = instance.rpInfo?.appInfo.mapSize;
    const grid = size && size >= GRID_DIAMETER ? getGridPos(closest.x, closest.y, size) : null;
    const result = lm.getIntl(language, 'nearestMonument', {
        monument: lm.getMonumentName(language, closest), distance: distance.toLocaleString(language)
    });
    reply(grid ? `${result} [${grid}]` : result);
    return true;
}
