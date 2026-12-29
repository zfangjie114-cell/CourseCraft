'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../data/curriculum');
require('../data/policy');
require('../data/demo');
const S=require('../src/solver');
const E=require('../src/plan-edit');
const W=require('../src/sections');
const T=require('../src/timetable');
const p=S.solve(CourseDemo,CoursePolicy).plans[0];
const start=(req={},opts={},data=CourseDemo,plan=p)=>E.start(data,plan,CoursePolicy,opts,req);
const slot=(day,period,week=0)=>({slot:{day,period,week}});
const byId=(plan,id)=>plan.items.find(x=>x.course.id===id);
const find=(e,id)=>e.list().find(x=>x.course.id===id);
const checkOthers=(before,after,drop)=>before.items.forEach(({course,section})=>{
  if(course.id!==drop) assert.deepEqual(byId(after,course.id)?.section,section);
});

test('空白格匹配覆盖该节的班次，选择第二节也能找到整堂课',()=>{
  const first=start(slot(1,5)),second=start(slot(1,6));
  assert.ok(first.list().length>1);
  for(const {course,section,credits,gaps} of first.list()) {
    assert.ok(section.slots.some(([d,a,b])=>d===1&&a<=5&&b>=5));
    assert.ok(!byId(p,course.id));
    assert.ok(credits<=25);
    assert.deepEqual(gaps,[]);
    assert.notEqual(course.category,'体育');
  }
  const row=find(second,'00432270');
  assert.deepEqual(row.section.slots,[[1,5,6]]);
  const before=JSON.stringify(CourseDemo);
  const {next,preferred}=second.prepare(row);
  assert.equal(preferred.credits,24);
  assert.equal(byId(preferred,row.course.id).course.fixedSection,row.section.id);
  checkOthers(p,preferred);
  assert.equal(JSON.stringify(CourseDemo),before);
  assert.notEqual(next,CourseDemo);
  assert.throws(()=>second.prepare({...row}),/不在可选列表/);
  assert.throws(()=>second.prepare(),/先选择/);
});

test('不在已占用或禁排的格子加课，严格执行精确学分与学分上限',()=>{
  assert.equal(start(slot(1,3)).list().length,0);
  assert.equal(start(slot(1,5),{busy:[[1,5,5]]}).list().length,0);
  const cap=start(slot(1,5),{min:'22',max:'22',target:'22'});
  assert.equal(find(cap,'00432270'),undefined);
  assert.ok(cap.list().every(x=>x.credits===22));
  const narrow=start(slot(1,5),{min:20,max:23,target:22});
  assert.ok(narrow.list().every(x=>x.credits<=23));
  assert.throws(()=>start({}, {min:20,max:26,target:22}),/学分必须/);
});

test('改选时先释放原时段，指定新班次，保留其余课，重新排课不选回旧课',()=>{
  const id='02031540',e=start({drop:id},{lock:[id]});
  assert.ok(e.list().some(x=>x.overlap&&!x.gaps.length));
  assert.ok(e.list().every(x=>x.course.id!==id));
  const row=find(e,'00432265');
  const {next,preferred,lock}=e.prepare(row);
  assert.equal(preferred.credits,22);
  assert.equal(preferred.gapsPending,undefined);
  assert.ok(!lock.has(id));
  assert.equal(byId(preferred,id),undefined);
  checkOthers(p,preferred,id);
  const restored=JSON.parse(JSON.stringify(next));
  assert.equal(restored.courses.find(c=>c.id===id).removed,true);
  const result=S.solve(restored,CoursePolicy);
  assert.ok(result.plans.length);
  for(const plan of result.plans) {
    assert.equal(byId(plan,id),undefined);
    assert.equal(byId(plan,row.course.id).section.id,row.section.id);
  }
});

test('删除新加的课会清除固定，满足要求时直接得到可导出的方案，也可以重新加回',()=>{
  const id='00432270',e=start(slot(1,5));
  const added=e.prepare(find(e,id));
  const removed=start({drop:id},{},added.next,added.preferred).prepare();
  assert.equal(removed.preferred.credits,22);
  assert.ok(!removed.preferred.gapsPending);
  assert.equal(removed.next.courses.find(c=>c.id===id).fixedSection,undefined);
  checkOthers(p,removed.preferred);
  const again=start(slot(1,5),{},removed.next,removed.preferred);
  const back=again.prepare(find(again,id));
  assert.equal(back.preferred.credits,24);
  assert.ok(!byId(back.preferred,id).course.removed);
  assert.throws(()=>start({drop:'不存在'}),/不在当前方案/);
});

test('删除必修课后仅生成草稿，换班不能清掉缺项，补回后再验证整张课表',()=>{
  const drop='01034310';
  const {next,preferred}=start({drop}).prepare();
  assert.equal(preferred.credits,18);
  assert.match(preferred.gapsPending.join(' '),/缺少普通化学.*还差 2 学分/);
  assert.equal(S.solve(next,CoursePolicy).plans.length,0);
  const changed=W.prepare(next,preferred,'01034322','1',CoursePolicy);
  assert.deepEqual(changed.preferred.gapsPending,preferred.gapsPending);
  const fill=start({}, {},changed.next,changed.preferred);
  const back=fill.prepare(find(fill,drop));
  assert.equal(back.preferred.gapsPending,undefined);
  assert.equal(back.preferred.credits,22);
  assert.equal(byId(back.preferred,'01034322').section.id,'1');
});

test('删除体育课、连续删除通识课后，按分类逐项补足，不能只凑够总学分',()=>{
  const pe=start({drop:'04130050'}).prepare();
  assert.deepEqual(pe.preferred.gapsPending,['体育还差 1 学分']);
  const ge=start({drop:'02031540'},{},pe.next,pe.preferred).prepare();
  assert.equal(ge.preferred.credits,19);
  assert.equal(ge.preferred.gapsPending.length,3);
  const options=start({}, {},ge.next,ge.preferred);
  const one=options.prepare(find(options,'00432265'));
  assert.deepEqual(one.preferred.gapsPending,['体育还差 1 学分']);
  const fill=start({}, {},one.next,one.preferred);
  const badminton=fill.list().find(x=>x.course.name==='羽毛球');
  assert.ok(badminton);
  const two=fill.prepare(badminton);
  assert.equal(two.preferred.credits,22);
  assert.equal(two.preferred.gapsPending,undefined);
});

test('删去零学分上机仍需补选，计算概论只接受与理论课同班的上机',()=>{
  const drop='04831650';
  const {next,preferred}=start({drop}).prepare();
  assert.equal(preferred.credits,22);
  assert.match(preferred.gapsPending.join(' '),/上机/);
  const e=start({}, {},next,preferred);
  const valid=e.list().filter(x=>!x.gaps.length);
  assert.deepEqual(valid.map(x=>[x.course.id,x.section.id]),[[drop,byId(p,'04831410').section.id]]);
  assert.equal(e.prepare(valid[0]).preferred.gapsPending,undefined);
});

function custom() {
  const c=(id,slots,extra={},credits=2)=>({id,name:'试验课'+id,category:'通识',credits,sections:[{id:'1',slots,...extra}]});
  const base=c('base',[[1,1,2],[2,5,6]],{parity:['','单'],weeks:'1-16',exam:'2027-01-08 09:00-11:00'},20);
  const data={plan:'本学期必修课程：base',term:'2026秋',completed:[],courses:[
    base,c('ok',[[2,5,6]],{parity:['双'],weeks:'2-12'}),
    c('another',[[2,5,6],[1,2,3]],{parity:['双','']}),
    c('exam',[[2,5,6]],{parity:['双'],exam:'2027-01-08 10:30-12:00'}),
    c('weekly',[[2,5,6]]),c('skip',[[2,5,6]],{parity:['双']}),
    {...c('needs',[[2,5,6]],{parity:['双']}),requires:['prerequisite']},
    c('busy',[[2,5,6],[7,1,1]],{parity:['双','']}),
    c('done',[[2,5,6]],{parity:['双']})
  ]};
  data.completed.push({id:'done',name:'试验课done',category:'通识',credits:2});
  const opts={currentOnly:true,busy:[[7,1,2]],exclude:['skip'],target:20};
  const plan=S.solve(data,CoursePolicy,opts).plans[0];
  assert.equal(plan.items.length,1);
  return {data,opts,plan};
}

test('逐周检查每一个上课时段、单双周、考试、先修、已修、排除及禁排',()=>{
  const {data,opts,plan}=custom();
  const rows=week=>start(slot(2,6,week),opts,data,plan).list().map(x=>x.course.id);
  assert.deepEqual(rows(1),[]);
  assert.deepEqual(rows(2),['ok']);
  assert.deepEqual(rows(14),[]);
  const e=start(slot(2,6,2),opts,data,plan);
  assert.equal(e.prepare(e.list()[0]).preferred.credits,22);
});

test('已录入当期教学班时，空档查询不会混入同课号的历史班次',()=>{
  const {data,opts,plan}=custom();
  const id='00432270';
  data.courses.push({id,name:'大气概论',credits:2,category:'通识',
    sections:[{id:'ZY',source:T.imported,slots:[[3,1,2]]}]});
  assert.equal(find(start(slot(1,5),{...opts,currentOnly:false},data,plan),id),undefined);
  const e=start(slot(3,1),opts,data,plan);
  assert.deepEqual(e.list().map(x=>x.section.id),['ZY']);
  assert.equal(e.prepare(e.list()[0]).preferred.credits,22);
});

test('不接受无效的删除标记或同时固定和删除同一课程的资料',()=>{
  const data=structuredClone(CourseDemo);
  data.courses[0].removed='false';
  assert.throws(()=>S.solve(data,CoursePolicy),/删除标记/);
  data.courses[0].removed=true;
  data.courses[0].fixedSection=data.courses[0].sections[0].id;
  assert.throws(()=>S.solve(data,CoursePolicy),/已删除/);
});

test('本学期已有零学分大学英语时，空档加课不再提供第二门大学英语',()=>{
  const d={plan:'本学期必修课程：E1、C1',completed:[],courses:[
    {id:'E1',name:'英语零学分',category:'大学英语',credits:0,sections:[{id:'1',slots:[[1,1,2]]}]},
    {id:'E2',name:'英语二学分',category:'大学英语',credits:2,sections:[{id:'1',slots:[[2,1,2]]}]},
    {id:'C1',name:'主课',category:'通识',credits:14,sections:[{id:'1',slots:[[3,1,2]]}]}]};
  const opts={min:14,max:20,target:16,currentOnly:true};
  // 先确保第二门课未选入，再验证空档列表，避免因它本来就在课表里而误通过。
  const plan=S.solve(d,CoursePolicy,{...opts,exclude:['E2']}).plans[0];
  assert.ok(byId(plan,'E1')&&!byId(plan,'E2'));
  assert.equal(find(start(slot(2,1),opts,d,plan),'E2'),undefined);
  assert.ok(find(start({...slot(2,1),drop:'E1'},opts,d,plan),'E2'));
});
