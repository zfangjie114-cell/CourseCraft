'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../data/curriculum');
require('../data/policy');
require('../data/demo');
const S=require('../src/solver');
const Store=require('../src/saved-plans');
const Edit=require('../src/plan-edit');
const Switch=require('../src/sections');
const prefs={early:10,late:4,gaps:1,friday:5};
const form={min:'20',target:'22',max:'25',lock:[],exclude:[],busy:[],exact:false,
  currentOnly:false,finalTerm:false,early:true,late:true,gaps:true,friday:true};
const initial=S.solve(CourseDemo,CoursePolicy,Store.options(form,prefs));
const state=(changes={})=>Store.capture({data:CourseDemo,plans:initial.plans,form,
  current:0,week:0,weekend:false,...changes});
const restore=s=>Store.restore(s,CoursePolicy,prefs);
const refs=p=>p.items.map(x=>[x.course.id,x.section.id]);
const memory=()=>{
  const values=new Map();
  return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
};

test('学分不足时课程 JSON 也能还原锁定、排除、禁排和固定事务，兼容旧文件',()=>{
  const data={studyTerm:'大一下',plan:'本学期体育至少 0 学分',completed:[],
    activities:[{name:'组会',slots:[[5,3,4]]}],courses:CourseDemo.courses.slice(0,2)};
  const settings={lock:[data.courses[0].id],exclude:[data.courses[1].id],busy:[[3,5,6]]};
  const raw=JSON.parse(JSON.stringify(Store.candidates(data,settings)));
  const restored=Store.readCandidates(raw,CoursePolicy);
  assert.deepEqual(restored,{data:JSON.parse(JSON.stringify(data)),...settings});
  assert.equal(S.solve(restored.data,CoursePolicy,restored).plans.length,0);
  assert.deepEqual(Store.readCandidates(data,CoursePolicy),{data,lock:[],exclude:[],busy:[]});
  assert.equal(Store.candidates(data,form),data);
  assert.equal(data.candidateSettings,undefined);
  for(const invalid of [{lock:['未知']},{exclude:'错误'},{busy:[[8,1,2]]},{lock:settings.exclude,exclude:settings.exclude}])
    assert.throws(()=>Store.readCandidates({...data,candidateSettings:invalid},CoursePolicy));
});

test('备份往返保留当前方案、方案顺序、周次，恢复后绑定独立的课程对象',()=>{
  const saved=state({current:1,week:12,weekend:true});
  const file=JSON.stringify(Store.make(saved,'我的方案 B'));
  const loaded=restore(Store.fromFile(file).state);
  assert.equal(loaded.current,1);
  assert.equal(loaded.week,12);
  assert.equal(loaded.weekend,true);
  assert.deepEqual(loaded.result.plans.map(refs),initial.plans.map(refs));
  assert.equal(loaded.result.plans[1].score,initial.plans[1].score);
  const {course,section}=loaded.result.plans[1].items[0];
  assert.ok(loaded.data.courses.includes(course)&&course.sections.includes(section));
  assert.notEqual(loaded.data,saved.data);
  course.name='测试改动';
  assert.ok(!saved.data.courses.some(c=>c.name==='测试改动'));
});

test('手动换班后重新打开不会被更高分的自动排课方案替代',()=>{
  const edit=Switch.prepare(CourseDemo,initial.plans[0],'01034310','3',CoursePolicy,Store.options(form,prefs));
  const result=S.solve(edit.next,CoursePolicy);
  Switch.prioritize(result,edit.preferred);
  const s=state({data:edit.next,plans:result.plans});
  const loaded=restore(s);
  assert.deepEqual(loaded.result.plans.map(refs),s.plans);
  const x=loaded.result.plans[0].items.find(x=>x.course.id==='01034310');
  assert.equal(x.section.id,'3');
  assert.equal(x.course.fixedSection,'3');
});

test('锁定、排除、禁排与精确学分开关在保存后不丢失',()=>{
  const settings={...form,lock:['02031540'],exclude:['00432270'],busy:[[1,5,5]],exact:true,late:false,early:false};
  const opts=Store.options(settings,prefs);
  assert.equal(opts.min,'22');assert.equal(opts.max,'22');
  assert.deepEqual(opts.weights,{early:0,late:0,gaps:1,friday:5});
  const result=S.solve(CourseDemo,CoursePolicy,opts);
  const restored=restore(state({form:settings,plans:result.plans}));
  assert.deepEqual(restored.form,settings);
  assert.deepEqual(restored.result.plans.map(refs),result.plans.map(refs));
});

test('缺少必修的草稿可继续补选，草稿不能伪装成完整课表',()=>{
  const removed=Edit.start(CourseDemo,initial.plans[0],CoursePolicy,{},{drop:'01034310'}).prepare();
  const s=state({data:removed.next,draft:removed.preferred});
  const loaded=restore(s);
  assert.equal(loaded.draft.credits,18);
  assert.deepEqual(loaded.draft.gapsPending,removed.preferred.gapsPending);
  assert.deepEqual(refs(loaded.draft),refs(removed.preferred));
  const fill=Edit.start(loaded.data,loaded.draft,CoursePolicy);
  assert.equal(fill.prepare(fill.list().find(x=>x.course.id==='01034310')).preferred.credits,22);
  assert.throws(()=>restore({...s,draft:false}),/当前规则检查/);
});

test('损坏或冲突的备份不能覆盖有效状态，也不能跳过当前规则',()=>{
  const original=state();
  const bad=structuredClone(original);bad.plans[0][0][1]='不存在的班次';
  assert.throws(()=>restore(bad),/课号或班次/);
  const repeated=structuredClone(original);
  repeated.plans[0][1]=repeated.plans[0][0];
  assert.throws(()=>restore(repeated),/课号或班次/);
  assert.throws(()=>restore({...original,current:7}),/格式/);
  assert.throws(()=>restore({...original,form:{...form,busy:[[1,3,3]]}}),/规则检查/);
  assert.throws(()=>Store.fromFile(JSON.stringify(CourseDemo)),/格式/);
  assert.throws(()=>Store.fromFile('{'));
  assert.deepEqual(restore(original).result.plans.map(refs),original.plans);
});

test('重复保存去重，不同方案分开保留，支持改名、指定启动版本和删除',()=>{
  const storage=memory();
  const a=Store.save(storage,state(),'方案 A');
  assert.equal(Store.save(storage,state(),'相同方案').id,a.id);
  const b=Store.save(storage,state({current:1}),'方案 B');
  assert.equal(Store.read(storage).list.length,2);
  assert.equal(Store.read(storage).active,b.id);
  Store.update(storage,a.id,{name:'  第一版  '});
  Store.update(storage,a.id,{activate:true});
  assert.equal(Store.read(storage).active,a.id);
  assert.equal(Store.read(storage).list[1].name,'第一版');
  assert.throws(()=>Store.update(storage,a.id,{name:' '}),/名称/);
  Store.update(storage,a.id,{remove:true});
  assert.deepEqual(Store.read(storage),{active:null,list:[b]});
  assert.throws(()=>Store.update(storage,a.id,{activate:true}),/删除/);
});

test('空间不足或本地存储格式损坏时不覆盖旧记录',()=>{
  const storage=memory();
  Store.save(storage,state(),'完好版本');
  const old=storage.getItem(Store.key);
  const full={...storage,setItem:()=>{throw new Error('存储空间不足');}};
  assert.throws(()=>Store.save(full,state({current:1}),'新版本'),/空间不足/);
  assert.equal(storage.getItem(Store.key),old);
  storage.setItem(Store.key,'unexpected');
  assert.throws(()=>Store.save(storage,state(),'新版本'));
  assert.equal(storage.getItem(Store.key),'unexpected');
});
