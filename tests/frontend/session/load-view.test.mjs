// What the bar and the rows say about the load of the machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sizeText, loadShort, loadRows, loadTitle, mainDisk, toneOf } from '../../../src/Remote/Pages/Sessions/load-view.js';

const W = { 'rs.js.ld.of': '{used} von {total}', 'rs.js.ld.disk': 'Platte', 'rs.js.ld.disk_long': 'Festplatte', 'rs.js.ld.cores': '{n} Kerne', 'rs.js.ld.core': '1 Kern', 'rs.js.ld.cpu_mean': 'CPU (letzte Minute)' };
const o = { t: (k, p = {}) => W[k].replace(/\{(\w+)\}/g, (_, x) => p[x]), num: (n, d = 0) => n.toFixed(d).replace('.', ',') };
const GB = 1024 ** 3;
const load = { cpu: 23, cores: 8, cpuMean: false, ram: { name: '', used: 11 * GB, total: 21 * GB, percent: 52 }, disks: [{ name: '/', used: 118 * GB, total: 147 * GB, percent: 80 }, { name: '/data', used: 1.5 * 1024 * GB, total: 3.6 * 1024 * GB, percent: 93 }] };

test('sizes in the unit of the whole', () => {
  assert.equal(sizeText(11 * GB, 21 * GB, o), '11 von 21 GB'); assert.equal(sizeText(1.2 * GB, 3.8 * GB, o), '1,2 von 3,8 GB');
  assert.equal(sizeText(1.5 * 1024 * GB, 3.6 * 1024 * GB, o), '1,5 von 3,6 TB'); assert.equal(sizeText(100 * 1024 ** 2, 512 * 1024 ** 2, o), '100 von 512 MB');
});
test('the bar: three numbers, only what is known; the disk is "/", else the fullest', () => {
  assert.deepEqual(loadShort(load, o.t).map((x) => `${x.label} ${x.percent}`), ['CPU 23', 'RAM 52', 'Platte 80']);
  assert.deepEqual(loadShort({ cpu: null, ram: null, disks: [] }, o.t), []); assert.deepEqual(loadShort(null, o.t), []);
  assert.equal(mainDisk([{ name: '/a', percent: 5 }, { name: '/b', percent: 60 }]).name, '/b');
  assert.deepEqual([10, 75, 90].map(toneOf), ['', 'amb', 'red']);
});
test('the rows: exact sizes, every disk by itself', () => {
  assert.deepEqual(loadRows(load, o).map((r) => `${r.label}: ${r.text}`), ['CPU: 8 Kerne · 23 %', 'RAM: 11 von 21 GB · 52 %', 'Festplatte /: 118 von 147 GB · 80 %', 'Festplatte /data: 1,5 von 3,6 TB · 93 %']);
  assert.equal(loadTitle({ cpu: 5, cores: 1, cpuMean: true, ram: null, disks: [load.disks[0]] }, o), 'CPU (letzte Minute): 1 Kern · 5 %\nFestplatte: 118 von 147 GB · 80 %');
});
