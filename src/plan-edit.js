'use strict';
// 从用户正在看的方案出发做增删，未涉及的班次保持原样。
globalThis.PlanEdit=(()=>{
  const C=globalThis.Catalog||require('./catalog');
  const R=globalThis.CourseRules||require('./rules');
  const T=globalThis.Timetable||require('./timetable');
  const S=globalThis.CourseSolver||require('./solver');
  const idOf=x=>x.course.id;
  const hasSlot=(s,slot)=>!slot||s.slots.some(([d,a,b],i)=>
    d===slot.day&&a<=slot.period&&b>=slot.period&&T.active(s,i,slot.week));
  function start(data,plan,policy,options={},request={}) {
    const {drop,slot}=request;
    const old=plan.items.find(x=>idOf(x)===drop);
    if(drop&&!old) throw Error('该课程不在当前方案中。');
    const rules=R.parse(data,policy);
    const {min,max,target}=S.creditLimits(rules,options);
    const existing=new Map(data.courses.map(c=>[c.id,c]));
    const keep=plan.items.filter(x=>idOf(x)!==drop);
    const selected=new Set(keep.map(idOf));
    const done=new Set(data.completed.map(c=>c.id));
    const excluded=new Set(options.exclude||[]);
    const required=new Set(rules.mandatory);
    if(options.finalTerm) for(const id of rules.eventually) required.add(id);
    for(const id of options.lock||[]) if(id!==drop) required.add(id);
    const blocked=R.mask(options.busy||[]);
    const occupied=keep.reduce((bits,x)=>bits|T.termMask(x.section,R.hours),R.activityMask(data.activities));
    const exams=keep.map(x=>R.examRange(x.section.exam)).filter(Boolean);
    const pe=keep.filter(x=>x.course.category==='体育').length;
    const en=keep.filter(x=>x.course.category==='大学英语').length;
    const categories=new Map(),past=new Map();
    const accumulate=(map,c)=>map.set(c.category,(map.get(c.category)||0)+R.units(c.credits));
    data.completed.forEach(c=>accumulate(past,c));
    keep.forEach(x=>accumulate(categories,x.course));
    const sum=m=>[...m.values()].reduce((n,v)=>n+v,0);
    const base=sum(categories),lower=options.finalTerm?Math.max(min,rules.total-sum(past)):min;
    const goals=R.termGoals(rules,past,options.finalTerm);
    const name=id=>existing.get(id)?.name||C.byId.get(id)?.name||id;
    const claimed=new Map([...R.reference(data),...data.completed,...data.courses].map(c=>[C.norm(c.name),c.id]));

    // 缺下限或缺必修时保留草稿，但不放宽任何时间、考试、先修或学分上限。
    function summary(c) {
      const amount=c?R.units(c.credits):0;
      const total=base+amount;
      const has=id=>c?.id===id||selected.has(id)||done.has(id);
      const missing=new Set([...required].filter(id=>!has(id)));
      for(const [a,b] of rules.pairs) if(!done.has(a)&&!done.has(b)&&has(a)!==has(b)) missing.add(has(a)?b:a);
      const gaps=[...missing].map(id=>'缺少'+name(id));
      if(total<lower) gaps.push('总学分还差 '+(lower-total)/100+' 学分');
      for(const [cat,floor] of goals) {
        const need=floor-(categories.get(cat)||0)-(c?.category===cat?amount:0);
        if(need>0) gaps.push(cat+'还差 '+need/100+' 学分');
      }
      return {credits:total/100,gaps,missing};
    }
    const without=summary(null);
    const reasonFor=c=>{
      if(selected.has(c.id)||c.id===drop||done.has(c.id)||excluded.has(c.id)) return '已选、已修或已排除';
      if(!existing.has(c.id)&&data.courses.length>=80) return '候选已满';
      const other=claimed.get(C.norm(c.name));
      if(other&&other!==c.id) return '同名异课需核实';
      if(base+R.units(c.credits)>max) return '超出学分上限';
      const denied=R.restriction(data,rules,c);
      if(denied) return denied;
      if(c.category==='大学英语'&&en>=1) return '本学期已有大学英语';
      if(c.category==='体育'&&pe>=policy.maxPE) return '体育课超限';
      const needs=[...(c.requires||[]),...(rules.prerequisites.get(c.id)||[])];
      if(needs.some(id=>!done.has(id))) return '尚未完成先修课';
      return '';
    };
    function canMeet(c,s) {
      if(!hasSlot(s,slot)||!T.allowable(data,c,s,options.currentOnly)) return false;
      if(options.currentOnly&&s.source===T.history) return false;
      if((R.mask(s.slots)&blocked)||(T.termMask(s,R.hours)&occupied)) return false;
      const exam=R.examRange(s.exam);
      if(exam&&exams.some(x=>R.clashes(exam,x))) return false;
      return keep.every(x=>T.compatible(c.id,s,x.course.id,x.section));
    }
    let results;
    function list() {
      if(results) return results;
      results=[];
      function offer(c,archive) {
        if(reasonFor(c)) return;
        const local=existing.get(c.id);
        const sections=local?[...local.sections]:[];
        if(archive&&(!local||sections.every(s=>s.source===T.history))&&!options.currentOnly) {
          const seen=new Set(sections.map(s=>s.id));
          for(const raw of archive.sections||[]) {
            if(seen.has(raw[0])||!C.canUse(archive,raw)) continue;
            if(slot&&!raw[3].some(([d,a,b])=>d===slot.day&&a<=slot.period&&b>=slot.period)) continue;
            sections.push(C.historySection(archive,raw));
          }
        }
        let info;
        for(const s of sections) {
          if(!canMeet(c,s)) continue;
          info??=summary(c);
          const overlap=!!old&&!!(T.termMask(s,R.hours)&T.termMask(old.section,R.hours));
          const rank=(without.missing.has(c.id)?-100:0)+(old?.course.category===c.category?-8:0)+
            (overlap?-2:0)+(s.source!==T.history?-5:0)+(local?-3:0)+(c.category==='待认定'?6:0);
          results.push({course:c,section:s,credits:info.credits,gaps:info.gaps,overlap,rank,
            unit:s.unit||archive?.unit||'',local:!!local});
        }
      }
      for(const c of data.courses) offer(c,C.byId.get(c.id));
      if(!options.currentOnly&&data.courses.length<80) for(const row of C.records) {
        if(existing.has(row.id)||!row.sections) continue;
        offer({id:row.id,name:row.name,credits:row.credits,category:C.category(row,data.track),fromCatalog:true},row);
      }
      results.sort((a,b)=>a.gaps.length-b.gaps.length||a.rank-b.rank||
        Math.abs(a.credits-target/100)-Math.abs(b.credits-target/100)||
        a.course.id.localeCompare(b.course.id)||a.section.id.localeCompare(b.section.id,'zh',{numeric:true}));
      return results;
    }

    function prepare(row=null) {
      if(!row&&!old) throw Error('请先选择课程。');
      if(row&&!list().includes(row)) throw Error('该教学班不在可选列表中。');
      const next=structuredClone(data);
      const byId=new Map(next.courses.map(c=>[c.id,c]));
      const lock=new Set(options.lock||[]), exclude=new Set(options.exclude||[]);
      if(old) {
        const c=byId.get(drop);
        delete c.fixedSection;c.removed=true;
        lock.delete(drop);exclude.delete(drop);
      }
      const ids=new Map(keep.map(x=>[idOf(x),x.section.id]));
      if(row) {
        const {course:c,section:s}=row;
        let added=byId.get(c.id);
        if(!added) {
          added={...c,sections:[]};byId.set(c.id,added);next.courses.push(added);
        }
        if(!added.sections.some(x=>x.id===s.id)) added.sections.push(structuredClone(s));
        delete added.removed;added.fixedSection=s.id;
        ids.set(c.id,s.id);
      }
      const items=[...ids].map(([id,sid])=>{
        const course=byId.get(id);
        return {course,section:course.sections.find(s=>s.id===sid)};
      });
      const info=row||without;
      const nextRules=R.parse(next,policy);
      let preferred;
      if(info.gaps.length) {
        const bits=items.reduce((v,x)=>v|R.mask(x.section.slots),0n);
        preferred={items,credits:info.credits,gapsPending:[...info.gaps],...S.metrics(bits),
          progress:S.progress(next,nextRules,items)};
      } else {
        // 禁止求解器悄悄换掉其他课。只有逐课固定后的完整解才能导出。
        const exact={...next,courses:next.courses.map(c=>ids.has(c.id)?{...c,fixedSection:ids.get(c.id)}:c)};
        const skip=new Set([...exclude,...next.courses.filter(c=>!ids.has(c.id)).map(c=>c.id)]);
        const r=S.solve(exact,policy,{...options,lock:[...lock],exclude:[...skip]});
        if(!r.plans.length) throw Error(r.issues.join(' ')||'无法保留当前课表，请重新选择。');
        preferred={...r.plans[0],items};
      }
      return {next,preferred,lock,exclude,old,added:row};
    }
    return {old,slot,without,min:min/100,max:max/100,list,prepare};
  }
  return {start,hasSlot};
})();
if(typeof module!=='undefined') module.exports=globalThis.PlanEdit;
