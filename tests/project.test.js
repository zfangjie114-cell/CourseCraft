'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../data/policy');
require('../data/curriculum');
// 固定的合成测试数据只用于算法对照，不在界面提供。
const {CourseDemo,SophomoreDemo}=require('./fixtures/synthetic.json');
const R=require('../src/rules');
const {solve,metrics}=require('../src/solver');
const {extract}=require('../scripts/fetch-rules');
const defaults={min:20,max:25,target:22};
const run=(opts={},d=CourseDemo)=>solve(d,CoursePolicy,{...defaults,...opts});
const exact=n=>({min:n,max:n,target:n});

test('两份选课规定一致才采纳，不能误取审批上限、辅修或学业预警',()=>{
  const a='<p>主修专业每学期选课量为14－25学分。审批后30学分。学业预警18学分。</p>'+
    '不允许选择上课时间或考试时间冲突的课程。已及格的课程不得申请重修。';
  const b='每学期主修专业选课一般不低于14学分，不超过<b>25</b>学分；双专业30学分。'+
    '体育课为全校公共必修课程，须修满4学分。每学期只能选修一门体育课程。';
  const r=extract([a,b]);
  assert.deepEqual([r.min,r.max,r.maxPE,r.graduationPE],[14,25,1,4]);
  assert.throws(()=>extract([a,b.replace('25','24')]),/人工核对/);
  assert.throws(()=>extract(['登录后查看',b]));
});
test('2026 版五个方向的总学分、方向课和信息科学要求',()=>{
  assert.equal(ChemPlan.edition,2026);
  const expected=[[33,18,15,0],[39,15,12,0],[33,18,15,9],[33,18,15,8],[33,18,15,4]];
  assert.equal(Object.keys(ChemPlan.tracks).length,expected.length);
  for(const [i,track] of Object.keys(ChemPlan.tracks).entries()) {
    const d={...CourseDemo,track},r=R.parse(d,CoursePolicy);
    const groups=['专业核心','专业选修','自主选修'].map(k=>r.graduation.get(k)/100);
    assert.equal(r.total,13900);
    assert.equal(r.graduation.get('信息科学'),600);
    assert.equal(r.graduation.get('思政选择性必修'),200);
    assert.deepEqual([...groups,ChemPlan.tracks[track].required.reduce((n,c)=>n+c.credits,0)],expected[i]);
    assert.equal(r.eventually.has('04834040'),i===1);
    assert.equal(r.eventually.has('04711036'),i===1);
  }
});
test('学分精度、校规边界、范围不合法',()=>{
  assert.equal(R.units(1.25),125);
  for (const v of [NaN,Infinity,-2,1.001,'',null]) assert.throws(()=>R.units(v));
  for (const n of [13.99,25.01]) assert.throws(()=>run(exact(n)),/14–25/);
  for (const n of [14,25]) assert.doesNotThrow(()=>run(exact(n)));
  assert.throws(()=>run({target:26}),/目标/);
  assert.throws(()=>run({min:22,max:18}),/下限/);
  const lower={plan:'本学期学分：14-18\n本学期必修课程：C1',completed:[],
    courses:[{id:'C1',name:'测试课',category:'通识',credits:16,sections:[{id:'1',slots:[[1,1,2]]}]}]};
  const lowRes=solve(lower,CoursePolicy);
  assert.equal(lowRes.plans.length,1);
  assert.equal(lowRes.plans[0].credits,16);
});
test('精确学分不足时不放宽限制，含小数学分也可解',()=>{
  assert.equal(run(exact(19.5)).plans.length,0);
  const d=structuredClone(CourseDemo);
  d.courses.find(c=>c.id==='GE101').credits=2.5;
  const result=run(exact(19.5),d);
  assert.equal(result.plans[0].credits,19.5);
});
test('课时位图与统计覆盖第 84 位，周五和第 10 节边界',()=>{
  assert.equal(R.mask([[7,12,12]]),1n<<83n);
  assert.throws(()=>R.mask([[1,1,3],[1,3,4]]),/重叠/);
  assert.throws(()=>R.mask([[2,8,5]]));
  assert.deepEqual(metrics(R.mask([[1,1,2],[1,5,6],[5,9,9],[7,10,11]])),
    {early:1,late:1,friday:1,gaps:2,days:3});
});
test('考试基于真实时间区间比较，首尾相接和不同日期不冲突',()=>{
  const e=R.examRange('2027-01-01 09:00-11:00');
  assert.ok(R.clashes(e,R.examRange('2027-01-01 10:59-12:00')));
  assert.ok(!R.clashes(e,R.examRange('2027-01-01 11:00-12:00')));
  assert.ok(!R.clashes(e,R.examRange('2027-01-02 10:00-11:00')));
  assert.throws(()=>R.examRange('2027-02-29 10:00-11:00'));
  const x=run({lock:['GE103']});
  assert.equal(x.plans.length,0);
  assert.match(x.issues.join(''),/考试冲突/);
});
test('零学分上机仍占时间，理论课不能漏排对应上机',()=>{
  const d=structuredClone(CourseDemo);
  d.plan=d.plan.replace('、计算概论（B）上机','');
  assert.ok(run({},d).plans[0].items.some(x=>x.course.id==='04831650' && x.course.credits===0));
  const x=run({busy:[[4,5,6],[4,10,11]]},d);
  assert.equal(x.plans.length,0);
  assert.match(x.issues.join(''),/禁排/);
  d.courses=d.courses.filter(c=>c.id!=='04831650');
  assert.equal(run({},d).plans.length,0);
});
test('已修、未满足先修、体育课上限和个人排除',()=>{
  for(const id of ['01034310','01035021']) assert.equal(run({lock:[id]},SophomoreDemo).plans.length,0);
  assert.equal(run({lock:['PE101','PE102']}).plans.length,0);
  assert.equal(run({exclude:['01034310']}).plans.length,0);
  const x=run({lock:['PE102'],exclude:['PE101']});
  assert.ok(x.plans.length);
  for(const p of x.plans) {
    assert.ok(p.items.some(i=>i.course.id==='PE102'));
    assert.ok(!p.items.some(i=>i.course.id==='PE101'));
  }
  const en={plan:'本学期必修课程：E1',completed:[],courses:[
    {id:'E1',name:'英语零学分',category:'大学英语',credits:0,sections:[{id:'1',slots:[[1,1,2]]}]},
    {id:'E2',name:'英语二学分',category:'大学英语',credits:2,sections:[{id:'1',slots:[[2,1,2]]}]},
    {id:'C1',name:'主课',category:'通识',credits:14,sections:[{id:'1',slots:[[3,1,2]]}]}]};
  const enRes=solve(en,CoursePolicy,{min:14,max:20,target:16});
  assert.ok(enRes.plans.length);
  assert.ok(enRes.plans.every(p=>p.items.filter(i=>i.course.category==='大学英语').length<=1));
  const enClash=solve(en,CoursePolicy,{min:14,max:20,target:16,lock:['E2']});
  assert.equal(enClash.plans.length,0);
  assert.match(enClash.issues.join(''),/大学英语超过每学期上限/);
});
test('拒绝无效培养方案、错误课号、重复课程、改写官方学分',()=>{
  for(const plan of ['毕业大概139','本学期必修课程：不存在','每学期学分：26–27','本学期未知类别至少1学分'])
    assert.throws(()=>run({},{...CourseDemo,plan}));
  const d=structuredClone(CourseDemo);
  d.courses.push(d.courses[0]);
  assert.throws(()=>run({},d),/重复/);
  d.courses.pop(); d.courses[0].credits=6;
  assert.throws(()=>run({},d),/2026/);
});
test('本学期目标不抵扣往年学分，毕业门槛不会直接压到大一',()=>{
  const x=run();
  assert.equal(x.plans[0].progress.rows[0].left,117);
  assert.equal(run({finalTerm:true}).plans.length,0);
  const y=run({},SophomoreDemo);
  assert.ok(y.plans[0].items.some(x=>x.course.category==='体育'));
  assert.equal(y.plans[0].progress.rows.find(x=>x.label==='体育').left,2);
});
test('搜索截断与无解分开报告',()=>{
  const x=run({budget:2});
  assert.ok(x.stats.limited);
  assert.equal(x.issues.length,0);
});
test('时间偏好改变排序，禁排约束始终优先',()=>{
  const d={plan:'本学期必修课程：A',completed:[],courses:[
    {id:'A',name:'必选',category:'其他',credits:14,sections:[{id:'早',slots:[[1,1,2]]},{id:'晚',slots:[[1,10,11]]}]}]};
  const top=opts=>run({...exact(14),...opts},d).plans[0].items[0].section.id;
  assert.equal(top({}),'晚');
  assert.equal(top({weights:{early:0}}),'早');
  assert.equal(top({busy:[[1,10,10]]}),'早');
});

// 独立基线。只对合成测试样例，明确枚举前七门必选、后八门可选的笛卡尔积。
// 到叶节点后才检查时间和学分，不复用正式求解器的位图、解析、计分或剪枝。
test('与独立穷举核对可行数及前三名扣分',()=>{
  const courses=CourseDemo.courses, chosen=[], best=[];
  let feasible=0, leaves=0;
  function inspect() {
    leaves++;
    let credit=0,pe=0,ge=0;
    for (const {c} of chosen) {
      credit+=c.credits;
      if (c.category==='体育') pe++;
      if (c.category==='通识') ge+=c.credits;
      if (c.id==='GE103') return; // 其唯一考试与必修普通化学重叠
    }
    if (credit<20 || credit>25 || pe!==1 || ge<2) return;
    const week=Array.from({length:6},()=>[]);
    for (const {s} of chosen) for (const [d,a,b] of s.slots) for(let i=a;i<=b;i++){
      if (week[d].includes(i)) return;
      week[d].push(i);
    }
    feasible++;
    let cost=Math.abs(credit-22)*8;
    for (const [day,row] of week.entries()) if (row.length) {
      if (row.includes(1)) cost+=10;
      if (Math.max(...row)>=10) cost+=4;
      if (day===5 && Math.max(...row)>=5) cost+=5;
      cost+=Math.max(...row)-Math.min(...row)+1-row.length;
    }
    best.push(cost);best.sort((a,b)=>a-b);if(best.length>3) best.pop();
  }
  function enumerate(i) {
    if(i===courses.length) return inspect();
    const c=courses[i];
    if(i>=7) enumerate(i+1);
    for (const s of c.sections) {chosen.push({c,s});enumerate(i+1);chosen.pop();}
  }
  enumerate(0);
  const x=run();
  console.log({leaves,feasible,best,nodes:x.stats.nodes});
  assert.equal(x.stats.limited,false);
  assert.equal(x.stats.feasible,feasible);
  assert.deepEqual(x.plans.map(p=>p.score),best);
});
