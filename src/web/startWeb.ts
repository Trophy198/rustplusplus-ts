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

import * as path from 'node:path';

import { config, discordManager as dm, guildInstanceManager as gim, localeManager as lm, log } from '../../index';
import { fetchSteamProfile } from '../api/steam';
import { TeamHistoryRecorder } from '../handlers/teamHistoryHandler';
import { notifyWebCodeLocked } from '../handlers/webNotices';
import { TeamHistoryStorage } from '../structures/teamHistoryStorage';
import { projectRoot } from '../utils/runtimePaths';
import { WebAuth } from './webAuth';
import { createWebServer } from './webServer';

export interface WebRuntime {
    teamHistory: TeamHistoryRecorder | null;    /* null when positions are not recorded */
    webAuth: WebAuth | null;                    /* null when the web pages are turned off */
}

/* Opens the position history and serves the team timeline, when enabled. The bot also runs without it. */
export function startWeb(): WebRuntime {
    if (!config.web.enabled) return { teamHistory: null, webAuth: null };

    try {
        const dataPath = path.join(projectRoot, 'data');
        const storage = new TeamHistoryStorage(dataPath);
        const teamHistory = new TeamHistoryRecorder(storage, config.teamHistory, message => log.warn(message));
        teamHistory.startPruning();

        const webAuth = new WebAuth(gim, dataPath, config.web.trustLoopback);
        const server = createWebServer({
            auth: webAuth, storage, log,
            fetchAvatar: async steamId => (await fetchSteamProfile(steamId))?.imageUrl ?? null,
            noCodeText: guildId => lm.getIntl(gim.getGuildInstance(guildId)?.generalSettings.language ?? null,
                'webLoginNoCode'),
            onCodeLocked: (guildId, record) => notifyWebCodeLocked(dm, guildId, record)
        });
        server.on('error', error => log.error(`[web] ${error}`));
        server.listen(config.web.port, () => log.info(`[web] Team timeline running on port ${config.web.port}.`));

        return { teamHistory: config.teamHistory.enabled ? teamHistory : null, webAuth };
    }
    catch (error) {
        log.error(`[web] Team timeline could not be started: ${error}`);
        return { teamHistory: null, webAuth: null };
    }
}
