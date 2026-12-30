'use strict';
// 只保存排课工作区。已确认的学期、个人测评链接和收藏各有独立的存储位置。
globalThis.Workspace=(()=>{
  const key='coursecraft.workspace.v1',favoriteKey='coursecraft.favorites.v1';
  const limit=20, maxChars=950000;
  const check=(ok,msg)=>{if(!ok) throw Error(msg);};
  const copy=x=>structuredClone(x);
  function snapshot(state,term,label) {
    return {state:copy(state),term,label,date:Date.now()};
  }
  function describe(a,b) {
    const x=a.state,y=b.state;
    if(a.term!==b.term||x.data.title!==y.data.title) return '切换学期或课程资料';
    if(x.data.track!==y.data.track) return '切换专业方向';
    if(JSON.stringify(x.data.activities)!==JSON.stringify(y.data.activities)) return '调整固定事务';
    if(x.data.plan!==y.data.plan||x.data.englishPlacement!==y.data.englishPlacement) return '修改学期要求';
    for(const [left,right,verb] of [[x,y,'移除'],[y,x,'添加']]) {
      const ids=new Set(right.data.courses.map(c=>c.id));
      const c=left.data.courses.find(c=>!ids.has(c.id));
      if(c) return verb+'候选 · '+c.name;
    }
    if(JSON.stringify(x.data.courses)!==JSON.stringify(y.data.courses)) return '编辑课程或班次';
    for(const [k,v] of [['busy','调整禁排时段'],['lock','调整课程锁定'],['exclude','调整排除课程']])
      if(JSON.stringify(x.form[k])!==JSON.stringify(y.form[k])) return v;
    if(JSON.stringify(x.form)!==JSON.stringify(y.form)) return '修改学分或偏好';
    if(x.current!==y.current) return '选择方案 '+'ABC'[y.current];
    return '重新排课';
  }
  const initial=(state,term)=>({entries:[snapshot(state,term,'开始规划')],at:0});
  const same=(a,b)=>a.term===b.term&&JSON.stringify(a.state)===JSON.stringify(b.state);
  function append(log,state,term,label='') {
    const item=snapshot(state,term,label),current=log.entries[log.at];
    if(same(current,item)) return log;
    if(!label) item.label=describe(current,item);
    const entries=[...log.entries.slice(0,log.at+1),item].slice(-limit-1);
    return {entries,at:entries.length-1};
  }
  // 限制持久化大小，始终优先保留正在编辑的状态及其临近步骤。
  function compact(log,budget=maxChars) {
    const entries=log.entries.slice();
    let at=log.at;
    const lengths=entries.map(i=>JSON.stringify(i).length);
    let size=lengths.reduce((a,b)=>a+b,0);
    while(entries.length>1&&size>budget) {
      if(at>0&&at>=entries.length-1-at) {entries.shift();size-=lengths.shift();at--;}
      else {entries.pop();size-=lengths.pop();}
    }
    return {entries,at};
  }
  function parse(raw) {
    if(raw===null) return null;
    const log=JSON.parse(raw);
    check(Array.isArray(log?.entries)&&log.entries.length<=limit+1&&Number.isInteger(log.at)&&
      log.entries[log.at]&&log.entries.every(e=>Array.isArray(e?.state?.data?.courses)&&e.state.form&&Array.isArray(e.state.plans)&&
        typeof e.label==='string'&&Number.isFinite(e.date)&&/^大[一二三四][上下]$/.test(e.term)),'草稿格式无效。');
    return log;
  }
  function write(storage,expected,log) {
    let next=log?compact(log):null;
    for(;;) {
      const raw=next?JSON.stringify(next):null;
      check(storage.getItem(key)===expected,'其他页面已更新草稿，未覆盖。');
      if(raw===null) {storage.removeItem(key);return null;}
      try {storage.setItem(key,raw);return raw;}
      catch(e) {
        if(e.name!=='QuotaExceededError'||next.entries.length===1) throw e;
        next=compact(next,Math.floor(raw.length/2));
      }
    }
  }
  function favorites(storage) {
    const raw=storage.getItem(favoriteKey);
    if(raw===null) return [];
    const list=JSON.parse(raw);
    check(Array.isArray(list)&&list.every(f=>typeof f?.id==='string'&&typeof f.group==='string'&&
      (!f.manual||(f.manual.id===f.id&&f.manual.manual&&typeof f.manual.name==='string'&&
        Array.isArray(f.manual.sections)&&f.manual.sections.length>0&&f.manual.sections.every(s=>
          Array.isArray(s?.slots)&&s.slots.every(slot=>Array.isArray(slot)&&slot.length===3))))),'收藏夹数据无法读取。');
    return list;
  }
  function favorite(storage,course,group='') {
    const list=favorites(storage).filter(f=>f.id!==course.id);
    if(group!==null) {
      check(typeof group==='string'&&group.trim().length<=24,'分组名称不能超过 24 字。');
      const item={id:course.id,group:group.trim()||'未分组'};
      if(course.manual) {
        const manual=copy(course);
        delete manual.removed;delete manual.fixedSection;
        item.manual=manual;
      }
      list.unshift(item);
    }
    storage.setItem(favoriteKey,JSON.stringify(list));
    return list;
  }
  return {key,favoriteKey,limit,initial,append,compact,parse,write,favorites,favorite};
})();
if(typeof module!=='undefined') module.exports=globalThis.Workspace;
