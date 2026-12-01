export function* splitTeamMessage(text: string, limit: number) {
    if (limit < 2) return;
    for (let line of text.split(/\r\n|[\r\n]/)) {
        while (line.length > limit) {
            let end = limit;
            // The limit counts UTF-16 units. Keep an emoji's surrogate pair in the same message.
            if (/[\uD800-\uDBFF]/.test(line[end - 1])) end--;
            if (!/\s/.test(line[end])) {
                const boundary = line.slice(0, end).search(/\s\S*$/);
                if (boundary > 0) end = boundary + 1;
            }
            yield line.slice(0, end);
            line = line.slice(end);
        }
        if (line) yield line;
    }
}
