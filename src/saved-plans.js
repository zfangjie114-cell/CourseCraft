'use strict';
// 保存课程资料和各方案的课号、班号。恢复时从资料重新绑定课程对象，重新核对约束。
globalThis.SavedPlans=(()=>{
  const S=globalThis.CourseSolver||require('./solver');
  const R=globalThis.CourseRules||require('./rules');
  const Edit=globalThis.PlanEdit||require('./plan-edit');
  const Switch=globalThis.SectionSwitch||require('./sections');
  const key='coursecraft.saved-plans.v1';
  const format='CourseCraft.schedule/1';
  const check=(ok,reason='课表备份格式不正确，请使用“下载备份”生成的排课文件。')=>{
    if(!ok) throw Error(reason);
  };
  const refs=p=>p.items.map(({course,section})=>[course.id,section.id]);
  // 未生成方案时仍可单独备份候选。无附加约束时沿用旧版课程 JSON。
  function candidates(data,{lock,exclude,busy}) {
    if (!lock.length&&!exclude.length&&!busy.length) return data;
    return {...data,candidateSettings:{lock:[...lock].sort(),exclude:[...exclude].sort(),busy}};
  }
  function readCandidates(raw,policy) {
    check(raw&&typeof raw==='object','请提供课程资料 JSON。');
    const {candidateSettings:settings={},...data}=raw;
    R.parse(data,policy);
    check(settings&&typeof settings==='object'&&!Array.isArray(settings),'候选设置无效。');
    const {lock=[],exclude=[],busy=[]}=settings;
    const ids=new Set(data.courses.map(c=>c.id));
    for(const group of [lock,exclude]) {
      check(Array.isArray(group)&&group.every(id=>ids.has(id)),'锁定或排除的课程不在候选清单中。');
    }
    check(!lock.some(id=>exclude.includes(id)),'同一门课不能同时锁定和排除。');
    R.mask(busy);
    return {data,lock,exclude,busy};
  }
  function capture({data,form,plans,current,draft,week,weekend}) {
    return structuredClone({data,form,plans:draft?[refs(draft)]:plans.map(refs),
      current:draft?0:current,draft:!!draft,week,weekend});
  }
  function options(form,prefs) {
    check(form&&['min','target','max'].every(k=>typeof form[k]==='string'));
    check(['exact','currentOnly','finalTerm',...Object.keys(prefs)].every(k=>typeof form[k]==='boolean'));
    check(['lock','exclude'].every(k=>Array.isArray(form[k])&&form[k].every(x=>typeof x==='string')));
    R.mask(form.busy);
    const {exact,min,max,target,currentOnly,finalTerm,lock,exclude,busy}=form;
    return {min:exact?target:min,max:exact?target:max,target,currentOnly,finalTerm,lock,exclude,busy,
      weights:Object.fromEntries(Object.entries(prefs).map(([k,w])=>[k,form[k]?w:0]))};
  }
  function restore(state,policy,prefs) {
    check(state&&typeof state==='object');
    const {data,form,plans,current,draft,week,weekend}=structuredClone(state);
    check(Array.isArray(plans)&&plans.length>=1&&plans.length<=3&&Number.isInteger(current)&&!!plans[current]);
    check(typeof draft==='boolean'&&(!draft||plans.length===1)&&typeof weekend==='boolean');
    check(Number.isInteger(week)&&week>=0&&week<=24);
    const opts=options(form,prefs);
    const result=S.solve(data,policy,opts);
    const byId=new Map(data.courses.map(c=>[c.id,c]));
    const rebuild=rows=>{
      check(Array.isArray(rows)&&rows.length<=byId.size);
      const selected=new Map();
      const items=rows.map(pair=>{
        check(Array.isArray(pair)&&pair.length===2);
        const [id,sid]=pair,course=byId.get(id);
        const section=course?.sections.find(s=>s.id===sid);
        check(section&&!selected.has(id)&&(!course.fixedSection||course.fixedSection===sid),
          '保存的课号或班次有误，请检查备份。');
        selected.set(id,sid);
        return {course,section};
      });
      // 临时固定所有选中班次，不能让重算结果替代手动挑选的课表。
      const exact={...data,courses:data.courses.map(c=>selected.has(c.id)?{...c,fixedSection:selected.get(c.id)}:c)};
      const exclude=[...opts.exclude,...data.courses.filter(c=>!selected.has(c.id)).map(c=>c.id)];
      const trial=S.solve(exact,policy,{...opts,exclude});
      if(!draft) {
        check(trial.plans.length,'保存的课表未通过当前规则检查。'+trial.issues.join(' '));
        return {...trial.plans[0],items};
      }
      // 草稿可缺少必修或最低学分，仍需保证时间、可选性与学分上限。
      const editing=Edit.start(data,{items},policy,opts);
      const {credits,gaps}=editing.without;
      check(gaps.length&&credits<=editing.max,'草稿与当前学分或培养要求不一致。');
      check(!trial.skipped.some(c=>selected.has(c.id)),'草稿包含不可用班次。');
      check(items.filter(x=>x.course.category==='体育').length<=policy.maxPE&&
        items.filter(x=>x.course.category==='大学英语').length<=1,'草稿超过可选门数。');
      const busy=R.mask(opts.busy);
      let bits=0n;
      for(const [i,{course,section}] of items.entries()) {
        const reason=Switch.assess(data,course,section,items.slice(0,i),busy,opts.currentOnly);
        check(!reason,course.name+reason);
        bits|=R.mask(section.slots);
      }
      return {items,credits,gapsPending:gaps,...S.metrics(bits),progress:S.progress(data,result.rules,items)};
    };
    const rebuilt=plans.map(rebuild);
    if(!draft) result.plans=rebuilt;
    return {data,form,result,current,draft:draft?rebuilt[0]:null,week,weekend};
  }

  function read(storage) {
    const raw=storage.getItem(key);
    if(raw===null) return {active:null,list:[]};
    const vault=JSON.parse(raw);
    check(Array.isArray(vault?.list)&&vault.list.every(r=>r?.format===format&&typeof r.id==='string'&&
      typeof r.name==='string'&&Number.isFinite(r.date)&&r.state),'本地课表记录无法读取，原记录未改动。');
    return vault;
  }
  function write(storage,vault) {
    // 同一键一次写入，浏览器拒绝写入时保留原有记录，不自动淘汰旧课表。
    storage.setItem(key,JSON.stringify(vault));
  }
  function make(state,name) {
    const date=Date.now();
    return {format,id:date.toString(36)+'-'+Math.random().toString(36).slice(2),name,date,state};
  }
  function save(storage,state,name) {
    const vault=read(storage),signature=JSON.stringify(state);
    let record=vault.list.find(r=>JSON.stringify(r.state)===signature);
    if(!record) {
      const names=new Set(vault.list.map(r=>r.name));
      let unique=name;
      for(let i=2;names.has(unique);i++) unique=name.slice(0,49)+' · 版本 '+i;
      record=make(state,unique);
      vault.list.unshift(record);
    }
    vault.active=record.id;
    write(storage,vault);
    return record;
  }
  function update(storage,id,change) {
    const vault=read(storage);
    const record=vault.list.find(r=>r.id===id);
    check(record,'这份课表已在其他页面删除。');
    if(change.remove) {
      vault.list=vault.list.filter(r=>r!==record);
      if(vault.active===id) vault.active=null;
    } else if(change.name!==undefined) {
      check(change.name.trim()&&change.name.trim().length<=60,'请填写 1–60 个字符的名称。');
      record.name=change.name.trim();
    } else if(change.activate) vault.active=id;
    write(storage,vault);
    return record;
  }
  function fromFile(text) {
    const file=JSON.parse(text);
    check(file?.format===format&&typeof file.name==='string'&&file.state);
    return file;
  }
  return {candidates,readCandidates,capture,options,restore,read,make,save,update,fromFile,key};
})();
if(typeof module!=='undefined') module.exports=globalThis.SavedPlans;
