import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBotanical, buildLamp } from '../src/models.ts';

for (const [name, build, regions] of [['lamp', buildLamp, [0,1,2,3,4,5]], ['botanical', buildBotanical, [0,6,7,8,9,10]]] as const) {
  test(`${name} has exact deterministic colored 3D surface data`, () => {
    const a = build(30000);
    const b = build(30000);
    assert.equal(a.count,30000);
    assert.equal(a.positions.length,90000);
    assert.equal(a.colors.length,90000);
    assert.deepEqual(a.positions,b.positions);
    assert.deepEqual(a.colors,b.colors);
    assert.deepEqual(a.seeds,b.seeds);
    assert.ok(a.positions.every(Number.isFinite));
    assert.ok(a.colors.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
    assert.ok(a.seeds.every(v=>v>=0&&v<1));
    assert.deepEqual([...new Set(a.regions)].sort((x,y)=>x-y),[...regions]);
    for (const region of regions) {
      const xyz = [[],[],[]] as number[][];
      for(let i=0;i<a.count;i++) if(a.regions[i]===region) for(let d=0;d<3;d++) xyz[d].push(a.positions[i*3+d]);
      for(const axis of xyz) assert.ok(Math.max(...axis)-Math.min(...axis)>.01,`region ${region} must have spatial depth`);
    }
  });
  test(`${name} rejects invalid counts`,()=>{
    assert.throws(()=>build(-1),RangeError);
    assert.throws(()=>build(1.5),RangeError);
    assert.throws(()=>build(Number.NaN),RangeError);
    assert.equal(build(0).count,0);
  });
}
