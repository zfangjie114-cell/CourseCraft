'use strict';
// 课程进入本学期候选。固定事务独立保存，只提供按周的时间约束。
globalThis.ManualUI=(()=>{
  const R=CourseRules,T=Timetable;
  const options=(values,chosen)=>values.map(v=>'<option'+(v===chosen?' selected':'')+'>'+esc(v)+'</option>').join('');
  const field=(key,label,value='',placeholder='',attrs='')=>'<label>'+label+'<input id="manual'+key+'" maxlength="100" value="'+esc(value)+'" placeholder="'+esc(placeholder)+'" '+attrs+'></label>';
  const v=key=>$('manual'+key).value.trim();
  const periodOptions=Array.from({length:12},(_,i)=>'<option value="'+(i+1)+'">第 '+(i+1)+' 节</option>').join('');
  function addSlot([d,a,b],parity='') {
    const row=document.createElement('div');
    row.className='manualSlot';
    row.innerHTML='<select aria-label="星期">'+days.map((day,i)=>'<option value="'+(i+1)+'">'+day+'</option>').join('')+'</select>'+
      '<select aria-label="开始节次">'+periodOptions+'</select><span>至</span>'+
      '<select aria-label="结束节次">'+periodOptions+'</select>'+
      '<select aria-label="单双周"><option value="">每周</option><option value="单">单周</option><option value="双">双周</option></select>'+
      '<button class="link danger" aria-label="移除时段">移除</button>';
    const [day,from,to,cycle]=row.querySelectorAll('select');
    day.value=d;from.value=a;to.value=b;cycle.value=parity;
    from.onchange=()=>{if(+to.value<+from.value) to.value=Math.min(+from.value+1,12);};
    row.querySelector('button').onclick=()=>{
      if($('manualSlots').childElementCount===1) return message('dialogError','至少保留一个固定时段。网课请选择“慕课”。');
      row.remove();
    };
    $('manualSlots').append(row);
  }
  function schedule(mooc) {
    if(mooc) return {mooc:true,slots:[],parity:[],weeks:''};
    const slots=[],parity=[];
    for(const line of $('manualSlots').children) {
      const [d,a,b,p]=[...line.querySelectorAll('select')].map(s=>s.value);
      slots.push([+d,+a,+b]);parity.push(p);
    }
    const value={slots,parity,weeks:v('Weeks')};
    R.mask(slots);T.termMask(value,R.hours);
    return value;
  }
  function render(p) {
    const strip=$('manualStrip');
    const online=(p?.items||[]).map(({section:s,course:c},i)=>!s.mooc?'':
      '<button data-online="'+i+'"><strong>'+esc(c.name)+'</strong> · '+esc(c.credits)+' 学分'+(s.teacher?' · '+esc(s.teacher):'')+'</button>').join('');
    const events=(data.activities||[]).map((a,i)=>'<button class="chipEvent" data-activity="'+i+'">'+
      esc(a.name)+' · '+esc(when(a,false))+'</button>').join('');
    const unselected=data.courses.map((c,i)=>c.manual&&!c.removed&&!p?.items.some(x=>x.course.id===c.id)?
      '<button data-manual-candidate="'+i+'">'+esc(c.name)+' · '+esc(c.credits)+' 学分</button>':'').join('');
    strip.innerHTML=[['慕课 · 不占时段',online],['固定事务',events],['手动候选 · 未选入',unselected]].map(([label,items])=>
      items?'<div class="manualLine"><b>'+label+'</b>'+items+'</div>':'').join('');
    strip.hidden=!strip.childElementCount;
  }
  function activityChange(index,value) {
    const next=structuredClone(data);
    const list=next.activities??=[];
    if(value) list[index??list.length]=value;
    else list.splice(index,1);
    R.activityMask(list);
    if(!list.length) delete next.activities;
    return {next,lock:new Set(locked),exclude:new Set(excluded)};
  }
  function courseChange(index,sid,meeting) {
    const next=structuredClone(data),lock=new Set(locked),exclude=new Set(excluded);
    const prev=next.courses[index];
    const name=v('Name'),id=v('Id')||'自录-'+name.replace(/\s+/g,'').slice(0,97);
    const category=v('Category')==='自定义类别'?v('Other'):v('Category');
    if(!category||category==='固定事务') throw Error('请填写课程的学分归类。占用时间的安排请使用“固定事务”。');
    if(next.courses.some((c,i)=>i!==index&&(c.id===id||c.name===name)))
      throw Error('候选中已有相同课号或课程名称。请在“我的候选”中编辑课程或增加教学班。');
    if(next.completed.some(c=>c.id===id)) throw Error('此课号已修通过，请核对已修记录。');
    const section={...meeting,id:v('Section')||'01',teacher:v('Teacher')||undefined,
      room:v('Room')||undefined,exam:v('Exam')};
    const sections=prev?prev.sections.map(s=>s.id===sid?section:s):[section];
    const course={...prev,id,name,manual:true,category,credits:R.units(v('Credits'))/100,sections};
    if(category==='大学英语') course.englishLevel=v('Level');
    else delete course.englishLevel;
    if(prev) {
      lock.delete(prev.id);exclude.delete(prev.id);
      if(prev.fixedSection===sid) course.fixedSection=section.id;
      delete course.removed;
    }
    if($('manualLock').checked) lock.add(id);
    else delete course.fixedSection;
    next.courses[index??next.courses.length]=course;
    return {next,lock,exclude,course,section};
  }
  // 先逐一核验原班次，只有冲突或超学分时才提出更换方案。
  function prepare(change,index,sid) {
    const {next,lock,exclude,course,section}=change;
    R.parse(next,policy);
    const plan=currentPlan();
    if(!plan) return '';
    const state=savedUI.capture();
    const refs=state.plans[state.current];
    if(course) {
      const item=refs.find(x=>x[0]===data.courses[index]?.id);
      if(item) {item[0]=course.id;if(item[1]===sid) item[1]=section.id;}
      else if(lock.has(course.id)) refs.push([course.id,section.id]);
    }
    const form={...state.form,lock:[...lock],exclude:[...exclude]};
    for(const draft of state.draft?[false,true]:[false]) {
      try {
        const same=SavedPlans.restore({...state,draft,form,data:next,plans:[refs],current:0},policy,prefs);
        change.preferred=same.draft||same.result.plans[0];
        return '';
      } catch {}
    }
    const trial=CourseSolver.solve(next,policy,{...getOptions(),lock:[...lock],exclude:[...exclude]});
    const first=trial.plans[0];
    if(!first) return '保存后暂无可行课表。'+trial.issues.join(' ')+
      (course?' 可取消锁定，先作为候选加入。':' 可调整事务时间或课程安排。');
    const changed=plan.items.filter(x=>!first.items.some(y=>x.course.id===y.course.id&&x.section.id===y.section.id));
    const added=first.items.filter(y=>!plan.items.some(x=>x.course.id===y.course.id&&x.section.id===y.section.id));
    const names=items=>items.map(x=>x.course.name+' '+x.section.id+' 班').join('、');
    return '原课表需要调整。'+(changed.length?'移出或换班：'+names(changed)+'。':'')+
      (added.length?'选入：'+names(added)+'。':'')+'调整后共 '+first.credits+' 学分。';
  }
  function open({courseIndex,sectionId,activityIndex,slot,history}={}) {
    const course=data.courses[courseIndex],activity=history?.item||data.activities?.[activityIndex];
    const s=activity||course?.sections.find(x=>x.id===(sectionId||course.fixedSection))||course?.sections[0];
    const editing=!!(course||activity);
    const cats=[...new Set(['自主选修','通识','专业选修','专业基础','专业核心','体育','大学英语',
      ...Object.keys(ChemPlan.tracks[data.track]?.needs||{}),...data.courses.map(c=>c.category),'待认定','自定义类别'])];
    const body='<div id="manualForm">'+
      (editing||history?'':'<div class="manualKind"><label><input type="radio" name="manualType" id="typeCourse" checked> 课程</label>'+
        '<label><input type="radio" name="manualType" id="typeActivity"> 固定事务</label></div>')+
      '<p id="manualHelp"></p><div class="manualFields"><label><span id="manualTitle">课程名称</span>'+
      '<input id="manualName" maxlength="100" value="'+esc(activity?.name||course?.name)+'"></label>'+
      field('Room','地点（选填）',s?.room,'教室或会议室')+'</div>'+
      '<div id="manualCourse" class="manualFields">'+
      field('Id','课号（选填）',course?.id,'留空时按名称生成')+
      '<label>学分归类<select id="manualCategory">'+options(cats,course?.category||'自主选修')+'</select></label>'+
      field('Other','自定义类别',undefined,'填写学分归类')+
      '<label>大学英语级别<select id="manualLevel"><option value="">自动识别</option>'+
        options(['A','B','C','C+','Y'],CollegeEnglish.level(course||{}))+'</select></label>'+
      field('Credits','学分',course?.credits??'2','','type="number" step="0.01" min="0"')+
      field('Teacher','授课教师（选填）',s?.teacher)+field('Section','班号',s?.id||'01')+
      '<label>上课方式<select id="manualMode"><option value="time">固定时段</option><option value="mooc">慕课</option></select></label></div>'+
      '<div id="manualTime"><div class="row flexible"><b>占用时段</b><button class="link" id="addManualSlot">＋ 添加时段</button></div>'+
      '<div id="manualSlots"></div><div class="manualWeeks">'+field('Weeks','起止周',s?.weeks,'留空为全学期，如 1-16')+
      '<small>同一安排的多个时段共用起止周。</small></div></div>'+
      '<p id="manualOnline" class="archiveNotice" hidden>慕课不占课表格子，正常计入学分。若有统一考试，仍会检查考试冲突。</p>'+
      '<div id="manualCourseOptions">'+field('Exam','考试（选填）',s?.exam,'待定留空，免试填“无”，或填 2027-01-04 09:00-11:00')+
      '<label class="manualLock"><input id="manualLock" type="checkbox" '+
        ((course?locked.has(course.id)||course.fixedSection:page==='schedule')?'checked':'')+'> 锁定这门课，排课时必须选入</label></div></div>';
    const event=()=>!!history||!!activity||!!$('typeActivity')?.checked;
    let pending;
    const reset=()=>{
      pending=null;message('dialogError');
      $('dialogActions').lastElementChild.textContent=history?'保存事务':event()?'保存事务':$('manualLock').checked?'保存并排课':'加入候选并排课';
    };
    const update=()=>{
      reset();
      const isEvent=event(),online=!isEvent&&v('Mode')==='mooc';
      $('manualTitle').textContent=isEvent?'事务名称':'课程名称';
      $('manualName').placeholder=isEvent?'例如学工值班、课题组组会':'填写课程名称';
      $('manualHelp').textContent=isEvent?'固定事务会占用相应时段，不计课程数和学分。':
        '手动录入本学期课程。有正式课号时请填写，方便跨学期识别和核对学分。';
      $('manualCourse').hidden=$('manualCourseOptions').hidden=isEvent;
      $('manualTime').hidden=online;$('manualOnline').hidden=!online;
      $('manualOther').parentElement.hidden=v('Category')!=='自定义类别';
      $('manualLevel').parentElement.hidden=v('Category')!=='大学英语';
    };
    const finish=(change,action,label)=>{
      commitPlanEdit(change,action,label+' · 点击“确定选课”记入学期');
      setPage('schedule');
    };
    function save() {
      if(pending) return pending();
      const name=v('Name');
      if(!name) throw Error(event()?'请填写事务名称。':'请填写课程名称。');
      const meeting=schedule(!event()&&v('Mode')==='mooc');
      const item={name,room:v('Room'),...meeting};
      if(history) return history.apply(item);
      const change=event()?activityChange(activityIndex,item):courseChange(courseIndex,s?.id,meeting);
      const warning=prepare(change,courseIndex,s?.id);
      const apply=()=>finish(change,editing?'修改':'添加',(editing?'已修改':'已添加')+name);
      if(!warning) return apply();
      pending=apply;message('dialogError',warning);
      $('dialogActions').lastElementChild.textContent='确认保存并重排';
      $('dialogError').scrollIntoView({block:'nearest'});
    }
    const actions=[['取消',closeDialog]];
    if(activity) actions.push(['删除事务',()=>{
      pending=()=>{
        if(history) return history.apply(null);
        const change=activityChange(activityIndex,null);
        prepare(change);
        finish(change,'删除','已删除'+activity.name);
      };
      message('dialogError','确定删除「'+activity.name+'」并释放对应时段？');
      $('dialogActions').lastElementChild.textContent='确认删除';
    },'outline danger']);
    if(course) actions.push(['移出候选',()=>{closeDialog();catalogUI.remove(courseIndex);},'outline danger']);
    actions.push(['保存',save,'primary']);
    dialog(activity?'修改固定事务':history?'补录固定事务':course?'修改手动课程':'手动添加',body,actions);
    $('manualMode').value=s?.mooc?'mooc':'time';
    if(s?.slots.length) s.slots.forEach((x,i)=>addSlot(x,s.parity?.[i]||''));
    else addSlot(slot?[slot.day,slot.period,Math.min(12,slot.period+1)]:[1,1,2]);
    $('addManualSlot').onclick=()=>addSlot([1,1,2]);
    $('manualForm').oninput=reset;
    $('manualForm').onchange=update;
    $('manualForm').onclick=e=>{if(e.target.closest('button')) reset();};
    update();$('dialog').scrollTop=0;$('manualName').focus();
  }
  document.querySelectorAll('[data-open-manual]').forEach(b=>b.onclick=()=>open());
  $('schedule').addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(!b) return;
    if(b.hasAttribute('data-online')) showItem(currentPlan().items[+b.dataset.online]);
    if(b.hasAttribute('data-activity')) open({activityIndex:+b.dataset.activity});
    if(b.hasAttribute('data-manual-candidate')) open({courseIndex:+b.dataset.manualCandidate});
  });
  render(currentPlan());
  return {open,render};
})();
