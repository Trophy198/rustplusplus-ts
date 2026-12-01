/*
    Copyright (C) 2022 Alexander Emanuelsson (alexemanuelol)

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

const fs = require('node:fs');
const path = require('node:path');

function importItems(directory, output, check = false) {
    const original = fs.readFileSync(output, 'utf8');
    const catalog = JSON.parse(original);
    const seen = new Set();
    const shortnames = new Set();
    let added = 0, updated = 0;
    for (const file of fs.readdirSync(directory).filter(f => f.endsWith('.json')).sort()) {
        const item = JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8').replace(/^\uFEFF/, ''));
        const { itemid, shortname, Name: name, Description: description, stackable, condition } = item;
        if (!Number.isInteger(itemid) || itemid < -2147483648 || itemid > 2147483647 ||
            typeof shortname !== 'string' || !shortname.trim() || typeof name !== 'string' || !name.trim() ||
            (description !== null && typeof description !== 'string') || !Number.isSafeInteger(stackable) ||
            stackable < 1 || typeof condition?.enabled !== 'boolean' ||
            (condition.enabled && (!Number.isFinite(condition.max) || condition.max < 0))) {
            throw new Error('Invalid item definition in ' + file);
        }
        if (seen.has(itemid) || shortnames.has(shortname)) throw new Error('Duplicate item in ' + file);
        seen.add(itemid);
        shortnames.add(shortname);
        const next = { shortname, name, description, stackable };
        if (condition.enabled) next.maxCondition = condition.max;
        if (!Object.hasOwn(catalog, itemid)) added++;
        else if (JSON.stringify(catalog[itemid]) !== JSON.stringify(next)) updated++;
        catalog[itemid] = next;
    }
    // Retired IDs can still appear in old inventories and in the bundled RustLabs tables.
    const priorCount = Object.keys(catalog).length - added;
    if (!seen.size || seen.size - added < priorCount * 0.9) {
        throw new Error('Incomplete Bundles/items directory. The existing catalog was preserved.');
    }
    if (!check && (added || updated)) {
        const temp = output + '.' + process.pid + '.tmp';
        try {
            fs.writeFileSync(temp, JSON.stringify(catalog, null, 4));
            fs.renameSync(temp, output);
        } finally {
            fs.rmSync(temp, { force: true });
        }
    }
    return { scanned: seen.size, added, updated, retained: priorCount - (seen.size - added) };
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const check = args.includes('--check');
    const paths = args.filter(arg => arg !== '--check');
    if (paths.length !== 1) throw new Error('Usage: node scripts/process_items.js <Rust/Bundles/items> [--check]');
    const result = importItems(paths[0], path.join(__dirname, '../src/staticFiles/items.json'), check);
    console.log(JSON.stringify(result));
    if (check && (result.added || result.updated)) process.exitCode = 1;
}

module.exports = { importItems };
