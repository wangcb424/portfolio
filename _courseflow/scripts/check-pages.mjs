import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
const dir=process.argv[2]||'courseflow';
const read=name=>readFileSync(join(dir,name),'utf8');
const paths=[...read('index.html').matchAll(/(?:href|src)="([^"]+)"/g)].map(m=>m[1]);
assert.ok(paths.length>=4);
for(const path of paths){
 assert.ok(path.startsWith('/portfolio/courseflow/'));
 assert.ok(statSync(join(dir,path.slice('/portfolio/courseflow/'.length))).isFile());
}
const app=read(paths.find(p=>p.endsWith('.js')).split('/courseflow/')[1]);
assert.match(app,/courseflow-public-query\.hkz4sxp6x5\.chatgpt\.site/);
assert.match(app,/Enable background alerts/);
assert.doesNotMatch(app,/VAPID_JWK|api\.courseflow\.test/);
assert.equal(JSON.parse(read('manifest.webmanifest')).scope,'./');
assert.match(read('sw.js'),/notificationclick/);
console.log('Pages links, API and push entry points verified.');
