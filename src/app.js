'use strict';
const $ = id=>document.getElementById(id);
const esc = value=>String(value??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths = {
  save:'M4 3h12l5 5v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z M7 3v6h9V3 M7 21v-8h10v8',
  folder:'M3 18V5h7l2 3h9v11H3z M4 11h16',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  adjust:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h3m4 0h11 M7 4h4v4H7z M13 10h4v4h-4z M6 16h4v4H6z',
  sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
  moon:'M21 14a9 9 0 0 1-11-11 9.4 9.4 0 1 0 11 11Z',
  cup:'M4 8h13v6a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6ZM17 9h2a3 3 0 0 1 0 6h-2M7 3v2m4-2v2m4-2v2',
  gap:'M3 4h5v16H3zM16 4h5v16h-5zM11 12h2',
  calendar:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 14h2m4 0h2m-8 3h2',
  spark:'M10 4Q9 12 2 13q7 1 8 9 1-8 8-9-7-1-8-9ZM19 2v6m-3-3h6',
  check:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  refresh:'M21 10a9 9 0 0 0-16-4L3 9m0-6v6h6M3 14a9 9 0 0 0 16 4l2-3m0 6v-6h-6',
  books:'M4 4h5v16H4zM9 4h4v16H9zM14 5l4-1 4 15-4 1z',
  layers:'M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5'
};
const icon = (name,size=17)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
const {days,start:times,format:when}=Timetable;
let displayWeek=0,showWeekend=false;
const prefs = {early:10,late:4,gaps:1,friday:5};
const colors = {专业基础:'mint',专业核心:'mint',专业选修:'sky',通识:'apricot',体育:'rose'};
const color = cat=>Object.hasOwn(colors,cat)?colors[cat]:'lilac';
const tag = (cat,txt)=>`<span class="chip ${color(cat)}">${esc(txt??cat)}</span>`;
const labels = {schedule:'我的课表',catalog:'课程库',memory:'课表记忆',curriculum:'培养方案'};
let data=structuredClone(CourseDemo), policy=CoursePolicy, page='schedule', sample=true;
let locked=new Set(), excluded=new Set(), busy=[], result=null, current=0;
let draftPlan=null;
const currentPlan=()=>draftPlan||result?.plans[current];
const nameOf=id=>[...data.courses,...data.completed,...CourseRules.reference(data)].find(c=>c.id===id)?.name || id;
function message(id,text='') {
  $(id).textContent=text;
  $(id).hidden=!text;
}
function setPage(p) {
  page=p;
  for (const key of Object.keys(labels)) $(key).hidden=(key!==p);
  $('pageTitle').textContent=labels[p];
  $('scheduleActions').hidden=p!=='schedule';
  $('workspaceBar').hidden=p==='memory';
  document.querySelector('.intro .context').hidden=p==='memory';
  document.querySelectorAll('nav button').forEach(el=>el.classList.toggle('active',el.dataset.page===p));
  if (p==='memory') globalThis.memoryUI?.show();
  if (p==='catalog') globalThis.catalogUI?.switchPane(false);
  window.scrollTo({top:0});
}
document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{setPage(b.dataset.page);if (b.dataset.page==='catalog'&&!b.closest('nav')) globalThis.catalogUI?.switchPane(true);});
function getOptions() {
  const exact=$('exact').checked, target=$('target').value;
  return {min:exact?target:$('min').value,max:exact?target:$('max').value,target,lock:[...locked],exclude:[...excluded],
    currentOnly:$('currentOnly').checked,finalTerm:$('finalTerm').checked,busy,weights:Object.fromEntries(Object.entries(prefs).map(([id,n])=>[id,$(id).checked?n:0]))};
}
function setCreditDefaults(rules) {
  const limits=CourseSolver.creditLimits(rules);
  for (const key of ['min','target','max']) $(key).value=limits[key]/100;
}
function reset({lock=[],exclude=[],busy:blocked=[]}={}) {
  locked=new Set(lock);excluded=new Set(exclude);busy=blocked;
  for (const k in prefs) $(k).checked=true;
  displayWeek=0;
  setCreditDefaults(CourseRules.parse(data,policy));
  $('currentOnly').checked=$('exact').checked=$('finalTerm').checked=false;
  compute();
}
function compute(preferred=null,restored=null,edit='') {
  if(!restored&&!preferred?.items&&globalThis.memoryUI) data=memoryUI.planningData(data);
  current=restored?.current??0;
  draftPlan=preferred?.gapsPending?preferred:null;
  $('switchStatus').hidden=true;
  $('switchStatus').replaceChildren();
  $('min').disabled=$('max').disabled=$('exact').checked;
  const options=getOptions();
  try {
    result=restored?.result??CourseSolver.solve(data,policy,options);
    if(!restored&&!draftPlan&&preferred?.items) SectionSwitch.prioritize(result,preferred);
    message('message',draftPlan?'':result.stats.limited?'已到搜索上限，仅显示已找到的结果，不能保证全局最优或判定无解。':result.issues.join(' '));
  } catch(e) {
    result=null;draftPlan=null;
    message('message',e.message);
  }
  $('range').textContent='校规范围 '+policy.min+'–'+policy.max+' 学分 · 查看规定 ↗';
  $('busyCount').textContent=busy.length?busy.length+' 节':'';
  $('school').textContent=(data.track?'北大化院 · '+data.track.replace('（人工智能方向）','')+'专业'+(data.track.includes('人工智能')?'（人工智能方向）':''):'自定义培养方案')+'  /  '+(data.title||'本学期');
  const historical=!options.currentOnly&&data.courses.some(c=>c.sections.some(s=>s.source===Timetable.history));
  $('sample').textContent=historical?(data.term==='2026秋'?'含 2025 秋参考班次 · 待核对':'2025 秋历史班次 · 仅供试排'):options.currentOnly?'仅用本学期录入班次':'已录入时段 · 请核对';
  $('autumnTools').hidden=data.term!=='2026秋';
  $('major').value=data.track||'';
  $('choices').textContent='计划必修 '+(result?.rules.mandatory.size??'—')+' 门 · 锁定 '+locked.size+' 门 · 排除 '+excluded.size+' 门';
  const removed=data.courses.filter(c=>c.removed).length;
  if(removed) $('choices').textContent+=' · 已删 '+removed+' 门';
  const pinned=data.courses.filter(c=>c.fixedSection);
  if(pinned.length) $('choices').textContent+=' · 固定班次 '+pinned.length+' 门';
  renderTerm();
  renderPlan();
  renderCatalog();
  renderDegree();
  globalThis.catalogUI?.refresh();
  if(edit!==false) globalThis.workspaceUI?.record(edit);
}
function renderPlan() {
  const p=currentPlan(), stats=result?.stats;
  $('exportCalendar').disabled=$('export').disabled=!p||!!draftPlan;
  $('confirmSelection').disabled=!p?.items.length||!!draftPlan;
  globalThis.memoryUI?.sync();
  globalThis.ManualUI?.render(p);
  $('saveImage').disabled=!p;
  $('savePlan').textContent=p?'下载备份':'备份候选';
  $('savePlan').title=p?'下载完整课表，包括待补选草稿':'下载候选课程、固定事务、锁定、排除和禁排设置';
  if (!p) {
    $('scheduleCard').innerHTML='<div class="empty"><h2 style="justify-content:center">暂无可用课表</h2><p>'+esc($('message').textContent)+'</p>'+
      '<p>点击“备份候选”下载 JSON，之后可在“数据管理”中导入并继续排课。</p><button class="outline" id="fixCourses">检查课程选择</button></div>';
    if(data.activities?.length) {
      const preview={items:[],activitiesOnly:true};
      $('scheduleCard').insertAdjacentHTML('beforeend',weekControls(preview)+'<div class="scroll">'+grid(preview)+'</div>');
    }
    $('fixCourses').onclick=()=>{setPage('catalog');catalogUI.switchPane(true);};
  } else {
    const pending=draftPlan?'<div class="pending row"><div><b>待补选 · 补齐后可导出</b><div>'+esc(p.gapsPending.join('、'))+'</div></div><div class="gapActions"><button class="link" id="gapEdit">调整安排</button><button class="outline" id="fillGap">补选课程</button></div></div>':'';
    const tabs=draftPlan?'<b class="draftLabel">课表草稿</b>':result.plans.map((v,i)=>`<button class="${i===current?'active':''}" data-plan="${i}" aria-pressed="${i===current}">方案 ${'ABC'[i]}</button>`).join('');
    const statsHtml=[['layers','mint','总学分',p.credits],['books','sky','课程数',p.items.length],['sun','apricot','早八天数',p.early],['moon','lilac','晚课天数',p.late]].map(([sym,theme,name,v])=>
      `<div class="stat"><span class="${theme}">${icon(sym,20)}</span><div><b>${v}</b><small>${name}</small></div></div>`).join('');
    const unknown=p.items.some(x=>!x.section.exam);
    const weekBar=weekControls(p);
    const legend=[['mint','基础与核心'],['sky','专业选修'],['apricot','通识'],['rose','体育'],['lilac','其他课程'],...(data.activities?.length?[['activity','固定事务']]:[])].map(([c,l])=>`<span><i class="dot ${c}"></i>${l}</span>`).join('');
    $('scheduleCard').innerHTML=`<div class="bar row"><div class="tabs">${tabs}</div>
      <div class="valid">${icon('check',16)}${unknown?'上课无冲突 · 部分考试待定':'上课与已知考试无冲突'}</div></div>
      ${pending}<div class="stats">${statsHtml}</div>${weekBar}<div class="scroll">${grid(p)}</div><div class="legend">${legend}<small>点击空白格加课，点击课程换班、改选或删除</small></div>`;
    if($('gapEdit')) $('gapEdit').onclick=openTerm;
    if($('fillGap')) $('fillGap').onclick=()=>openCoursePicker();
    document.querySelectorAll('[data-free]').forEach(b=>b.onclick=()=>{
      const [day,period]=b.dataset.free.split(',').map(Number);
      openCoursePicker({slot:{day,period,week:displayWeek}});
    });
    document.querySelectorAll('[data-plan]').forEach(b=>b.onclick=()=>{current=Number(b.dataset.plan);renderPlan();renderCatalog();renderDegree();workspaceUI.record();});
    document.querySelectorAll('[data-item]').forEach(b=>b.onclick=()=>showItem(p.items[b.dataset.item]));
  }
  if($('viewWeek')) {
    $('weekend').onchange=()=>{showWeekend=$('weekend').checked;renderPlan();workspaceUI.view();};
    $('viewWeek').onchange=()=>{displayWeek=+$('viewWeek').value;renderPlan();workspaceUI.view();};
  }
  globalThis.savedUI?.sync();
  $('details').innerHTML=!stats||draftPlan?'':`<details class="card"><summary>排课分析 · ${stats.feasible.toLocaleString()} 个可行组合${stats.limited?'（未穷尽）':''}</summary>
    ${p?`<p>按全学期时段合并统计，上课日共 ${p.days} 天，课间空档 ${p.gaps} 节，周五下午${p.friday?'有课':'无课'}。偏好扣分 ${p.score}，越低越好。</p>
    <p>每偏离目标 1 学分扣 8 分。已开启的偏好按早八每天 10 分、晚课每天 4 分、空档每节 1 分、周五下午有课 5 分计。并列时优先覆盖更多毕业必修。晚课从第 10 节起算。</p>`:''}
    <p>访问 ${stats.nodes.toLocaleString()} 个搜索节点。学分剪枝 ${stats.credit} 次，分类剪枝 ${stats.category} 次，排除上课冲突 ${stats.overlap} 次、考试冲突 ${stats.exam} 次、体育课超限 ${stats.pe} 次。</p>
    ${stats.limited?'<p>仅搜索部分组合，请减少候选课程。</p>':''}
    ${result.skipped.map(x=>'<p>'+esc(x.name)+' · '+esc(x.reason)+'</p>').join('')}</details>`;
}
// 仅在绘制周课表时合并事务，排课结果里的 items 始终只包含课程。
function calendarItems(p,activities=data.activities||[]) {
  return p.items.concat(activities.map((section,index)=>({course:{name:section.name},section,activity:index})));
}
function weekControls(p) {
  const entries=calendarItems(p);
  const last=Math.max(16,...entries.map(({section:s})=>s.weeks?Timetable.range(s)[1]:0));
  let seen=0n, split=false;
  for(const {section:s} of entries) {
    const bit=CourseRules.mask(s.slots);
    if(seen&bit) split=true;
    seen|=bit;
  }
  if(displayWeek>last) displayWeek=0;
  if(!displayWeek&&split) displayWeek=1;
  const options=Array.from({length:last+1},(_,i)=>i===0&&split?'':'<option value="'+i+'" '+(displayWeek===i?'selected':'')+'>'+(i?'第 '+i+' 周':'全学期')+'</option>').join('');
  const counts=new Map();
  for (const {course:c,section:s} of p.items) {
    const status=Timetable.status(data,c,s);
    counts.set(status,(counts.get(status)||0)+1);
  }
  const summary=p.activitiesOnly?'仅显示固定事务，课程待排。可在课表记忆中单独记录事务。':[...counts].map(([label,n])=>label+' '+n+' 门').join(' · ');
  const note=split?'同一时段有错周课程，按周显示':displayWeek?'仅切换课表，学分按学期统计':'';
  return '<div class="weekBar row"><div>'+esc(summary)+(note?'<small>'+note+'</small>':'')+'</div>'+
    '<div class="weekOptions"><label><input type="checkbox" id="weekend" '+(showWeekend||hasWeekend(p)?'checked ':'')+(hasWeekend(p)?'disabled':'')+'> 周末</label>'+
    '<select id="viewWeek" aria-label="显示教学周">'+options+'</select></div></div>';
}
function hasWeekend(p) {
  return calendarItems(p).some(({section:s})=>s.slots.some(([day])=>day>5))||busy.some(([day])=>day>5);
}
function grid(p,week=displayWeek,archive=false,activities=archive?[]:data.activities||[]) {
  const entries=calendarItems(p,activities);
  const n=archive?(entries.some(x=>x.section.slots.some(s=>s[0]>5))?7:5):showWeekend||hasWeekend(p)?7:5;
  const filled=entries.reduce((bits,{section:s})=>bits|CourseRules.mask(
    s.slots.filter((slot,i)=>Timetable.active(s,i,week))),0n);
  let html='<div class="cell day">节次</div>';
  for (let d=0;d<n;d++) html+='<div class="cell day">'+days[d]+'</div>';
  for (let i=1;i<=12;i++) {
    html+=`<div class="cell time">${i}<small>${times[i-1]}</small></div>`;
    for (let d=1;d<=n;d++) {
      const blocked=!archive&&busy.some(([day,a,b])=>day===d && a<=i && i<=b);
      if(!archive&&!p.activitiesOnly&&!blocked&&!(filled&CourseRules.hours(d,i,i))) {
        const hint=days[d-1]+'第 '+i+' 节 · 查看可选课程';
        html+='<button class="cell freeSlot" data-free="'+d+','+i+'" title="'+hint+'" aria-label="'+hint+'"><span aria-hidden="true">＋</span></button>';
      } else html+=`<div class="cell ${blocked?'busy':''}">${blocked?'禁排':''}</div>`;
    }
  }
  const cells=document.createElement('div');
  cells.innerHTML=html;
  // 显式定位背景格，使跨行课程与它们叠放，不触发网格自动换行。
  [...cells.children].forEach((cell,i)=>{
    cell.style.gridArea=(Math.floor(i/(n+1))+1)+'/'+(i%(n+1)+1);
  });
  html=cells.innerHTML;
  entries.forEach(({course:c,section:s,activity},i)=>{
    const event=activity!==undefined;
    const status=event?'固定事务'+(s.room?' · '+s.room:''):archive?c.status:Timetable.status(data,c,s);
    for(const [j,slot] of s.slots.entries()) {
      if(!Timetable.active(s,j,week)) continue;
      const [d,a,b]=slot;
      const title=[c.name,CollegeEnglish.level(c)?CollegeEnglish.level(c)+' 级':'',s.id?s.id+' 班':'',s.teacher,when(s),status].filter(Boolean).join(' · ');
      const mark=status==='时段待核'?'待核':status==='统一时段'?'统一':status;
      const label=(CollegeEnglish.level(c)?CollegeEnglish.level(c)+' 级 · ':'')+(s.id?s.id+' 班 · ':'')+(c.fixedSection?'已固定 · ':'')+mark+(s.parity?.[j]?' · '+s.parity[j]+'周':'');
      html+='<button '+(event?'data-activity="'+activity+'"':archive?'data-memory-row="'+i+'"':'data-item="'+i+'" data-code="'+esc(c.id)+'"')+' data-slot="'+j+'" title="'+esc(title)+'" aria-label="'+esc(title)+'" class="lesson '+(event?'activity':color(c.category))+(a===b?' single':'')+'" style="grid-area:'+(a+1)+'/'+(d+1)+'/'+(b+2)+'/'+(d+2)+'"><b>'+esc(c.name)+'</b>'+
        (a===b?'':'<small>'+esc(label)+'</small><small>'+esc(Timetable.clock(slot))+(s.weeks&&s.weeks!=='1-16'?' · '+esc(s.weeks)+'周':'')+'</small>')+'</button>';
    }
  });
  return `<div class="grid" style="--days:${n};--min:${n*133+70}px">${html}</div>`;
}
function renderCatalog() {
  const query=$('localSearch').value.trim().toLowerCase();
  $('libraryTitle').textContent='候选课程 · '+data.courses.length+' 门';
  $('courseList').innerHTML=data.courses.map((c,index)=>{
    if (![c.id,c.name,CollegeEnglish.label(c),...c.sections.map(x=>[x.teacher,x.mooc?'慕课':''].join(' '))].join(' ').toLowerCase().includes(query)) return '';
    const skipped=result?.skipped.find(x=>x.id===c.id);
    const chosen=currentPlan()?.items.find(x=>x.course.id===c.id);
    const status=c.removed?'已从课表删除':skipped?esc(skipped.reason):chosen?tag('专业核心','已选 '+chosen.section.id+' 班'):'候选';
    const pin=c.fixedSection?'<br><button class="link" data-unpin="'+index+'">解除固定 '+esc(c.fixedSection)+' 班</button>':'';
    const sel=locked.has(c.id)?'lock':excluded.has(c.id)?'exclude':'auto';
    const required=result?.rules.mandatory.has(c.id);
    const done=data.completed.some(x=>x.id===c.id);
    return `<tr><td><b>${esc(c.name)}</b><small>${esc(c.id)}</small>${c.sections.some(s=>s.source==='2025秋历史班次')?'<small>2025 秋 · 历史班次</small>':''}${ReviewUI.anchor(c,true)}</td><td>${tag(c.category,CollegeEnglish.label(c))}</td><td>${esc(c.credits)}</td>
      <td>${c.sections.map(s=>'<details><summary>'+esc(s.id)+' 班 · '+esc(when(s))+'</summary>'+esc(Timetable.status(data,c,s)+' · ')+esc(s.teacher)+' '+esc(s.room)+'<br>考试 '+esc(s.exam||'待定')+'</details>').join('')}<button class="link" data-edit="${index}">编辑教学班</button>${c.manual?'<button class="link manualEdit" data-course-edit="'+index+'">修改课程</button>':''}${c.fromCatalog||c.manual?'<button class="link remove" data-remove="'+index+'">移除</button>':''}</td>
      <td>${status}${pin}</td><td>${c.removed?'<button class="link" data-restore="'+index+'">恢复候选</button>':done?'已修':required && sel==='auto'?'计划必修':`<select data-index="${index}" aria-label="${esc(c.name)}选课意愿"><option value="auto">自动</option><option value="lock" ${sel==='lock'?'selected':''}>锁定</option><option value="exclude" ${sel==='exclude'?'selected':''}>排除</option></select>`}</td></tr>`;
  }).join('')||'<tr><td colspan="6">未找到匹配课程</td></tr>';
  document.querySelectorAll('[data-restore]').forEach(btn=>btn.onclick=()=>{
    delete data.courses[btn.dataset.restore].removed;compute();
  });
  document.querySelectorAll('[data-unpin]').forEach(btn=>btn.onclick=()=>{
    Timetable.unpin(data,data.courses[btn.dataset.unpin].id);compute();
  });
  document.querySelectorAll('[data-remove]').forEach(btn=>btn.onclick=()=>globalThis.catalogUI.remove(+btn.dataset.remove));
  document.querySelectorAll('[data-course-edit]').forEach(btn=>btn.onclick=()=>ManualUI.open({courseIndex:+btn.dataset.courseEdit}));
  document.querySelectorAll('[data-edit]').forEach(btn=>btn.onclick=()=>editSections(Number(btn.dataset.edit)));
  document.querySelectorAll('[data-index]').forEach(el=>el.onchange=()=>{
    const id=data.courses[el.dataset.index].id;
    locked.delete(id);excluded.delete(id);
    if (el.value==='lock') locked.add(id);
    if (el.value==='exclude') {excluded.add(id);Timetable.unpin(data,id);}
    compute();
  });
  $('passed').innerHTML=data.completed.map(c=>tag(c.category,c.name+' · '+c.credits)).join('')||'暂无已修课程';
}
function editSections(index,newCourse=null) {
  const c=newCourse||data.courses[index];
  const form=`<p>每行一个教学班，依次填写班号 | 教师 | 地点 | 上课时段 | 考试 | 起止周。最后一栏可省略。</p>
    <p>示例　01 | 张老师 | 理教 201 | 1:3-4,3:5-6双 | 无 | 1-16<br>
    表示周一第 3–4 节和双周周三第 5–6 节。上课时段可直接填“慕课”，起止周留空。考试待定留空，已知可写 2027-01-04 09:00-11:00。</p>
    <p>修改过时间、教师或班号的行将转为手动班次。只保留你愿意参加的班次。</p>
    <textarea id="sectionText" rows="7" spellcheck="false" aria-label="教学班列表"></textarea>
    <p>编辑后请在“我的课表”点击“确定选课”写入课表记忆，或点击“下载备份”保留排课设置。</p>`;
  dialog('教学班 · '+c.name,form,[['取消',closeDialog],['保存并重新排课',()=>{
    const rows=$('sectionText').value.split(/\r?\n/).filter(v=>v.trim());
    const sections=rows.map((line,i)=>{
      const fields=line.split(/[|｜]/).map(x=>x.trim());
      if (fields.length!==5&&fields.length!==6) throw Error('第 '+(i+1)+' 行应有五或六项。');
      const [id,teacher,room,schedule,exam,weeks='']=fields;
      const {slots,parity,mooc}=Timetable.readSlots(schedule);
      const prev=c.sections.find(s=>s.id===id);
      const unchanged=prev&&(prev.teacher||'')===teacher&&(prev.weeks||'')===weeks&&
        JSON.stringify(slots)===JSON.stringify(prev.slots)&&parity.every((flag,i)=>flag===(prev.parity?.[i]||''));
      return {...(unchanged?prev:{}),id,teacher:teacher||undefined,room:room||undefined,slots,parity,mooc,exam,weeks};
    });
    const next=structuredClone(data);
    if (newCourse) next.courses.push({...c,sections});
    else {
      next.courses[index].sections=sections;
      if(c.fixedSection&&!sections.some(s=>s.id===c.fixedSection)) Timetable.unpin(next,c.id);
    }
    CourseRules.parse(next,policy);data=next;
    closeDialog(); compute();
    if (newCourse) globalThis.catalogUI.switchPane(true);
  },'primary']]);
  $('sectionText').value=c.sections.map(s=>[s.id,s.teacher,s.room,s.mooc?'慕课':s.slots.map(([d,a,b],i)=>d+':'+a+'-'+b+(s.parity?.[i]||'')).join(','),s.exam,s.weeks].join(' | ')).join('\n');
}
function renderDegree() {
  const memory=globalThis.memoryUI?.degree();
  renderEnglishProgress(memory);
  const track=ChemPlan.tracks[data.track];
  const block = track?track.required.map(c=>esc(c.name)+' '+c.credits+' 学分').join('、'):'';
  const terms=['大一上','大一下','大二上','大二下','大三上',...(track?.extra?.length?['深圳']:[])];
  const guide=terms.map(t=>'<tr><td>'+t+'</td><td>'+CourseRules.reference(data).filter(c=>c.term===t).map(c=>esc(c.name)+' ('+c.credits+')').join('、')+'</td></tr>').join('');
  $('degree').innerHTML=track?`<p>依据《北京大学本科培养方案（2026）理科卷》第 ${track.page} 页起。毕业总学分基准 139，专业必修 ${track.needs.专业核心+24} 学分（含论文），专业选修 ${track.needs.专业选修} 学分，自主选修 ${track.needs.自主选修} 学分。公共基础为 43–49 学分，英语不足 8 学分的差额由选修补齐。</p>
    ${block?'<p><b>计入专业选修的方向必修</b>　'+block+'</p>':''}
    <details><summary>查看专业基础、核心与信息科学课程安排</summary><div class="scroll"><table>${guide}</table></div>
    <p>括号内为学分。零学分上机与对应理论课一同排课。「今日化学」在本方向表内列为${track.todayRequired?'必修':'任选'}。建议学期由个人计划落实为本学期要求。</p></details>
    <details><summary>还需人工核对的要求</summary><p>通识四个系列各至少 2 学分，至少 1 门通识核心课，院内通识课不能充抵。思政选择性必修、国家安全教育和心理健康课若兼属其他模块，学分不重复累计，总学分可能获减免，需核对认定结果。另请核实劳动教育 32 学时、体育必选项目、英语免修及选修补足、替代课、P/NP 限制与论文类型。按综合型论文 6 学分估算，暂不处理特殊认定。</p></details>`:'<p>自定义模式只应用个人文本规则和教务选课规定。切换方向将重新计算毕业进度。</p>';
  if(memory) globalThis.memoryUI.renderRequirements(memory);
  $('sources').innerHTML=`<p>普通本科生主修每学期 ${policy.min}–${policy.max} 学分。每学期体育课最多 ${policy.maxPE} 门，毕业体育需 ${policy.graduationPE} 学分。过滤已通过课程，检查上课和已知考试时段冲突。</p><p>适用于普通主修情形。未包括超学分审批、双专业、特殊学籍或其他例外。</p>
    ${policy.sources.map(s=>'<p><a href="'+esc(s.url)+'" target="_blank" rel="noreferrer">'+esc(s.title)+' ↗</a></p>').join('')}
    <p>校规快照 · ${new Date(policy.fetchedAt).toLocaleString('zh-CN')}</p>`;
}
function dialog(title,body,actions) {
  $('dialogTitle').textContent=title;
  $('dialogContent').innerHTML=body;
  $('dialogActions').replaceChildren();
  message('dialogError');
  for (const [text,fn,kind='outline'] of actions) {
    const btn=document.createElement('button');
    btn.textContent=text;btn.className=kind;
    btn.onclick=async()=>{try {await fn();} catch(e) {message('dialogError',e.message);}};
    $('dialogActions').append(btn);
  }
  $('dialog').showModal();
}
const closeDialog=()=>$('dialog').close();
$('close').onclick=closeDialog;
$('setBusy').onclick=()=>{
  let html='<div id="matrix"><span>节次</span>'+days.map(x=>'<span>'+x+'</span>').join('');
  for (let a=1;a<=12;a++) {
    html+='<span>'+a+'</span>';
    for (let d=1;d<=7;d++) html+=`<button data-key="${d},${a}" title="${days[d-1]} 第 ${a} 节" class="${busy.some(x=>x[0]===d && x[1]===a)?'on':''}"></button>`;
  }
  const sync=()=>document.querySelectorAll('#matrix button').forEach(b=>{
    b.textContent=b.classList.contains('on')?'禁排':'·';
    b.setAttribute('aria-pressed',b.classList.contains('on'));
    b.setAttribute('aria-label',b.title);
  });
  dialog('禁排时段','<p>点选无法上课的节次。这些时间会被严格排除。</p>'+html+'</div>',[
    ['清空',()=>{document.querySelectorAll('#matrix .on').forEach(b=>b.classList.remove('on'));sync();}],
    ['应用并排课',()=>{
      busy=[...document.querySelectorAll('#matrix .on')].map(b=>{const [d,a]=b.dataset.key.split(',').map(Number);return [d,a,a];});
      closeDialog();compute();
    },'primary']]);
  document.querySelectorAll('#matrix button').forEach(b=>b.onclick=()=>{b.classList.toggle('on');sync();});
  sync();
};
function download(name,text,type) {
  const url=URL.createObjectURL(new Blob([text],{type}));
  const a=document.createElement('a');
  a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),3000);
}
$('export').onclick=()=>{
  const p=currentPlan();
  if (!p||p.gapsPending) return;
  const csvCell=s=>{
    let v=String(s??'');
    if (/^\s*[=+@-]/.test(v)) v="'"+v;
    return '"'+v.replaceAll('"','""')+'"';
  };
  const rows=[['课号','课程','类别','学分','班号','教师','教室','上课节次与周次','考试','数据来源','核对状态']];
  for (const {course:c,section:s} of p.items)
    rows.push([c.id,c.name,CollegeEnglish.label(c),c.credits,s.id,s.teacher,s.room,when(s),s.exam||'待定',s.source||'手动录入',Timetable.status(data,c,s)]);
  for(const a of data.activities||[])
    rows.push(['',a.name,'固定事务','','','',a.room,when(a),'','手动录入','占用时间']);
  rows.push(['','总学分','',p.credits]);
  download('CourseCraft-'+ 'ABC'[current]+'.csv','\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8');
};
function formatted(obj) {
  return JSON.stringify(obj,null,2).replace(/\[\s+(\d+),\s+(\d+),\s+(\d+)\s+\]/g,'[$1,$2,$3]');
}
function manage() {
  const body=`<p>可直接编辑下方 JSON，或选取一份本地文件。先下载模板再修改也可以。每个上课时段写成 [星期, 起始节, 结束节]，如 [2,5,8] 表示周二第 5–8 节。</p>
    <p>应用后将恢复文件中的候选、固定事务、锁定、排除和禁排，重置学分与时间偏好并重新排课。历年记录请在“课表记忆”中导入。</p>
    <p><input id="chooseFile" type="file" accept=".json" style="max-width:100%"></p>
    <textarea id="json" rows="14" aria-label="课程数据 JSON" spellcheck="false"></textarea>`;
  let imported='';
  dialog('编辑或导入课程资料',body,[
    ['大一上示例',()=>{$('json').value=formatted(CourseDemo);}],
    ['大二上示例',()=>{$('json').value=formatted(SophomoreDemo);}],
    ['下载 JSON',()=>savedUI.downloadCandidates(JSON.parse($('json').value))],
    ['应用数据',()=>{
      const raw=JSON.parse($('json').value);
      const next=SavedPlans.readCandidates(raw,policy);
      savedUI.detach();data=next.data;
      sample=[CourseDemo,SophomoreDemo].some(v=>JSON.stringify(raw)===JSON.stringify(v));
      $('planInput').value=data.plan;$('localSearch').value='';message('planError');
      const fromFile=imported===$('json').value;
      closeDialog();memoryUI.target(StudyMemory.suggest(data));reset(next);setPage('schedule');
      if(fromFile||sample) savedUI.keep();
    },'primary']
  ]);
  $('json').value=formatted(savedUI.candidates());
  $('chooseFile').onchange=async e=>{
    const file=e.target.files[0];if (!file) return;
    if (file.size>2e6) return message('dialogError','文件需小于 2 MB。');
    try {imported=formatted(JSON.parse(await file.text()));$('json').value=imported;message('dialogError');}
    catch {message('dialogError','请使用 UTF-8 编码的 JSON 文件。');}
  };
}
$('matchAutumn').onclick=()=>{
  dialog('匹配 2026 秋季班次',`<p>从<a href="https://dean.pku.edu.cn/service/web/courseSearch.php" target="_blank" rel="noreferrer">北大课表查询</a>选 26–27 学年第 1 学期，复制带表头的结果。也可每行填写课号 | 班号 | 起止周 | 上课时间 | 教师 | 地点。网课的上课时间填“慕课”，起止周可留空。</p>
    <textarea id="autumnRows" aria-label="教务课表" rows="8" placeholder="课号 | 班号 | 起止周 | 2:1-2,5:3-4 | 教师 | 地点"></textarea>
    <p>按课号替换该课全部班次。请一次粘贴同一门课所有可选班次。高数 B 与习题课、计算概论 B 与上机请分别成对导入。同一班次的多个时段请写在同一行。其他课程保留原记录。</p>`,
    [['取消',closeDialog],['匹配并重新排课',()=>{
      const {next,count,courses}=Catalog.matchAutumn(data,$('autumnRows').value);
      CourseRules.parse(next,policy);
      data=next;sample=false;closeDialog();displayWeek=0;compute();
      if(!result?.issues.length&&result&&!result.stats.limited) message('message','已匹配 '+courses+' 门课的 '+count+' 个教学班，未导入的课仍需核对。');
    },'primary']]);
};
$('termEdit').onclick=$('termSummary').onclick=$('termPlanEdit').onclick=openTerm;
$('manage').onclick=$('changeData').onclick=manage;
$('localSearch').oninput=renderCatalog;
$('reset').onclick=()=>{Timetable.unpin(data);for(const c of data.courses) delete c.removed;reset();};
$('generate').onclick=()=>{compute();$('scheduleCard').scrollIntoView({behavior:'smooth',block:'nearest'});};
for (const id of ['min','max','target','exact','finalTerm','currentOnly',...Object.keys(prefs)]) $(id).onchange=compute;
$('major').onchange=()=>{
  let next=structuredClone(data); next.track=$('major').value;
  for (const c of next.courses) {
    const row=Catalog.byId.get(c.id);
    if (row && c.fromCatalog && !c.manualCategory) c.category=Catalog.category(row,next.track);
  }
  // 往期已修课先按新方向归类，否则会被当成类别不符而拒绝切换。
  try {
    next=memoryUI.planningData(next);
    CourseRules.parse(next,policy);data=next;message('planError');compute();
  }
  catch(e) {$('major').value=data.track||'';message('planError',e.message);}
};
$('applyPlan').onclick=()=>{
  const next={...data,plan:$('planInput').value};
  try {
    const rules=CourseRules.parse(next,policy);
    // 仅让尚未改过的建议值跟随培养方案，保留用户的精确学分和自定区间。
    const prev=result?.rules&&CourseSolver.creditLimits(result.rules);
    if (prev&&!$('exact').checked&&Object.keys(prev).every(k=>$(k).valueAsNumber===prev[k]/100))
      setCreditDefaults(rules);
    data=next;message('planError');
    compute();setPage('schedule');
  } catch(e) {message('planError','未应用，仍保留上次成功解析的规则。'+e.message);}
};
$('refresh').onclick=async()=>{
  if (location.protocol==='file:') return message('fetchStatus','当前是离线页面。请先下载自己的 JSON，再双击项目中的 update.cmd 联网更新规则。');
  $('refresh').disabled=true;message('fetchStatus','正在核对两份教务文件…');
  try {
    const r=await fetch('/refresh',{method:'POST'});
    if (!r.ok) throw Error(await r.text());
    policy=await r.json();compute();message('fetchStatus','已同步并保存教务规则快照，课表已重算。');
  } catch(e) {message('fetchStatus','保留现有规则。'+e.message);}
  finally {$('refresh').disabled=false;}
};
$('planInput').value=data.plan;
if (location.protocol==='file:') $('refresh').textContent='如何更新规定';
compute();
