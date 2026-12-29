'use strict';
// 换班、改选、删除、加课共用同一条提交与撤销路径。
function commitPlanEdit(change,action,summary) {
  const before={data,result,current,displayWeek,draftPlan,locked,excluded};
  data=change.next;
  locked=change.lock??locked;
  excluded=change.exclude??excluded;
  closeDialog();
  compute(change.preferred);
  const section=change.added?.section||change.changes?.[0].to||change.section;
  if(section&&!section.mooc&&displayWeek&&!section.slots.some((_,i)=>Timetable.active(section,i,displayWeek))) {
    const first=Timetable.range(section)[0];
    displayWeek=section.slots.some((_,i)=>Timetable.active(section,i,first))?first:first+1;
    renderPlan();
  }
  const bar=$('switchStatus'),undo=document.createElement('button');
  undo.className='link';undo.textContent='撤销'+action;
  undo.onclick=()=>{
    ({data,locked,excluded,displayWeek}=before);
    compute(before.draftPlan,before.result?before:null);
  };
  const notice=document.createElement('span');
  notice.textContent=summary;
  bar.replaceChildren(notice,undo);bar.hidden=false;
}
function gapNotice(gaps) {
  return gaps.length?'<div class="gapNotice">将保留为待补选草稿，补齐后可导出。<br>'+esc(gaps.join('、'))+'</div>':'';
}
function confirmCourseDrop(id) {
  const plan=currentPlan();
  const edit=PlanEdit.start(data,plan,policy,getOptions(),{drop:id});
  const {course:c,section:s}=edit.old,after=edit.without;
  const text=c.name+' '+s.id+' 班';
  const note=(locked.has(id)||c.fixedSection)?'这门课的锁定和班次固定也会解除。':'';
  const body='<div class="activeClass"><b>'+esc(text)+' · '+esc(c.credits)+' 学分</b><div>'+esc(when(s))+'</div></div>'+
    '<p>总学分 '+plan.credits+' → <b>'+after.credits+'</b>。其余课程和班次保持不变。'+note+'</p>'+
    gapNotice(after.gaps)+'<p>重新排课时会跳过此课，可从空白格重新加课，或在“我的候选”中恢复。</p>';
  closeDialog();
  dialog('确认删除这门课？',body,[
    ['返回',()=>{closeDialog();showItem(edit.old);}],
    ['改选其他课',()=>openCoursePicker({drop:id})],
    ['确认删除',()=>commitPlanEdit(edit.prepare(),'删除','已删除 '+text+' · 总学分 '+plan.credits+' → '+after.credits),'primary dangerFill']
  ]);
  $('dialog').scrollTop=0;
}
function openCoursePicker(request={}) {
  const plan=currentPlan(),options=getOptions();
  const edit=PlanEdit.start(data,plan,policy,options,request);
  const {old,slot}=edit,rows=edit.list();
  const action=old?'改选':'加课';
  const title=slot?days[slot.day-1]+'第 '+slot.period+' 节 · 可选课程':old?'改选其他课':'补选课程';
  const context=slot?(slot.week?'第 '+slot.week+' 周 · ':'')+Timetable.clock([slot.day,slot.period,slot.period])+' · 班次包含所点节次':
    old?'替换 '+old.course.name+' '+old.section.id+' 班（'+old.course.credits+' 学分）':plan.gapsPending?.join('、')||'从课程库添加班次';
  const selectOptions=(values,unit='')=>values.map(v=>'<option value="'+esc(v)+'">'+esc(v)+unit+'</option>').join('');
  const cats=[...new Set(rows.map(x=>x.course.category))].sort((a,b)=>a.localeCompare(b,'zh'));
  const grades=[...new Set(rows.filter(x=>CollegeEnglish.level(x.course)).map(x=>CollegeEnglish.label(x.course)))].sort();
  const credits=[...new Set(rows.map(x=>String(x.course.credits)))].sort((a,b)=>a-b);
  const complete=rows.some(row=>!row.gaps.length);
  const hasGaps=rows.some(row=>row.gaps.length);
  const body='<div class="pickContext">'+esc(context)+' · 当前 '+plan.credits+' 学分，上限 '+edit.max+' 学分</div>'+
    '<div class="pickFilters"><input id="pickSearch" type="search" aria-label="搜索可选课程" placeholder="课名、课号、教师或院系">'+
    '<select id="pickCategory" aria-label="按类别筛选"><option value="">全部类别</option>'+selectOptions(cats)+selectOptions(grades)+'</select>'+
    '<select id="pickCredits" aria-label="按学分筛选"><option value="">全部学分</option>'+selectOptions(credits,' 学分')+'</select></div>'+
    '<div class="pickMeta"><b id="pickCount" aria-live="polite"></b>'+
    (old?'<label><input type="checkbox" id="pickOverlap"> 与原时段有重合</label>':'')+
    (hasGaps&&complete?'<label><input type="checkbox" id="pickComplete" checked> 仅看无需补选的班次</label>':'')+'</div>'+
    (!complete&&hasGaps?'<div class="gapNotice">一次选择还不能补齐要求，可先选入草稿，再继续补选。</div>':'')+
    '<div id="pickList" role="radiogroup" aria-label="可选教学班"></div>'+
    '<div class="pickPager" id="pickPager"><button class="link" id="pickPrev">上一页</button><span id="pickPage"></span><button class="link" id="pickNext">下一页</button></div>'+
    '<div id="pickPreview" aria-live="polite"></div>';
  let preview=null,filtered=[],offset=0;
  const size=12;
  function apply() {
    if(!preview) return;
    const {course:c,section:s}=preview.added;
    const label=old?'已将 '+old.course.name+' 改选为 ':'已加入 ';
    commitPlanEdit(preview,action,label+c.name+' '+s.id+' 班 · 总学分 '+plan.credits+' → '+preview.preferred.credits);
  }
  closeDialog();
  dialog(title,body,[[old?'返回':'取消',()=>{closeDialog();if(old) showItem(old);}],['确认'+action,apply,'primary']]);
  if(slot) {
    const add=document.createElement('button');
    add.className='link';add.id='manualAtSlot';add.textContent='＋ 手动添加课程或事务';
    add.onclick=()=>{closeDialog();ManualUI.open({slot});};
    $('dialogContent').querySelector('.pickContext').append(add);
  }
  $('dialog').scrollTop=0;
  const confirm=$('dialogActions').querySelector('.primary'),list=$('pickList'),info=$('pickPreview');
  function resetPreview() {
    preview=null;confirm.disabled=true;message('dialogError');
    info.textContent=filtered.length?'选中班次可预览学分和早八变化。已检查全部上课时段及已知考试。':'';
  }
  function pageRows() {
    resetPreview();
    $('pickCount').textContent=new Set(filtered.map(x=>x.course.id)).size+' 门课 · '+filtered.length+' 个班次';
    $('pickPager').hidden=filtered.length<=size;
    $('pickPage').textContent=(1+offset/size)+' / '+Math.ceil(filtered.length/size);
    $('pickPrev').disabled=offset===0;$('pickNext').disabled=offset+size>=filtered.length;
    const html=filtered.slice(offset,offset+size).map(({course:c,section:s,unit,gaps},i)=>{
      const source=s.source===Timetable.history?(CollegeEnglish.archive.has(c.id)?'仅见于往年目录 · 2025 秋参考':'2025 秋参考 · 待核对'):s.source||'手动录入';
      const detail=[c.id,unit,s.room,source,s.flags,s.exam?'考试 '+s.exam:'考试待定'].filter(Boolean).join(' · ');
      return '<label class="switchOption"><input type="radio" name="pickClass" value="'+(offset+i)+'">'+
        '<span class="switchInfo"><span class="row"><strong>'+esc(c.name)+' · '+esc(s.id)+' 班 · '+esc(s.teacher||'教师待定')+'</strong>'+
        tag(c.category,CollegeEnglish.label(c)+' · '+c.credits+' 学分')+'</span><span>'+esc(when(s))+'</span>'+
        '<small>'+esc(detail)+'</small>'+(gaps.length?'<small class="pickGap">待补选 · '+esc(gaps.join('、'))+'</small>':'')+'</span></label>';
    }).join('');
    let empty=rows.length?'没有符合筛选条件的班次，请修改关键词或筛选条件。':'没有符合当前学分上限和时间限制的班次。';
    if(!rows.length&&options.currentOnly) empty+='已排除历史班次，可先录入本学期教学班。';
    if(!rows.length&&slot) empty+='可试试其他空白格，或点已有课程改选。';
    if(data.courses.length>=80) empty+='候选已满，请先移除不需要的候选。';
    list.innerHTML=html||'<div class="noMatch">'+empty+'</div>';
    list.scrollTop=0;
  }
  function filter() {
    const q=Catalog.norm($('pickSearch').value).replaceAll('星期','周');
    const cat=$('pickCategory').value,credit=$('pickCredits').value;
    filtered=rows.filter(({course:c,section:s,unit,overlap,gaps})=>
      (!cat||c.category===cat||CollegeEnglish.label(c)===cat)&&(!credit||String(c.credits)===credit)&&
      (!$('pickComplete')?.checked||!gaps.length)&&(!$('pickOverlap')?.checked||overlap)&&
      (!q||Catalog.norm([c.id,c.name,CollegeEnglish.label(c),unit,s.teacher,s.room,when(s)].join(' ')).includes(q)));
    offset=0;pageRows();
  }
  $('pickSearch').oninput=filter;
  for(const id of ['pickCategory','pickCredits','pickOverlap','pickComplete']) if($(id)) $(id).onchange=filter;
  $('pickPrev').onclick=()=>{offset-=size;pageRows();};
  $('pickNext').onclick=()=>{offset+=size;pageRows();};
  list.onchange=e=>{
    resetPreview();
    const selected=filtered[Number(e.target.value)];
    try {
      preview=edit.prepare(selected);
      const after=preview.preferred;
      info.innerHTML='<b>'+esc(selected.course.name)+' '+esc(selected.section.id)+' 班</b> · 总学分 '+plan.credits+' → '+after.credits+
        ' · 早八 '+plan.early+' → '+after.early+' 天 · 其余班次不变'+gapNotice(after.gapsPending||[])+' '+ReviewUI.anchor(selected.course);
      confirm.disabled=false;
    } catch(error) {message('dialogError',error.message);}
  };
  filter();
}
