const assert = require('node:assert/strict');
const {planSegments,tileIntersection} = require('../segment.js');
assert.deepEqual(planSegments(200, [100,200], 300), [{start:0,end:200,forced:false}]);
const result=planSegments(1200,[350,700,1100,1200],500);
assert.equal(result.at(-1).end,1200);
assert.ok(result.every(v=>v.end>v.start&&v.end-v.start<=500));
assert.equal(result[0].end,350);
const forced=planSegments(900,[900],400);
assert.equal(forced[0].forced,true);
assert.equal(forced.reduce((s,v)=>s+v.end-v.start,0),900);
console.log('Segment planner tests passed');
// Nested candidate edges must not split a protected table/equation.
const protectedPages=planSegments(1200,[100,250,450,700,1000,1200],500,0.35,[{start:200,end:700}]);
assert.equal(protectedPages[0].end,200);
assert.equal(protectedPages[1].end,700);
assert.ok(protectedPages.every(p=>!p.forced));
const oversized=planSegments(1100,[100,500,700,1000,1100],400,0.35,[{start:100,end:1000}]);
assert.ok(oversized.some(p=>p.forced));
assert.equal(oversized.at(-1).end,1100);
// Verify gap-free coverage and tile composition across page boundaries.
for (let total=1;total<=3000;total+=37) {
  const pages=planSegments(total,[100,250,600,900,1700],400,0.35,[{start:180,end:580}]);
  let cursor=0;
  for (const p of pages) {
    assert.equal(p.start,cursor);assert.ok(p.end>p.start&&p.end-p.start<=400);
    let dest=0;
    for(let y=Math.floor(p.start/137)*137;y<p.end;y+=137){
      const part=tileIntersection(p,y,137);assert.equal(part.destinationY,dest);assert.ok(part.sourceY>=0&&part.sourceY+part.height<=137);dest+=part.height;
    }
    assert.equal(dest,p.end-p.start);cursor=p.end;
  }
  assert.equal(cursor,total);
}
assert.equal(tileIntersection({start:200,end:300},0,100),null);
assert.throws(()=>planSegments(10,[],0));
assert.throws(()=>planSegments(-1,[],100));
console.log('Protected boundaries and incremental tile coverage tests passed');
assert.deepEqual(planSegments(1200,[400,800,1200],1350,.35,[],[400,800]),[{start:0,end:400,forced:false},{start:400,end:800,forced:false},{start:800,end:1200,forced:false}]);
const semantic=planSegments(3000,[800,1400,2100,2600],1350,.35,[],[1400,2600]);
assert.ok(semantic.some(p=>p.end===1400));assert.ok(semantic.some(p=>p.end===2600));assert.ok(semantic.every(p=>p.end-p.start<=1350));
assert.equal(planSegments(900,[900],1350,.35,[{start:100,end:500}],[250]).length,1);
console.log('Semantic section boundary tests passed');
