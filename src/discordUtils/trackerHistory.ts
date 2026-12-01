import { AttachmentBuilder, escapeMarkdown, type InteractionEditReplyOptions } from 'discord.js';
import { localeManager as lm } from '../../index';
import type { GuildInstance, Tracker } from '../managers/guildInstanceManager';
import { secondsToFullScale } from '../utils/timer';

function utc(at: number) {
    return new Date(at * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

export function trackerHistoryReply(guild: GuildInstance, tracker: Tracker): InteractionEditReplyOptions {
    const t = (key: string) => lm.getIntl(guild.generalSettings.language, key);
    const allowedMentions = { parse: [] };
    const bm = tracker.battlemetricsId || guild.serverInfoMap[tracker.serverId]?.battlemetricsId;
    const rows = tracker.history?.filter(row => row.server === (row.source === 'rust' ? tracker.serverId : bm));
    if (!rows?.length) return { content: t('trackerHistoryEmpty'), allowedMentions };
    const title = tracker.name.replace(/[\p{C}\s]+/gu, ' ').trim();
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
