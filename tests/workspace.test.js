'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const W=require('../src/workspace');
const state=n=>({data:{title:'示例',courses:[{id:'A',name:'课'}]},form:{target:String(n)},plans:[],current:0});
const term='大一上';
function storage() {
  const map=new Map();
  return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
}

test('草稿使用独立快照，去重并保留最近 20 次撤销',()=>{
  const s=state(0);
  let log=W.initial(s,term);
  assert.equal(W.append(log,s,term),log);
  s.data.courses[0].name='修改';
  assert.equal(log.entries[0].state.data.courses[0].name,'课');
  for(let n=1;n<=30;n++) log=W.append(log,state(n),term);
  assert.equal(log.at,20);
  assert.equal(log.entries.length,21);
  assert.equal(log.entries[0].state.form.target,'10');
  assert.equal(log.entries[20].label,'修改学分或偏好');
});

test('回退后编辑会截掉重做分支，切换记入学期也可撤销',()=>{
  let log=W.initial(state(20),term);
  log=W.append(log,state(21),term);
  log=W.append(log,state(22),term);
  log.at=1;
  log=W.append(log,state(21),'大一下');
  assert.deepEqual(log.entries.map(e=>e.state.form.target),['20','21','21']);
  assert.equal(log.entries[2].term,'大一下');
  assert.equal(log.at,2);
});

test('压缩历史时保留当前位置且不改动内存历史',()=>{
  let log=W.initial(state(0),term);
  for(let i=1;i<6;i++) log=W.append(log,state(i),term);
  for(let at=0;at<6;at++) {
    const trimmed=W.compact({...log,at},1);
    assert.equal(trimmed.at,0);
    assert.deepEqual(trimmed.entries,[log.entries[at]]);
    assert.equal(log.entries.length,6);
  }
});

test('旧页面无法覆盖或清除新草稿，写入失败保留原记录',()=>{
  const db=storage(),log=W.initial(state(22),term);
  const saved=W.write(db,null,log);
  assert.deepEqual(W.parse(saved),log);
  assert.throws(()=>W.write(db,null,null),/其他页面/);
  assert.throws(()=>W.write(db,null,log),/其他页面/);
  assert.throws(()=>W.write({...db,setItem(){throw Error('quota');}},saved,log),/quota/);
  assert.equal(db.getItem(W.key),saved);
  W.write(db,saved,null);
  assert.equal(W.parse(db.getItem(W.key)),null);
});

test('空间不足时缩短持久化历史，保留当前草稿',()=>{
  const db=storage(),store=db.setItem;
  let log=W.initial(state(20),term);
  for(let n=21;n<=25;n++) log=W.append(log,state(n),term);
  db.setItem=(k,v)=>{
    if(W.parse(v).entries.length>1) throw new DOMException('空间不足','QuotaExceededError');
    store(k,v);
  };
  const saved=W.parse(W.write(db,null,log));
  assert.equal(saved.entries.length,1);
  assert.equal(saved.entries[saved.at].state.form.target,'25');
  assert.equal(log.entries.length,6);
});

test('拒绝无效草稿下标、损坏的课程列表和未知学期',()=>{
  const log=W.initial(state(22),term);
  for(const bad of [{...log,at:-1},{...log,at:2},{...log,entries:[null]}])
    assert.throws(()=>W.parse(JSON.stringify(bad)),/草稿格式/);
  log.entries[0].term='其他';
  assert.throws(()=>W.parse(JSON.stringify(log)),/草稿格式/);
  log.entries[0].term=term;
  delete log.entries[0].state.data.courses;
  assert.throws(()=>W.parse(JSON.stringify(log)),/草稿格式/);
});

test('收藏按课号去重并允许同名课，分组、取消均与工作区独立',()=>{
  const db=storage(),course={id:'01',name:'英语'};
  W.favorite(db,course);
  W.favorite(db,{...course,id:'02'});
  W.favorite(db,course,'  下学期 ');
  assert.deepEqual(W.favorites(db),[{id:'01',group:'下学期'},{id:'02',group:'未分组'}]);
  assert.throws(()=>W.favorite(db,course,'字'.repeat(25)),/分组/);
  W.favorite(db,course,null);
  assert.deepEqual(W.favorites(db),[{id:'02',group:'未分组'}]);
  assert.equal(db.getItem(W.key),null);
});

test('收藏保留手动课程班次副本，不继承删除或固定班级状态，损坏数据不会被覆盖',()=>{
  const db=storage(),course={manual:true,id:'A',name:'自定义',sections:[{id:'1',slots:[],mooc:true}],fixedSection:'1',removed:true};
  W.favorite(db,course);
  course.sections.length=0;
  const saved=W.favorites(db)[0].manual;
  assert.equal(saved.sections.length,1);
  assert.equal(saved.fixedSection,undefined);
  assert.equal(saved.removed,undefined);
  db.setItem(W.favoriteKey,'[null]');
  assert.throws(()=>W.favorite(db,course,null),/收藏夹/);
  assert.equal(db.getItem(W.favoriteKey),'[null]');
});
