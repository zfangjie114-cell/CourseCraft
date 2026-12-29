'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../data/curriculum');
require('../data/policy');
require('../data/demo');
const S=require('../src/solver');
const Store=require('../src/saved-plans');
const H=require('../src/study-memory');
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

const course=(id,credits=2,status='已选',props={})=>({id,name:'名称'+id,category:'通识',credits,status,...props});
const record=(...rows)=>({rows});
const history=records=>H.commit(memory(),records,H.empty());

test('四年八学期独立写入，同一学期替换且仅保存一个方案',()=>{
  const db=memory();
  assert.deepEqual(H.terms,['大一上','大一下','大二上','大二下','大三上','大三下','大四上','大四下']);
  let v=H.empty();
  for(const t of H.terms) v=H.commit(db,{[t]:record(course(t))},v,t);
  const first=H.capture(state({current:1,week:6,weekend:true}));
  v=H.commit(db,{大一上:first},v,'大一上');
  const saved=H.read(db);
  assert.deepEqual(saved,v);
  assert.equal(Object.keys(saved.records).length,8);
  assert.equal(saved.active,'大一上');
  assert.equal(saved.records.大四下.rows[0].id,'大四下');
  const original=H.stateOf(saved.records.大一上);
  assert.equal(original.plans.length,1);
  assert.equal(original.week,6);
  assert.deepEqual(refs(restore(original).result.plans[0]),refs(initial.plans[1]));
  assert.throws(()=>H.commit(db,{大五上:first},saved),/学期/);
  assert.deepEqual(H.read(db),saved);
});

test('草稿、空课表和重复课号不能写入，零学分上机可以保存',()=>{
  assert.throws(()=>H.capture({...state(),draft:true}),/草稿/);
  assert.throws(()=>H.validate([]));
  assert.throws(()=>H.validate([course('A'),course('A')]),/重复/);
  assert.equal(H.sum(H.validate([course('A',0),course('B',1.25)])),1.25);
  assert.throws(()=>H.validate([course('A',-2)]),/学分/);
  assert.throws(()=>H.validate([course('A',2,'其他')]),/状态/);
});

test('按已通过、已选和未通过区分学分，跨学期及手动清单按课号去重',()=>{
  const data={...CourseDemo,completed:[course('M',2)]};
  const v=history({大一上:record(course('A'),course('F',4,'未通过'),course('M')),
    大一下:record(course('A',2,'已通过'),course('B',1,'已选',{category:'体育'})),
    大二上:record(course('B',1,'已选',{category:'体育'}))});
  const m=H.progress(data,initial.rules,v);
  assert.deepEqual(m.repeated.sort(),['A','B','M']);
  assert.equal(m.earned,4);
  assert.equal(m.planned,5);
  assert.deepEqual(m.rows.find(x=>x.label==='体育'),{label:'体育',need:4,from:0,add:1,left:3});
  assert.equal(m.rows[0].left,134);
  const trial=H.progress(data,initial.rules,v,{term:'大一下',rows:[course('X',3)]});
  assert.equal(trial.earned,2);
  assert.equal(trial.planned,8);
  assert.equal(H.totals(data,v).planned,5);
});

test('预估必修课与英语分级进度按状态更新，失败后恢复缺口',()=>{
  const data={...CourseDemo,englishPlacement:'B'},rules=CourseRules.parse(data,CoursePolicy);
  const required=CourseRules.reference(data).find(c=>rules.eventually.has(c.id));
  const eng=(id,level,status)=>course(id,2,status,{category:'大学英语',englishLevel:level});
  const v=history({大一上:record(required,eng('E1','B','已通过')),大一下:record(eng('E2','B','已选')),
    大二上:record(eng('E3','C','已选'),eng('E4','A','已通过'))});
  const m=H.progress(data,rules,v);
  assert.equal(m.remaining.includes(required.id),false);
  assert.equal(m.english.earned,2);
  assert.deepEqual(m.rows.find(x=>x.label==='大学英语'),{label:'大学英语',need:6,from:2,add:4,left:0});
  v.records.大一上.rows[0].status='未通过';
  assert.ok(H.progress(data,rules,v).remaining.includes(required.id));
});

test('修改状态保留原教学班，改动课程后不恢复旧班次，删除最后一个学期清除活动引用',()=>{
  const db=memory();
  let v=H.commit(db,{大一上:H.capture(state())},H.empty(),'大一上');
  const first=v.records.大一上;
  const passed=H.edit(first,first.rows.map(x=>({...x,status:'已通过'})));
  assert.ok(passed.workspace);
  assert.equal(H.capture(state(),passed.rows).rows[0].status,'已通过');
  const changed=H.edit(first,passed.rows.slice(1));
  assert.throws(()=>H.stateOf(changed),/原始候选/);
  v=H.commit(db,{大一上:changed},v);
  assert.equal(v.records.大一上.profile.track,CourseDemo.track);
  assert.equal(H.totals(CourseDemo,v).earned,H.sum(changed.rows));
  assert.deepEqual(H.commit(db,{大一上:null},v),H.empty());
});

test('新学期只继承此前已通过的记录，改变过去的修读状态会调整先修数据',()=>{
  const manual={...CourseDemo,completed:[course('M',3)]};
  const v=history({大一上:record(course('A',2,'已通过'),course('B')),大一下:record(course('C',2,'未通过')),
    大二上:record(course('D',4,'已通过')),大四下:record(course('E',2,'已通过'))});
  const next=H.newSemester('大二上',manual,v);
  assert.equal(next.term,'2027秋');
  assert.equal(H.newSemester('大四下',manual,v).term,'2030春');
  assert.equal(H.suggest(next),'大二上');
  assert.deepEqual(next.completed.map(c=>c.id),['M','A']);
  assert.ok(S.solve(next,CoursePolicy).rules);
  assert.equal(H.planningData(next,v),next);
  v.records.大一上.rows[0].status='未通过';
  assert.deepEqual(H.planningData(next,v).completed.map(c=>c.id),['M']);
  assert.equal(H.totals(next,v).earned,9);
  assert.throws(()=>CourseRules.validate({...CourseDemo,courses:[]}),/候选/);
});

test('读取课表 CSV 的表头、引号、周次和汇总行，制表符导入可从课程库补齐',()=>{
  const csv='\ufeff课号,课程,类别,学分,班号,教师,教室,上课节次与周次,考试,数据来源,核对状态\r\n'+
    'X1,"课程,含逗号",大学英语 · B 级,2,01,"师""甲",教一,"周一 1–2 节（单周） 08:00–09:50、周三 3–4 节 10:10–12:00 · 第 1-16 周",待定,手动录入,时段待核\r\n'+
    ',总学分,,2';
  const {rows}=H.parseImport(csv,'化学');
  assert.equal(rows.length,1);
  const [r]=rows;
  assert.equal(r.name,'课程,含逗号');assert.equal(r.englishLevel,'B');
  assert.equal(r.status,'已选');assert.equal(r.section.teacher,'师"甲');
  assert.deepEqual(r.section.slots,[[1,1,2],[3,3,4]]);
  assert.deepEqual(r.section.parity,['单','']);
  assert.equal(r.section.weeks,'1-16');
  const [entry]=H.parseImport('课程号\t状态\n1034310\t已通过','化学').rows;
  assert.equal(entry.id,'01034310');assert.equal(entry.status,'已通过');assert.ok(entry.credits>0);
  assert.throws(()=>H.parseImport('课号,课程,学分\nA,测试,abc'),/第 2 行/);
  assert.throws(()=>H.parseImport('课号,课程,学分\nA,"测试,3'),/未闭合/);
});

test('历史课表允许无时段、相同时间交替上课，不允许相同周次冲突',()=>{
  const c=(id,when,weeks)=>course(id,1,'已选',{section:H.timing(when,weeks)});
  assert.equal(H.validate([course('A'),c('B','周日 1–2 节（双周）'),c('C','7:1-2单')]).length,3);
  assert.equal(H.validate([c('B','1:1-2','1-8'),c('C','1:1-2','9-16')]).length,2);
  assert.equal(H.validate([c('B','周一 1–2 节 08:00–09:50 · 第 6至14 周'),c('C','周一 1–2 节 · 第 15 ~ 16 周')]).length,2);
  assert.equal(H.timing('周一 1–2 节 · 第 6 周').weeks,'6');
  assert.throws(()=>H.validate([c('B','2:1-2','1-9'),c('C','2:1-2','9-16')]),/冲突/);
});

test('旧版排课备份、单学期及整份 JSON 都能往返，错误文件不替换已有学期',()=>{
  const file=JSON.stringify(Store.make(state(),'排课备份'));
  const r=H.parseImport(file);
  assert.deepEqual(r,H.capture(state()));
  const term=JSON.stringify({format:'CourseCraft.term/1',term:'大一上',record:r});
  assert.deepEqual(H.parseImport(term).rows,r.rows);
  const v=history({大一上:r,大三上:record(course('A'))});
  assert.deepEqual(H.parseImport(JSON.stringify(v)).vault,v);
  assert.throws(()=>H.parseImport(JSON.stringify(CourseDemo)),/候选/);
  const invalid=structuredClone(v);
  invalid.records.大一上.rows[0].credits=0.99;
  assert.throws(()=>H.parseImport(JSON.stringify(invalid)),/不一致/);
  assert.throws(()=>H.parseImport(JSON.stringify({...v,active:'大四下'})),/当前学期/);
});

test('并发修改、空间不足及批量写入中途校验出错均保留已有内容',()=>{
  const db=memory(),a=record(course('A')),b=record(course('B'));
  const initial=H.commit(db,{大一上:a},H.empty());
  const latest=H.commit(db,{大一上:b},initial);
  assert.throws(()=>H.commit(db,{大一上:a},initial),/其他页面/);
  assert.throws(()=>H.commit(db,{大一下:a,大二上:record(course('A'),course('A'))},latest),/重复/);
  assert.deepEqual(H.read(db),latest);
  const full={...db,setItem(){throw Error('空间不足');}};
  assert.throws(()=>H.commit(full,{大一下:a},latest),/空间不足/);
  assert.deepEqual(H.read(db),latest);
  db.setItem(H.key,'{bad');
  assert.throws(()=>H.commit(db,{大一上:a},latest),/读取失败/);
  assert.equal(db.getItem(H.key),'{bad');
});
test('切换方向后，往期已修课按新方向归类，手动指定的类别保留',()=>{
  const R=require('../src/rules'),C=require('../src/catalog');
  const ai='化学（人工智能方向）',ids=['04834040','04711036'];
  const taken=(track,category)=>{
    const rows=ids.map(id=>{
      const c=C.byId.get(id);
      return {id,name:c.name,credits:c.credits,category:category||C.category(c,track),status:'已通过'};
    });
    return {rows,profile:{track,completed:[]}};
  };
  const plan=(vault,track)=>H.planningData({...H.newSemester('大三上',{track:'化学',completed:[]},vault),track},vault);
  const core=(vault,track)=>{
    const d=plan(vault,track);
    return H.progress(d,R.parse(d,CoursePolicy),vault).rows.find(r=>r.label==='专业核心').from;
  };
  // 在化学方向修过，转入人工智能方向后计入专业核心，不报类别不符。
  const before=history({大二下:taken('化学')});
  assert.deepEqual(before.records.大二下.rows.map(r=>r.category),['待认定','待认定']);
  assert.equal(core(before,'化学'),0);
  assert.equal(core(before,ai),6);
  // 在人工智能方向修过，转回化学后不再计入专业核心。
  const after=history({大二下:taken(ai)});
  assert.equal(core(after,ai),6);
  assert.equal(core(after,'化学'),0);
  assert.equal(core(after,ai),6);
  const manual=history({大二下:taken('化学','专业选修')});
  assert.ok(plan(manual,'化学').completed.every(c=>c.category==='专业选修'));
});

test('导入时自动认定的类别可随方向变更，显式填写和旧记录不被猜测改写',()=>{
  const ai='化学（人工智能方向）';
  const imported=H.parseImport('课号,类别,状态\n04834040,,已通过\n04711036,专业选修,已通过',ai);
  const vault=history({大二上:imported});
  const categories=track=>H.totals({track,completed:[]},vault).passed.map(c=>c.category);
  assert.deepEqual(categories('化学'),['待认定','专业选修']);
  assert.deepEqual(categories(''),['专业核心','专业选修']);
  assert.deepEqual(categories(ai),['专业核心','专业核心']);
  assert.deepEqual(categories('化学'),['待认定','专业选修']);
  const legacy=structuredClone(vault);
  delete legacy.records.大二上.rows[0].categoryTrack;
  assert.equal(H.totals({track:'化学',completed:[]},legacy).passed[0].category,'专业核心');
});

test('起止周列、时段内周次与课表导出格式共用周次校验',()=>{
  const T=require('../src/timetable');
  assert.deepEqual(H.timing('周一第1-2节单周').parity,['单']);
  for(const sep of ['-','–','—','至','~']) {
    const weeks='6 '+sep+' 14';
    const [r]=H.csv('课号,课程,学分,上课时间,起止周\nX,测试,2,周一 1–2 节,'+weeks);
    assert.deepEqual(T.range(r.section),[6,14]);
    const parsed=H.timing(T.format(r.section));
    assert.deepEqual(T.range(parsed),[6,14]);
    assert.deepEqual(parsed.slots,[[1,1,2]]);
  }
  for(const s of ['0–3','16 ~ 14','1—25']) assert.throws(()=>H.timing('1:1-2 · 第 '+s+' 周'),/起止周/);
});
