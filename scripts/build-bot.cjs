const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const source = path.resolve(__dirname, '../src');
const output = path.resolve(__dirname, '../dist/src');

// Commands and events are discovered from disk. Remove outputs for deleted modules on rebuild.
fs.rmSync(output, { recursive: true, force: true });
execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', path.resolve(__dirname, '..')], {
    stdio: 'inherit'
});

fs.copyFileSync(path.join(__dirname, '.env.template'), path.join(output, '../scripts/.env.template'));

// Load only the selected target when serving a durability lookup on a small bot host.
const durabilityDir = path.join(output, 'staticFiles', 'durability');
fs.mkdirSync(durabilityDir, { recursive: true });
const durability = JSON.parse(fs.readFileSync(path.join(source, 'staticFiles', 'rustlabsDurabilityData.json'), 'utf8'));
for (const [group, targets] of Object.entries(durability)) {
    for (const [key, rows] of Object.entries(targets)) {
        const file = group + '-' + Buffer.from(key).toString('base64url') + '.json';
        fs.writeFileSync(path.join(durabilityDir, file), JSON.stringify(rows));
    }
}

for (const directory of ['languages', 'resources', 'staticFiles', 'web/public']) {
    fs.cpSync(path.join(source, directory), path.join(output, directory), { recursive: true });
}

for (const name of fs.readdirSync(path.join(source, 'templates'))) {
    if (name.endsWith('.json')) {
        fs.copyFileSync(path.join(source, 'templates', name), path.join(output, 'templates', name));
    }
}
