const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { importItems } = require('../scripts/process_items.js');

function setup(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rust-items-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const bundle = path.join(dir, 'items');
    fs.mkdirSync(bundle);
    const output = path.join(dir, 'catalog.json');
    const old = {};
    for (let i = 1; i <= 10; i++) old[i] = { name: 'Old ' + i, shortname: 'old' + i, description: null };
    fs.writeFileSync(output, JSON.stringify(old));
    const item = i => ({ itemid: i, Name: 'Item ' + i, Description: null, shortname: 'item' + i,
        stackable: 2, condition: { enabled: false, max: 0 } });
    for (let i = 1; i <= 9; i++) fs.writeFileSync(path.join(bundle, i + '.json'), JSON.stringify(item(i)));
    return { bundle, output, item, old };
}

test('import validates official metadata, retains retired IDs and is byte stable on repeat', t => {
    const { bundle, output, item, old } = setup(t);
    const next = { ...item(-20), condition: { enabled: true, max: 250 } };
    fs.writeFileSync(path.join(bundle, 'new.json'), JSON.stringify(next));
    assert.deepEqual(importItems(bundle, output, true), { scanned: 10, added: 1, updated: 9, retained: 1 });
    assert.deepEqual(JSON.parse(fs.readFileSync(output)), old);
    importItems(bundle, output);
    const written = fs.readFileSync(output, 'utf8');
    assert.equal(JSON.parse(written)['-20'].maxCondition, 250);
    assert.deepEqual(JSON.parse(written)['10'], old['10']);
    assert.deepEqual(importItems(bundle, output), { scanned: 10, added: 0, updated: 0, retained: 1 });
    assert.equal(fs.readFileSync(output, 'utf8'), written);
});

test('malformed, duplicate and partial input leave the complete catalog intact', t => {
    const { bundle, output, item } = setup(t);
    const before = fs.readFileSync(output, 'utf8');
    const bad = path.join(bundle, 'extra.json');
    for (const row of [item(1), { ...item(11), shortname: 'item2' }, { ...item(11), stackable: -1 }]) {
        fs.writeFileSync(bad, JSON.stringify(row));
        assert.throws(() => importItems(bundle, output), /Invalid|Duplicate/);
        assert.equal(fs.readFileSync(output, 'utf8'), before);
    }
    fs.unlinkSync(bad);
    fs.unlinkSync(path.join(bundle, '2.json'));
    assert.throws(() => importItems(bundle, output), /Incomplete/);
    assert.equal(fs.readFileSync(output, 'utf8'), before);
});
