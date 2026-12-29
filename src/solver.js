'use strict';
globalThis.CourseSolver = (() => {
  const time=globalThis.Timetable||require('./timetable');
  const suggested=Object.freeze({min:20,target:22,max:25});
  const {units,mask,hours,activityMask,examRange,clashes,parse,restriction,termGoals} = globalThis.CourseRules || require('./rules');

  // 逐日取出 12 个二进制位。空档只计算首末节之间的空闲节数。
  function metrics(bits) {
    let early = 0, late = 0, friday = 0, gaps = 0, days = 0;
    for (let day = 1; day <= 7; day++, bits >>= 12n) {
      const row = Number(bits & 4095n);
      if (!row) continue;
      days++;
      early += row & 1;
      if (row & 0xe00) late++;
      if (day === 5 && (row & 0xff0)) friday++;
      let current = row;
      while (!(current & 1)) current >>= 1;
      while (current) {
        if (!(current & 1)) gaps++;
        current >>= 1;
      }
    }
    return {early,late,friday,gaps,days};
  }
  function sumByCategory(list) {
    const out = new Map();
    for (const c of list) out.set(c.category,(out.get(c.category)||0)+units(c.credits));
    return out;
  }
  function progress(data,rules,items) {
    const taken = new Set(data.completed.map(c=>c.id));
    const selected = new Set(items.map(x=>x.course.id));
    const before = sumByCategory(data.completed), now = sumByCategory(items.map(x=>x.course));
    const rows = [];
    function row(label, from, add, need) {
      rows.push({label,from:from/100,add:add/100,need:need/100,left:Math.max(0,need-from-add)/100});
    }
    const sum = m => [...m.values()].reduce((a,b)=>a+b,0);
    if (rules.total) row('毕业总学分',sum(before),sum(now),rules.total);
    for (const [cat,need] of rules.graduation) {
      const earned=cat==='大学英语'&&rules.english?units(rules.english.earned):before.get(cat)||0;
      row(cat,earned,now.get(cat)||0,need);
    }
    const remaining = [...rules.eventually].filter(id=>!taken.has(id) && !selected.has(id));
    return {rows,remaining};
  }

  function creditLimits(rules,options={}) {
    const overlap=rules.min<=units(suggested.max)&&rules.max>=units(suggested.min);
    const useSuggestion=overlap&&options.min==null&&options.max==null&&options.target==null;
    const min = units(options.min ?? (useSuggestion?Math.max(rules.min/100,suggested.min):rules.min/100));
    const max = units(options.max ?? (useSuggestion?Math.min(rules.max/100,suggested.max):rules.max/100));
    if (min < rules.min || max > rules.max || min > max)
      throw Error('学分必须落在 ' + rules.min/100 + '–' + rules.max/100 + ' 之间，且下限不能高于上限。');
    const target = units(options.target ?? (useSuggestion?Math.min(max,Math.max(min,units(suggested.target))):Math.round((min+max)/2))/100);
    if (target < min || target > max) throw Error('目标学分必须在所设区间内。');
    return {min,max,target};
  }

  function solve(data, policy, options = {}) {
    const rules = parse(data,policy);
    const {min,max,target}=creditLimits(rules,options);
    const lock = new Set(options.lock || []), exclude = new Set(options.exclude || []);
    for(const c of data.courses) if(c.removed) exclude.add(c.id);
    const budget = options.budget ?? 300000;
    const weights = {early:10,late:4,friday:5,gaps:1,...options.weights};
    if (!Object.values(weights).every(n=>Number.isFinite(n) && n>=0 && n<=100))
      throw Error('偏好权重应在 0 到 100 之间。');
    const busy = mask(options.busy || []);
    const reserved = activityMask(data.activities);
    const completed = new Set(data.completed.map(c=>c.id));
    const names = new Map([...globalThis.CourseRules.reference(data),...data.completed,...data.courses].map(c=>[c.id,c.name]));
    const past = sumByCategory(data.completed);
    const pastTotal = [...past.values()].reduce((a,b)=>a+b,0);
    const must = new Set([...rules.mandatory].filter(id=>!completed.has(id)));
    const goals=termGoals(rules,past,options.finalTerm);
    if(options.finalTerm) for (const id of rules.eventually) if (!completed.has(id)) must.add(id);
    for (const id of [...lock,...exclude]) {
      if (!data.courses.some(c=>c.id===id)) throw Error('选课清单中无课号 ' + id);
    }
    for (const id of lock) must.add(id);
    for (const c of data.courses) if (c.fixedSection!==undefined) must.add(c.id);
    const pairs=rules.pairs.filter(pair=>pair.every(id=>!completed.has(id)));
    for (const pair of pairs) if (pair.some(id=>must.has(id))) pair.forEach(id=>must.add(id));
    const lower = options.finalTerm ? Math.max(min,rules.total-pastTotal) : min;
    const skipped = [], groups = [], issues = [];
    const stats = {nodes:0,feasible:0,credit:0,category:0,overlap:0,exam:0,pe:0,english:0,pair:0,limited:false};
    const plans = [];
    const result = {plans,stats,rules,skipped,issues};
    for (const c of data.courses) {
      const needed = must.has(c.id);
      const prereqs = new Set([...(c.requires || []),...(rules.prerequisites.get(c.id)||[])]);
      const missing = [...prereqs].filter(x=>!completed.has(x));
      const eligible=c.sections.filter(s=>(c.fixedSection===undefined||c.fixedSection===s.id)&&
        time.allowable(data,c,s,options.currentOnly));
      const sections = eligible.map(s=>({section:s, bits:mask(s.slots),term:time.termMask(s,hours),exam:examRange(s.exam)}))
        .filter(s=>!(s.bits & busy)&&!(s.term & reserved));
      const conflict=!sections.length&&data.activities?.find(a=>eligible.some(s=>time.termMask(s,hours)&time.termMask(a,hours)));
      const reason = restriction(data,rules,c) || (c.removed ? '已从课表删除' : exclude.has(c.id) ? '已手动排除' : completed.has(c.id) ? '已修通过' :
        missing.length ? '缺少先修课 ' + missing.map(x=>names.get(x)||x).join('、') :
        !eligible.length ? (options.currentOnly?'尚未录入 2026 秋班次':'旧班次与 2026 秋统一时段不符') :
        conflict ? '可用时段与固定事务「'+conflict.name+'」冲突，请调整班次或事务' :
        !sections.length ? (c.fixedSection?'固定的 '+c.fixedSection+' 班占用禁排时段，请解除固定或调整禁排':'所有班次均占用禁排时段') : '');
      if (reason) {
        skipped.push({id:c.id,name:c.name,reason});
        if (needed) issues.push('必选的' + c.name + '无法安排，' + reason + '。');
      } else groups.push({c,needed,sections,credit:units(c.credits)});
    }
    for (const id of must) if (!data.courses.some(c=>c.id===id))
      issues.push('必选的' + (names.get(id)||id) + '未出现在本学期的开课表中。');
    if (lower > max) issues.push('即使修满上限也达不到毕业总学分。');
    // 可选英语课集中放在末尾。选中一门后，可直接跳过剩余英语候选。
    const optionalEnglish=g=>!g.needed&&g.c.category==='大学英语';
    groups.sort((a,b)=>Number(b.needed)-Number(a.needed) || Number(optionalEnglish(a))-Number(optionalEnglish(b)) ||
      a.sections.length-b.sections.length || b.credit-a.credit);
    // 后缀界只计算乐观可能性，忽略时间冲突只会高估可选学分，不会误剪可行解。
    const suffix = [{all:0,required:0,by:new Map()}];
    for (let i=groups.length-1; i>=0; i--) {
      const {c,credit,needed}=groups[i], next=suffix[0], by=new Map(next.by);
      by.set(c.category,(by.get(c.category)||0)+credit);
      suffix.unshift({all:next.all+credit,required:next.required+(needed?credit:0),by});
    }
    if (suffix[0].required>max) issues.push('必选课程共 ' + suffix[0].required/100 + ' 学分，超出上限。');
    if (suffix[0].all<lower) issues.push('可选课程合计仅 ' + suffix[0].all/100 + ' 学分，低于所需的 ' + lower/100 + ' 学分。');
    for (const [cat,n] of goals) if ((suffix[0].by.get(cat)||0)<n)
      issues.push(cat + '可选学分不足，至少需要 ' + n/100 + ' 学分。');
    if (issues.length) return result;
    const chosen = [], counts = new Map();
    function record(credit,bits) {
      for (const [a,b] of pairs) {
        if (chosen.some(x=>x.course.id===a) !== chosen.some(x=>x.course.id===b)) {
          stats.pair++;return;
        }
      }
      stats.feasible++;
      const m = metrics(bits), delta = Math.abs(credit-target)/100;
      const penalty = delta*8 + m.early*weights.early + m.late*weights.late + m.friday*weights.friday + m.gaps*weights.gaps;
      const score = Math.round(penalty*100)/100;
      const fulfilled = chosen.filter(x=>rules.eventually.has(x.course.id)).length;
      if (plans.length === 3 && (plans[2].score < score ||
        (plans[2].score === score && plans[2].fulfilled >= fulfilled))) return;
      const items = chosen.map(({course,section})=>({course,section}));
      plans.push({items,credits:credit/100,score,fulfilled,...m,delta,progress:progress(data,rules,items)});
      plans.sort((a,b)=>a.score-b.score || b.fulfilled-a.fulfilled);
      if (plans.length>3) plans.pop();
    }
    function visit(i,credit,bits,pe,en,term) {
      if (stats.limited) return;
      if (stats.nodes>=budget) {stats.limited=true; return;}
      stats.nodes++;
      const rest=suffix[i];
      if (credit+rest.required>max || credit+rest.all<lower) {stats.credit++;return;}
      for (const [cat,n] of goals) {
        if ((counts.get(cat)||0)+(rest.by.get(cat)||0)<n) {stats.category++;return;}
      }
      if (i===groups.length) return record(credit,bits);
      const {c,needed,sections,credit:value}=groups[i];
      const nextPE = pe + Number(c.category==='体育');
      const nextEN = en + Number(c.category==='大学英语');
      if (nextPE>policy.maxPE) stats.pe++;
      else if (nextEN>1) stats.english++;
      else if (credit+value>max) stats.credit++;
      else {
        const prev = counts.get(c.category)||0;
        counts.set(c.category,prev+value);
        for (const s of sections) {
          if (term & s.term) {stats.overlap++;continue;}
          if (chosen.some(x=>!time.compatible(c.id,s.section,x.course.id,x.section))) {
            stats.pair++;continue;
          }
          if (s.exam && chosen.some(x=>clashes(x.exam,s.exam))) {stats.exam++;continue;}
          chosen.push({course:c,...s});
          visit(optionalEnglish(groups[i])?groups.length:i+1,credit+value,bits|s.bits,nextPE,nextEN,term|s.term);
          chosen.pop();
          if (stats.limited) break;
        }
        counts.set(c.category,prev);
      }
      if (!needed) visit(i+1,credit,bits,pe,en,term);
    }
    visit(0,0,0n,0,0,0n);
    if (!plans.length && !stats.limited) {
      issues.push('没有同时满足所有条件的组合。请检查必选课程、禁排时段和可用学分。');
      const fixed = groups.filter(g=>g.needed);
      for (const [i,a] of fixed.entries()) for (const b of fixed.slice(i+1)) {
        if (a.sections.every(x=>b.sections.every(y=>(x.term & y.term) || clashes(x.exam,y.exam))))
          issues.push(a.c.name + '与' + b.c.name + '的所有可用班次均有上课或考试冲突。');
      }
      if (stats.pair) issues.push('请核对同修班次，理论课和配套课应一同导入。计算概论（B）和上机需同班号，历史高数 B 和习题课按教师配对。');
      if (fixed.filter(g=>g.c.category==='体育').length>policy.maxPE) issues.push('选定的体育课超过每学期上限。');
      if (fixed.filter(g=>g.c.category==='大学英语').length>1) issues.push('选定的大学英语超过每学期上限。');
    }
    return result;
  }
  return {solve,progress,metrics,suggested,creditLimits};
})();
if (typeof module !== 'undefined') module.exports = globalThis.CourseSolver;
