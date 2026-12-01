import type { Message } from 'discord.js';
import type { AppEntityPayload, AppTeamMessage } from 'rustplus-ts';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { StorageMonitorConfigType } from '../managers/guildInstanceManager';
import type { Languages } from '../managers/LocaleManager';
import type { RustPlusInstance } from '../managers/rustPlusManager';
import { secondsToFullScale } from '../utils/timer';

export const name = 'upkeep';

function cupboardStatus(lang: Languages, payload: AppEntityPayload | undefined, now: number) {
    if (!payload) return lm.getIntl(lang, 'storageMonitorUnavailable');
    if (!payload.capacity) return lm.getIntl(lang, 'storageMonitorNoSignal');
    const seconds = payload.protectionExpiry - now;
    if (seconds <= 0) return lm.getIntl(lang, 'decayingCap');
    return lm.getIntl(lang, 'upkeepTimeLeft', { time: secondsToFullScale(seconds) });
}

export async function execute(instance: RustPlusInstance, args: string[], message: AppTeamMessage | Message) {
    const guild = gim.getGuildInstance(instance.guildId);
    if (!guild || args.length) return false;
    const lang = guild.generalSettings.language;
    const devices = guild.serverInfoMap[instance.serverId]?.storageMonitorConfigMap ?? {};
    const now = Math.floor(Date.now() / 1000);
    const lines = [];
    for (const [id, device] of Object.entries(devices)) {
        if (device.type !== StorageMonitorConfigType.ToolCupboard) continue;
        const status = cupboardStatus(lang, instance.storageMonitors.value(id), now);
        lines.push(`${device.name} [${id}] · ${status}`);
    }
    const response = lines.length ? lines : lm.getIntl(lang, 'noToolCupboardWereFound');
    instance.sendPrefixCommandResponse(response, 'steamId' in message);
    return true;
}
