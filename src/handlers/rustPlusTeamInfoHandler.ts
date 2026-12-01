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

import * as rp from 'rustplus-ts';

import { log, localeManager as lm, guildInstanceManager as gim, discordManager as dm } from '../../index';
import { RustPlusInstance } from "../managers/rustPlusManager";
import * as discordMessages from '../discordUtils/discordMessages';
import { RustPlusTeamInfo } from '../structures/rustPlusTeamInfo';
import { GuildInstance } from '../managers/guildInstanceManager';
import * as constants from '../utils/constants';
import { getPos, getPosString } from '../utils/map';
import { teamTrackers, trackerCaption } from './trackerNotifications';

type TeamActivity = {
    steamId: string;
    text: string;
    color: string;
    gameText?: string;
    everyone?: boolean;
    trackerLabel?: string;
    connection?: boolean;
    death?: { name: string; position: string };
};

// Capture transitions before updating the roster. Discord delivery can outlast several Rust+ frames.
export function teamActivity(instance: RustPlusInstance, previous: RustPlusTeamInfo, team: rp.AppTeamInfo) {
    const guild = gim.getGuildInstance(instance.guildId) as GuildInstance;
    const settings = guild.generalSettings;
    const language = settings.language;
    const events: TeamActivity[] = [];
    for (const member of previous.getLeftMembers(team)) {
        const text = lm.getIntl(language, 'memberLeftTheTeam', { name: member.name });
        events.push({ steamId: member.steamId, text, color: constants.COLOR_INACTIVE, connection: true,
            gameText: settings.inGameChatNotifyConnection ? text : undefined });
    }
    for (const member of previous.getNewMembers(team)) {
        const text = lm.getIntl(language, 'memberJoinedTheTeam', { name: member.name });
        events.push({ steamId: member.steamId, text, color: constants.COLOR_ACTIVE, connection: true,
            gameText: settings.inGameChatNotifyConnection ? text : undefined });
    }
    for (const next of team.members) {
        const { steamId, name } = next;
        const member = previous.getMember(steamId);
        if (!member) continue;
        const died = member.isGoneDead(next);
        const wentAfk = member.isGoneAfk(next);
        if (died || wentAfk) {
            const pos = getPos(member.appTeamInfoMember.x, member.appTeamInfoMember.y, instance);
            const position = pos ? getPosString(pos, instance, false, true) : lm.getIntl(language, 'unknown');
            if (died) {
                const text = lm.getIntl(language, 'memberJustDied', { name, pos: position });
                events.push({ steamId, text, color: constants.COLOR_INACTIVE, death: { name, position },
                    gameText: settings.inGameChatNotifyDeath ? text : undefined });
            }
            if (wentAfk) {
                const text = lm.getIntl(language, 'memberJustWentAfk', { name, pos: position });
                events.push({ steamId, text, color: constants.COLOR_AFK,
                    gameText: settings.inGameChatNotifyAfk ? text : undefined });
            }
        }
        if (member.isAfk() && member.isMoved(next)) {
            const text = lm.getIntl(language, 'memberJustReturned', { name, time: member.getAfkTime() });
            events.push({ steamId, text, color: constants.COLOR_ACTIVE,
                gameText: settings.inGameChatNotifyAfk ? text : undefined });
        }
        const online = member.isGoneOnline(next);
        if (online || member.isGoneOffline(next)) {
            const text = lm.getIntl(language, online ? 'memberJustConnected' : 'memberJustDisconnected', { name });
            const trackers = teamTrackers(guild, instance.serverId, steamId);
            const gameTrackers = trackers.filter(t => t.inGame);
            const gameText = gameTrackers.length ? text + ' · ' + trackerCaption(guild, gameTrackers) :
                settings.inGameChatNotifyConnection ? text : undefined;
            events.push({ steamId, text, color: online ? constants.COLOR_ACTIVE : constants.COLOR_INACTIVE,
                connection: true, gameText, everyone: trackers.some(t => t.everyone),
                trackerLabel: trackers.length ? trackerCaption(guild, trackers) : undefined });
        }
    }
    return events;
}

export async function deliverTeamActivity(instance: RustPlusInstance, events: TeamActivity[], current: () => boolean) {
    const { guildId, serverId } = instance;
    for (const event of events) {
        if (!current()) return;
        try {
            await discordMessages.sendActivityNotificationMessage(dm, guildId, serverId, event.text,
                event.color, event.steamId, event.everyone, event.trackerLabel, current);
        } catch (error) {
            log.warn(`Could not deliver team activity: ${error}`, { guildId, serverId });
        }
        if (!current()) return;
        if (event.gameText) instance.inGameTeamChatQueueMessage(event.gameText);
        if (event.connection) instance.updateConnections(event.steamId, event.text);
        if (event.death) instance.updateDeaths(event.steamId, event.death.name, event.death.position);
        log.info(event.text, { guildId, serverId });
    }
}
