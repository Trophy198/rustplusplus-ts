import { AttachmentBuilder, escapeMarkdown, type InteractionEditReplyOptions } from 'discord.js';
import { localeManager as lm } from '../../index';
import type { GuildInstance, Tracker, ServerInfo } from '../managers/guildInstanceManager';
import type { TrackerHistoryRow } from '../structures/trackerHistory';
import { secondsToFullScale } from '../utils/timer';

function utc(at: number) {
    return new Date(at * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

export function trackerHistoryReply(guild: GuildInstance, tracker: Tracker): InteractionEditReplyOptions {
    const bm = tracker.battlemetricsId || guild.serverInfoMap[tracker.serverId]?.battlemetricsId;
    const rows = tracker.history?.filter(row => row.server === (row.source === 'rust' ? tracker.serverId : bm));
    if (!rows?.length) return { content: lm.getIntl(guild.generalSettings.language, 'trackerHistoryEmpty'),
        allowedMentions: { parse: [] } };
    return historyDetails(guild, tracker.name, rows);
}

export function serverHistoryReply(guild: GuildInstance, server: ServerInfo, id: string | null, name: string | null):
    InteractionEditReplyOptions {
    const t = (key: string) => lm.getIntl(guild.generalSettings.language, key);
    const allowedMentions = { parse: [] };
    const scope = server.rosterHistory;
    if (!scope || scope.server !== server.battlemetricsId || !scope.history.length) {
        return { content: t('players_historyEmpty'), allowedMentions };
    }
    const normalize = (s: string) => s.normalize('NFKC').toLowerCase();
    const query = normalize(name?.trim() ?? '');
    const matches = (s: string) => normalize(s).includes(query);
    const rows = scope.history.filter(row => (!id || row.id === id) && (!query || matches(row.name) ||
        row.events.some(e => e.kind === 'rename' && (matches(e.from) || matches(e.to)))));
    if (!rows.length) return { content: t('players_noMatch'), allowedMentions };
    if (rows.length === 1) return historyDetails(guild, server.name, rows);
    rows.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
    const lines = rows.slice(0, 10).map(row => escapeMarkdown(row.name.slice(0, 64)) + ' · #' + row.id);
    if (rows.length > lines.length) lines.push('… +' + (rows.length - lines.length));
    return { content: [t('players_historySelect'), ...lines].join('\n'), allowedMentions };
}

function historyDetails(guild: GuildInstance, name: string, rows: TrackerHistoryRow[]): InteractionEditReplyOptions {
    const t = (key: string) => lm.getIntl(guild.generalSettings.language, key);
    const allowedMentions = { parse: [] };
    const title = name.replace(/[\p{C}\s]+/gu, ' ').trim();
    const render = (label: (s: string) => string) => {
        const lines = [label(title) + ' · ' + t('trackerHistory') + ' (UTC)'];
        for (const row of rows) {
            const team = row.source === 'rust';
            const source = team ? 'Rust+ · Steam ' + row.id : 'BattleMetrics #' + row.server + ' · #' + row.id;
            lines.push('', label(row.name) + ' · ' + source,
                t('trackerHistoryTime') + ' · ' + secondsToFullScale(row.onlineSeconds));
            if (row.lastOnlineAt !== null) lines.push(t('trackerHistorySeen') + ' · ' + utc(row.lastOnlineAt));
            for (const event of [...row.events].reverse()) {
                const text = event.kind === 'rename' ? label(event.from) + ' → ' + label(event.to) :
                    event.kind === 'up' ? t(team ? 'trackerHistoryUp' : 'trackerHistoryListed') :
                        t(team ? 'trackerHistoryDown' : 'trackerHistoryUnlisted');
                lines.push(utc(event.at) + ' · ' + text);
            }
        }
        return lines.join('\n');
    };
    const content = render(escapeMarkdown);
    if (content.length <= 2000) return { content, allowedMentions };
    const file = new AttachmentBuilder(Buffer.from(render(s => s), 'utf8'), { name: 'tracker-history.txt' });
    return { content: t('trackerHistoryFile'), files: [file], allowedMentions };
}
