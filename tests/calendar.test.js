'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('../src/timetable');
const C=require('../src/calendar');
const opts={monday:'2026-12-28',weeks:4,now:0};
const item=(id,section,name='实验')=>({course:{id,name},section:{id:'01',...section}});
const basic=item('A',{slots:[[1,1,2],[7,10,12]],parity:['单','双'],weeks:'1-3',source:T.history});
const plan={items:[basic]};
const activities=[{name:'值班',slots:[[2,3,4]],weeks:'2-3'}];

test('日历按教学周和每段单双周导出，跨年周末与早八使用北京时间',()=>{
  const result=C.build(plan,activities,opts);
  assert.equal(result.classes,3);
  assert.equal(result.events,2);
  assert.equal(result.historical,1);
  const starts=result.text.match(/^DTSTART:.+$/gm).sort();
  assert.deepEqual(starts,['20261228T000000Z','20270105T021000Z','20270110T104000Z','20270111T000000Z','20270112T021000Z'].map(x=>'DTSTART:'+x));
  assert.match(result.text,/DTEND:20261228T015000Z/);
  assert.match(result.text,/DTEND:20270110T133000Z/);
  assert.match(result.text,/DTSTAMP:19700101T000000Z/);
});

test('可排除事务，自动跳过慕课、考试和不在所选范围的时段',()=>{
  const courses={items:[item('M',{mooc:true,slots:[],exam:'2026-12-31'}),item('Z',{weeks:'7-8',slots:[[2,4,5]]},'后半学期')]};
  const result=C.build(courses,activities,{...opts,includeActivities:false});
  assert.equal(result.classes+result.events,0);
  assert.equal(result.online,1);
  assert.deepEqual(result.skipped,['后半学期']);
  assert.doesNotMatch(result.text,/VEVENT/);
});

test('日历使用 CRLF，转义多行中文文本并按 UTF-8 字节折行',()=>{
  const name='化学🧪'.repeat(35)+',实验;室\\楼\r\nBEGIN:VEVENT';
  const {text}=C.build({items:[item('X',{slots:[[1,1,2]],teacher:'甲,乙',room:'A;B'},name)]},[],{...opts,weeks:1});
  assert.ok(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(text.endsWith('END:VCALENDAR\r\n'));
  assert.ok(text.split('\r\n').every(line=>Buffer.byteLength(line)<=75));
  assert.equal(text.match(/^BEGIN:VEVENT$/gm).length,1);
  const unfolded=text.replace(/\r\n /g,'');
  assert.ok(unfolded.includes('SUMMARY:'+'化学🧪'.repeat(35)+'\\,实验\\;室\\\\楼\\nBEGIN:VEVENT'));
  assert.ok(unfolded.includes('LOCATION:A\\;B'));
  assert.ok(unfolded.includes('甲\\,乙'));
});

test('事件 UID 可重复生成，各次课与固定事务互异',()=>{
  const ids=now=>C.build(plan,activities,{...opts,now}).text.match(/^UID:.+$/gm);
  assert.deepEqual(ids(0),ids(1234567));
  assert.equal(new Set(ids(0)).size,5);
});

test('拒绝非周一、无效日期、异常教学周数和待补齐草稿',()=>{
  for(const monday of ['','2026-09-08','2026-02-30','2026-2-2'])
    assert.throws(()=>C.build(plan,[],{...opts,monday}),/周一/);
  for(const weeks of [0,25,1.5,NaN]) assert.throws(()=>C.build(plan,[],{...opts,weeks}),/教学周数/);
  assert.throws(()=>C.build({...plan,gapsPending:true},[],opts),/补齐/);
});
