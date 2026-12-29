'use strict';
// 每个学期只留一个已确认的选择。候选、个人偏好仅用于回到排课页继续调整。
globalThis.StudyMemory=(()=>{
  const R=globalThis.CourseRules||require('./rules');
  const T=globalThis.Timetable||require('./timetable');
  const C=globalThis.Catalog||require('./catalog');
  const E=globalThis.CollegeEnglish||require('./english');
  const S=globalThis.CourseSolver||require('./solver');
  const terms=Array.from('一二三四').flatMap(y=>['上','下'].map(h=>'大'+y+h));
  const states=['已选','已通过','未通过'];
  const key='coursecraft.study-memory.v1',format='CourseCraft.history/1';
  const empty=()=>({format,active:null,records:{}});
  const check=(ok,message)=>{if(!ok) throw Error(message);};
  const string=(v='',max=100)=>{
    check(typeof v==='string'&&v.length<=max,'课程资料中含有无效或过长的文字。');
    return v.trim();
  };
  const sum=rows=>rows.reduce((n,r)=>n+R.units(r.credits),0)/100;
  function normalize(row) {
    check(row&&typeof row==='object','课程记录格式有误。');
    const id=string(row.id),name=string(row.name),category=string(row.category);
    check(id&&name&&category,'请填写课号、课程名称和学分归类。');
    const credits=R.units(row.credits)/100;
    const status=row.status??'已选';
    check(states.includes(status),'请核对课程状态。');
    const level=string(row.englishLevel);
    check(!level||['Y','A','B','C','C+'].includes(level),'请核对大学英语级别。');
    const s=row.section??{};
    check(typeof s==='object'&&!Array.isArray(s),'教学班格式有误。');
    const section={id:string(s.id),teacher:string(s.teacher),room:string(s.room),weeks:string(typeof s.weeks==='number'?String(s.weeks):s.weeks),
      exam:string(s.exam),source:string(s.source),slots:s.slots??[]};
    if(s.mooc!==undefined) section.mooc=s.mooc;
    R.mask(section.slots);
    if(s.parity!=null) section.parity=s.parity;
    T.termMask(section,R.hours);
    R.examRange(section.exam);
    const item={id,name,category,credits,status,englishLevel:level,section};
    // 只有确实按方向表自动填入的类别才携带来源，避免给整份导入记录猜测方向。
    const origin=C.byId.get(id);
    if(row.categoryTrack&&origin&&C.trackInfo(origin,row.categoryTrack)?.[0]===category)
      item.categoryTrack=row.categoryTrack;
    return item;
  }
  function validate(rows,activities=[]) {
    let used=R.activityMask(activities);
    check(Array.isArray(rows)&&(rows.length>0||activities.length>0)&&rows.length<=80,'每学期请提供 1–80 门课程。');
    const seen=new Set();
    return rows.map(raw=>{
      const row=normalize(raw);
      check(!seen.has(row.id),'同一学期课号重复：'+row.id+'。一门课的多个时段请写在同一行。');
      const mask=T.termMask(row.section,R.hours);
      const clash=activities.find(a=>mask&T.termMask(a,R.hours));
      check(!clash,row.name+' 与固定事务「'+clash?.name+'」冲突。');
      check(!(used&mask),row.name+' 与其他课程的上课时间冲突，请核对周次和节次。');
      used|=mask;seen.add(row.id);return row;
    });
  }
  function rowsOf(items,old=[]) {
    return validate(items.map(({course:c,section})=>({...c,section,
      status:old.find(x=>x.id===c.id)?.status||'已选',englishLevel:E.level(c)})));
  }
  function capture(state,old=[]) {
    check(state&&!state.draft,'待补选草稿不能确定选课。请先补齐课程。');
    const {data,form,week,weekend}=state;
    const refs=state.plans?.[state.current];
    check(Array.isArray(refs)&&Array.isArray(data?.courses),'课表缺少选课信息。');
    const items=refs.map(([id,sid])=>{
      const course=data.courses.find(c=>c.id===id),section=course?.sections.find(s=>s.id===sid);
      check(section,'备份中的课程或班次不存在。');
      return {course,section};
    });
    const rows=rowsOf(items,old);
    const activities=data.activities||[];
    validate(rows,activities);
    return {rows,...(activities.length?{activities:structuredClone(activities)}:{}),workspace:structuredClone({data,form,week,weekend})};
  }
  function stateOf(record) {
    check(record?.workspace,'此记录没有原始候选班次。可在课表记忆中直接修改。');
    return {...record.workspace,current:0,draft:false,plans:[record.rows.map(x=>[x.id,x.section.id])]};
  }
  function sameCourses(a,b) {
    const content=rows=>rows.map(({status,...course})=>course);
    return JSON.stringify(content(a))===JSON.stringify(content(b));
  }
  function entry(record) {
    const activities=record?.activities??[];
    const rows=validate(record?.rows,activities);
    const value={rows,date:record.date||Date.now()};
    if(activities.length) value.activities=activities;
    check(Number.isSafeInteger(value.date)&&value.date>0&&value.date<8640000000000000,'学期记录的日期无效。');
    if(record.workspace) {
      check(sameCourses(rows,capture(stateOf({rows,workspace:record.workspace})).rows),'课表与对应班次信息不一致。');
      check(JSON.stringify(activities)===JSON.stringify(record.workspace.data.activities||[]),'课表与排课设置中的固定事务不一致。');
      value.workspace=record.workspace;
    }
    else if(record.profile) {
      // 手改课表后原班次组合可能已失效，保留毕业审核需要的设置。
      const {track='',englishPlacement='',completed=[]}=record.profile;
      check(typeof track==='string'&&typeof englishPlacement==='string'&&Array.isArray(completed),'培养方案设置无效。');
      R.reference({track});E.study({englishPlacement,completed:[]});
      value.profile={track,englishPlacement,completed:completed.filter(c=>!c.memoryFrom).map(c=>{
        const {id,name,credits,category,englishLevel}=normalize(c);
        return {id,name,credits,category,englishLevel};
      })};
    }
    return value;
  }
  function validateVault(raw) {
    check(raw?.format===format&&raw.records&&typeof raw.records==='object'&&!Array.isArray(raw.records),'四年课表备份无效。');
    const vault=empty();
    for(const [term,r] of Object.entries(raw.records)) {
      check(terms.includes(term),'无法识别学期：'+term);
      vault.records[term]=entry(r);
    }
    if(raw.active!=null) {
      check(terms.includes(raw.active)&&vault.records[raw.active],'当前学期记录不存在。');
      vault.active=raw.active;
    }
    return vault;
  }
  function read(storage) {
    const raw=storage.getItem(key);
    if(raw===null) return empty();
    try {return validateVault(JSON.parse(raw));}
    catch {throw Error('课表记忆读取失败，原有记录未改动。');}
  }
  // 比较打开弹窗时的记录，防止另一标签页的修改被静默覆盖。
  function commit(storage,changes,expected,active) {
    const vault=read(storage);
    for(const [term,r] of Object.entries(changes)) {
      check(terms.includes(term),'学期无效。');
      check(JSON.stringify(vault.records[term])===JSON.stringify(expected.records[term]),
        term+'的记录已在其他页面修改，请关闭后重新打开。');
      if(r===null) {
        delete vault.records[term];
        if(vault.active===term) vault.active=null;
      } else {
        const old=vault.records[term];
        const profile=r.profile||old?.profile||old?.workspace?.data;
        vault.records[term]=entry({...r,profile,date:Date.now()});
      }
    }
    if(active!==undefined) vault.active=active;
    const verified=validateVault(vault);
    storage.setItem(key,JSON.stringify(verified));
    return verified;
  }
  function edit(record,rows,activities=record?.activities||[]) {
    const clean=validate(rows,activities);
    let workspace;
    if(record?.workspace&&sameCourses(record.rows,clean)) {
      workspace=structuredClone(record.workspace);
      if(activities.length) workspace.data.activities=activities;
      else delete workspace.data.activities;
    }
    return {rows:clean,workspace,...(activities.length?{activities}:{})};
  }
  // 仅按课号去重，已修优先于已选。按当前专业重新认定有明确方向要求的类别。
  function totals(data,vault,{before,replace}={}) {
    const manual=data.completed.filter(c=>!c.memoryFrom);
    const all=new Map(manual.map(c=>[c.id,{...c,status:'已通过'}]));
    const repeated=new Set();
    for(const term of terms) {
      if(before===term) break;
      const record=vault.records[term],trial=replace?.term===term;
      const rows=trial?replace.rows:record?.rows;
      const recorded=trial?data.track:(record?.workspace?.data??record?.profile)?.track;
      for(const row of rows||[]) {
        if(row.status==='未通过') continue;
        const prev=all.get(row.id);
        if(prev) {
          repeated.add(row.id);
          if(prev.status==='已通过'||row.status!=='已通过') continue;
        }
        const {id,name,credits,englishLevel,status}=row;
        const origin=C.byId.get(id);
        // 类别若来自记录时的方向表，换方向后重新认定。手动指定的类别保留。
        const byPlan=origin&&data.track&&(C.trackInfo(origin,data.track)||C.trackInfo(origin,row.categoryTrack||recorded)?.[0]===row.category);
        const category=byPlan?C.category(origin,data.track):row.category;
        all.set(id,{id,name,credits,category,englishLevel,status,memoryFrom:term});
      }
    }
    const counted=[...all.values()],passed=counted.filter(x=>x.status==='已通过');
    return {counted,passed,earned:sum(passed),planned:sum(counted),repeated:[...repeated]};
  }
  function planningData(data,vault) {
    if(!terms.includes(data.studyTerm)) return data;
    const completed=totals(data,vault,{before:data.studyTerm}).passed;
    if(JSON.stringify(data.completed)===JSON.stringify(completed)) return data;
    return {...data,completed};
  }
  function newSemester(term,source,vault) {
    const i=terms.indexOf(term);
    check(i>=0,'学期无效。');
    const semester=(2026+Math.ceil(i/2))+(i%2?'春':'秋');
    const activities=vault.records[term]?.activities;
    return planningData({...(activities?{activities:structuredClone(activities)}:{}),studyTerm:term,term:semester,title:semester+'季 · '+term,track:source.track,
      englishPlacement:source.englishPlacement,completed:source.completed.filter(c=>!c.memoryFrom),
      plan:'本学期体育至少 0 学分',courses:[]},vault);
  }
  function progress(data,rules,vault,replace) {
    const t=totals(data,vault,{replace});
    const calc=completed=>{
      const info={...data,completed};
      const english=E.study(info);
      return {...S.progress(info,{...rules,english},[]),english};
    };
    const earned=calc(t.passed),planned=calc(t.counted);
    return {...t,english:earned.english,remaining:planned.remaining,
      rows:planned.rows.map((r,i)=>({...r,from:earned.rows[i].from,add:+(r.from-earned.rows[i].from).toFixed(2)}))};
  }
  function delimited(raw) {
    const text=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    const sep=text.split('\n')[0].includes('\t')?'\t':',';
    const table=[];
    let line=[],field='',quoted=false;
    for(let i=0;i<text.length;i++) {
      const c=text[i];
      if(c==='"') {
        if(quoted&&text[i+1]==='"') {field+='"';i++;}
        else quoted=!quoted;
      } else if(!quoted&&(c===sep||c==='\n')) {
        line.push(field.trim());field='';
        if(c==='\n') {if(line.some(Boolean)) table.push(line);line=[];}
      } else field+=c;
    }
    check(!quoted,'CSV 中有未闭合的引号。');
    line.push(field.trim());if(line.some(Boolean)) table.push(line);
    return table;
  }
  function timing(value,weeks='') {
    const match=value.match(/(?:·\s*)?第\s*(\d{1,2}(?:\s*[-–—~至]\s*\d{1,2})?)\s*周\s*$/);
    const text=(match?value.slice(0,match.index):value)
      .replace(/\d{1,2}:\d\d\s*[–-]\s*\d{1,2}:\d\d/g,'').trim();
    const span=weeks||match?.[1]||'';
    T.range({weeks:span});
    return {...(text?T.readSlots(text):{slots:[],parity:[]}),weeks:span};
  }
  function csvRecord(raw,track) {
    const [head,...lines]=delimited(raw);
    const col=(...names)=>head?.findIndex(x=>names.includes(x))??-1;
    const idCol=col('课号','课程号','课程编号','id');
    check(idCol>=0,'首行需要“课号”表头。支持 CSV 或从表格粘贴制表符分隔的内容。');
    const rows=[],activities=[];
    for(const [i,line] of lines.entries()) {
      const get=(...labels)=>line[col(...labels)]||'';
      let id=line[idCol]||'';
      if(!id&&get('课程','课名','课程名称','name')==='总学分') continue;
      if(/^\d{1,7}$/.test(id)&&C.byId.has(id.padStart(8,'0'))) id=id.padStart(8,'0');
      const origin=C.byId.get(id);
      const name=get('课程','课名','课程名称','name')||origin?.name;
      const cat=get('类别','课程类别','学分归类','category');
      const category=cat.split(/\s*·\s*/)[0]||(origin&&C.category(origin,track))||'待认定';
      const exam=get('考试','考试时间');
      try {
        if(cat==='固定事务'&&!id) {
          activities.push({name,room:get('教室','地点'),...timing(get('上课节次与周次','上课时间','时段'),get('起止周','周次'))});
          continue;
        }
        rows.push(normalize({id,name,category,categoryTrack:cat?undefined:track,credits:get('学分','credits')||origin?.credits,
          status:get('状态','修读状态','status')||'已选',englishLevel:get('英语级别')||cat.match(/·\s*([ABCY]\+?)\s*级/)?.[1],
          section:{id:get('班号','班级'),teacher:get('教师','授课教师'),room:get('教室','地点'),
            exam:exam==='待定'?'':exam,source:get('数据来源'),...timing(get('上课节次与周次','上课时间','时段'),get('起止周','周次'))}}));
      } catch(e) {throw Error('第 '+(i+2)+' 行 · '+e.message);}
    }
    return edit(null,rows,activities);
  }
  const csv=(raw,track)=>csvRecord(raw,track).rows;
  function parseImport(text,track) {
    const clean=text.replace(/^\uFEFF/,'').trim();
    if(!/^[\[{]/.test(clean)) return csvRecord(clean,track);
    const file=JSON.parse(clean);
    if(file?.format===format) {
      const vault=validateVault(file);
      check(Object.keys(vault.records).length,'备份中没有学期记录。');
      return {vault};
    }
    if(file?.format==='CourseCraft.schedule/1') return capture(file.state);
    if(file?.format==='CourseCraft.term/1') {
      check(terms.includes(file.term),'课表备份的学期无效。');
      return {...entry(file.record),term:file.term};
    }
    const rows=Array.isArray(file)?file:file?.rows;
    check(rows,'需要课表备份、已选课程列表或 CSV。候选课程清单不能直接作为选课结果。');
    return edit(null,rows,file.activities||[]);
  }
  function suggest(data) {
    if(terms.includes(data.studyTerm)) return data.studyTerm;
    return terms.find(t=>data.title?.includes(t))||terms[0];
  }
  return {terms,states,key,format,empty,read,commit,validate,rowsOf,capture,stateOf,edit,totals,progress,
    sum,parseImport,csv,timing,suggest,planningData,newSemester};
})();
if(typeof module!=='undefined') module.exports=globalThis.StudyMemory;
