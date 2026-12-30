'use strict';
globalThis.memoryUI=(()=>{
  const H=StudyMemory;
  let vault=H.empty(),focus=H.suggest(data),problem='',week=0;
  const options=(list,choice)=>list.map(t=>'<option'+(t===choice?' selected':'')+'>'+esc(t)+'</option>').join('');
  const count=record=>record.rows.length+' 门 · '+H.sum(record.rows)+' 学分'+(record.activities?.length?' · '+record.activities.length+' 项事务':'');
  const courseList=r=>esc([...r.rows.map(x=>x.name+(x.section.mooc?'（慕课）':'')),...(r.activities||[]).map(x=>x.name+'（事务）')].join('、'));
  const file=(name,value)=>download('CourseCraft-'+name+'.json',JSON.stringify(value,null,2),'application/json');
  function read() {
    try {vault=H.read(window.localStorage);problem='';}
    catch(e) {problem='无法读取课表记忆。'+e.message;}
  }
  function sync() {
    const t=$('studyTerm').value,r=vault.records[t],plan=currentPlan();
    let same=false;
    if(r&&plan?.items.length&&!draftPlan) {
      try {same=JSON.stringify(H.rowsOf(plan.items,r.rows))===JSON.stringify(r.rows)&&JSON.stringify(data.activities||[])===JSON.stringify(r.activities||[]);} catch {}
    }
    $('memoryState').textContent=problem?'无法读取记忆':same?'已记入 · 查看课表 ↗':r?'已有 '+count(r)+' ↗':'尚未记入 · 查看记忆 ↗';
    $('memoryState').classList.toggle('different',!!r&&!same);
    $('confirmSelection').disabled=!!problem||!plan?.items.length||!!draftPlan;
    $('confirmSelection').title=problem||(draftPlan?'请先补齐草稿':'保存当前方案到'+t+'，仅用于本地规划');
  }
  function target(t) {
    focus=t;week=0;$('studyTerm').value=t;sync();
  }
  const planningData=source=>problem?source:H.planningData(source,vault);
  function refresh(note='') {
    const next=planningData(data);
    if(next!==data&&!draftPlan) {
      let rebuilt;
      if(currentPlan()) {
        const state=savedUI.capture();
        // 优先保留手选班次，先修条件变化使其不可行时才重新求解。
        try {rebuilt=SavedPlans.restore({...state,data:next,plans:[state.plans[state.current]],current:0},policy,prefs);}
        catch {note+=' 往期成绩有变化，已重新排课。';}
      }
      data=next;compute(null,rebuilt,false);
      globalThis.workspaceUI?.refreshPast();
    } else {
      if(next!==data) note+=' 重新生成方案时会更新往期成绩。';
      sync();renderDegree();
    }
    if(page==='memory') show();
    message('memoryAlert',problem||note);
  }
  function save(changes,expected,term,note,active) {
    try {vault=H.commit(window.localStorage,changes,expected,active);}
    catch(e) {
      if(e.name==='QuotaExceededError') throw Error('存储空间不足，原课表未改动。请先导出备份再清理浏览器存储。');
      throw e;
    }
    focus=term;
    if(changes[$('studyTerm').value]!==undefined) message('saveHint');
    closeDialog();
    refresh(note);
  }
  function confirmSelection() {
    const initial=$('studyTerm').value,expected=vault;
    let state;
    try {state=savedUI.capture();H.capture(state);}
    catch(e) {dialog('暂时无法确定选课','<p>'+esc(e.message)+'</p>',[['关闭',closeDialog]]);return;}
    dialog('确定选课','<label>记入学期　<select id="confirmTerm">'+options(H.terms,initial)+'</select></label>'+
      '<div id="confirmNote"></div><p>仅保存当前方案，计入培养方案的预计学分。此操作不会向教务系统提交选课。</p>',
      [['取消',closeDialog],['确认记入',()=>{
        const term=$('confirmTerm').value;
        const record=H.capture(state,expected.records[term]?.rows);
        save({[term]:record},expected,term,'',term);
        savedUI.detach();savedUI.keep();target(term);workspaceUI.confirmed();
        message('saveHint','已记入'+term+' · '+count(record)+'。可在“课表记忆”中修改课程或标记通过。');
      },'primary']]);
    const preview=()=>{
      const term=$('confirmTerm').value,old=expected.records[term],next=H.capture(state);
      $('confirmNote').innerHTML='<div class="archiveNotice"><b>'+count(next)+'</b><p>'+courseList(next)+'</p></div>'+
        (old?'<div class="warning">将替换'+term+'原有的 '+count(old)+'。相同课号保留修读状态，其他原课程将移除。</div>':'');
      $('dialogActions').lastElementChild.textContent=old?'确认替换':'确认记入';
    };
    $('confirmTerm').onchange=preview;preview();
  }
  function degree() {
    try {return H.progress(data,result?.rules||CourseRules.parse(data,policy),vault);}
    catch(e) {
      $('memoryProgress').textContent='学分暂时无法汇总。'+e.message;
      $('progress').replaceChildren();return null;
    }
  }
  function bars(m) {
    return '<div class="progress">'+m.rows.map(r=>{
      const total=+(r.from+r.add).toFixed(2);
      return '<div><div class="row"><span>'+esc(r.label)+'</span><b>'+total+' / '+r.need+'</b></div>'+
        '<progress aria-label="'+esc(r.label)+'预计进度" max="'+(r.need||1)+'" value="'+Math.min(r.need,total)+'"></progress>'+
        '<small>已通过 '+r.from+' · 已选 '+r.add+' · '+(r.left?'还差 '+r.left:'预计达标')+'</small></div>';
    }).join('')+'</div>'+(m.remaining.length?'<details><summary>预计仍需修读的必修课 · '+m.remaining.length+' 门</summary><p>'+
      esc(m.remaining.map(nameOf).join('、'))+'</p></details>':'');
  }
  function renderRequirements(m) {
    const total=m.rows.find(r=>r.label==='毕业总学分');
    const manual=data.completed.filter(c=>!c.memoryFrom);
    const n=Object.keys(vault.records).length;
    const metrics=[['已通过',m.earned],['已选待结课',+(m.planned-m.earned).toFixed(2)],['预计累计',m.planned]];
    if(total) metrics.push(['预计还差',total.left]);
    $('memoryProgress').innerHTML='<div class="row flexible"><h3>四年学分进度 · 已记录 '+n+' / 8 学期</h3>'+
      '<button class="link" id="reviewHistory">管理课表记忆 ↗</button></div><div class="creditStats">'+
      metrics.map(([name,v])=>'<div><small>'+name+'</small><b>'+v+'</b> 学分</div>').join('')+'</div>'+
      (problem?'<div class="warning">'+esc(problem)+'</div>':'')+
      '<p>已通过计入实修，已选只计入预计进度，未通过不计分。同一课号只计一次。'+
      (manual.length?'包含已修清单中的 '+H.sum(manual)+' 学分（含已载入的示例记录）。':'')+
      (m.repeated.length?'已去重的课号有 '+esc(m.repeated.join('、'))+'。':'')+'</p>';
    $('reviewHistory').onclick=()=>setPage('memory');
    let trial='';
    if(currentPlan()?.items.length&&!draftPlan) {
      const term=$('studyTerm').value,old=vault.records[term];
      try {
        const rows=H.rowsOf(currentPlan().items,old?.rows);
        if(JSON.stringify(old?.rows)!==JSON.stringify(rows)) {
          const forecast=H.progress(data,result.rules,vault,{term,rows});
          trial='<details class="archiveTrial"><summary>试算当前方案记入'+term+'后的进度（未保存）</summary>'+bars(forecast)+'</details>';
        }
      } catch {trial='<p>请核对试排课程后再估算。</p>';}
    }
    $('progress').innerHTML='<h3>各项学分 · 预计累计 / 要求</h3>'+bars(m)+trial;
  }
  function show() {
    const records=vault.records,r=records[focus],number=Object.keys(records).length;
    $('memorySummary').textContent='四年课表 · 已记录 '+number+' / 8 学期';
    $('exportMemory').disabled=!number||!!problem;$('importTerm').disabled=!!problem;
    message('memoryAlert',problem);
    $('termTiles').innerHTML=H.terms.map(t=>{
      const item=records[t];
      return '<button data-term="'+t+'" aria-pressed="'+(focus===t)+'"><b>'+t+'</b><small>'+
        (item?count(item):'暂无课表')+'</small></button>';
    }).join('');
    const top='<div class="row flexible"><h2>'+focus+(r?'　'+count(r):'')+'</h2><div class="row flexible">'+
      (r?'<button class="link" id="fileTerm">导出本学期</button><button class="link danger" id="deleteTerm">清空学期</button>':'')+
      (r?.workspace?'<button class="outline" id="loadTerm">回到排课页修改</button>':'')+
      (!r?.rows.length?'<button class="outline" id="startSemester">规划此学期</button>':'')+
      '<button class="outline" id="addPastActivity">＋ 固定事务</button>'+
      '<button class="primary" id="addPast">＋ 补录课程</button></div></div>';
    if(problem) {$('memoryDetail').textContent=problem;return;}
    $('memoryDetail').innerHTML=top+(r?table(r):
      '<div class="archiveEmpty"><h3>'+focus+'还没有课表</h3><p>可以从课表规划页确定选课，也可以导入已有课表或逐门补录。</p>'+
      '<button class="link" id="emptyImport">导入'+focus+'课表 →</button></div>');
    $('addPast').onclick=()=>editor();
    $('addPastActivity').onclick=()=>activityEditor();
    if($('startSemester')) $('startSemester').onclick=()=>openPlanner(focus);
    if(!r) {
      $('emptyImport').onclick=importTerm;
      return;
    }
    const term=focus,expected=vault;
    $('fileTerm').onclick=()=>file(term,{format:'CourseCraft.term/1',term,record:r});
    $('deleteTerm').onclick=()=>remove();
    if(r.workspace) $('loadTerm').onclick=()=>openPlanner(term,r);
    $('passAll').onclick=()=>{
      const rows=r.rows.map(c=>c.status==='已选'?{...c,status:'已通过'}:c);
      dialog('标记课程通过','<p>将'+term+'的 '+r.rows.filter(c=>c.status==='已选').length+' 门已选课程标为已通过。未通过的课程会保持原状态。</p>',
        [['取消',closeDialog],['确认通过',()=>save({[term]:H.edit(r,rows)},expected,term,'已更新'+term+'的修读状态。'),'primary']]);
    };
    if($('memoryWeek')) {
      $('memoryWeek').onchange=e=>{week=+e.target.value;draw(r);};
      draw(r);
    }
  }
  function draw(r) {
    $('pastGrid').innerHTML=grid({items:r.rows.map(course=>({course,section:course.section}))},week,true,r.activities||[]);
  }
  function table(r) {
    const activities=r.activities||[];
    const times=r.rows.filter(x=>x.section.slots.length).concat(activities.map(section=>({section})));
    let overlap=false,bits=0n;
    for(const row of times) {
      const m=CourseRules.mask(row.section.slots);
      if(bits&m) overlap=true;bits|=m;
    }
    if(overlap&&!week) week=Math.min(...times.map(x=>Timetable.range(x.section)[0]));
    const weeks=Array.from({length:25},(_,i)=>'<option value="'+i+'"'+(week===i?' selected':'')+(overlap&&!i?' disabled':'')+'>'+
      (i?'第 '+i+' 周':'全学期')+'</option>').join('');
    return '<div class="row flexible pastSummary"><span>已通过 '+H.sum(r.rows.filter(c=>c.status==='已通过'))+' 学分 · 已选待结课 '+
      H.sum(r.rows.filter(c=>c.status==='已选'))+' 学分 · '+new Date(r.date).toLocaleDateString('zh-CN')+' 更新</span>'+
      '<button class="link" id="passAll"'+(r.rows.some(c=>c.status==='已选')?'':' disabled')+'>将已选全部标为已通过</button></div>'+
      (times.length?'<div class="row flexible"><p>点击课程可修改。'+(overlap?'时段有交替，请分周查看。':'')+
        (r.rows.some(x=>!x.section.slots.length)?'慕课或未填时段的课程见下表。':'')+'</p><select id="memoryWeek" aria-label="查看历史课表周次">'+weeks+'</select></div>'+
        '<div id="pastGrid" class="scroll"></div>':'')+
      (activities.length?'<div class="manualLine"><b>固定事务</b>'+activities.map((a,i)=>
        '<button class="chipEvent" data-activity="'+i+'">'+esc([a.name,when(a),a.room].filter(Boolean).join(' · '))+'　修改</button>').join('')+'</div>':'')+
      '<div class="scroll"><table class="pastTable"><thead><tr><th>课程 / 课号</th><th>归类</th><th>学分</th><th>班级与时段</th><th>修读状态</th><th>操作</th></tr></thead><tbody>'+
      r.rows.map((c,i)=>{
        const s=c.section;
        return '<tr><td><b>'+esc(c.name)+'</b><small>'+esc(c.id)+'</small></td><td>'+esc(CollegeEnglish.label(c))+'</td><td>'+c.credits+'</td>'+
          '<td>'+esc([s.id?s.id+' 班':'',s.teacher,s.room].filter(Boolean).join(' · '))+'<small>'+esc(s.mooc||s.slots.length?when(s):'时段未填写')+'</small></td>'+
          '<td><select aria-label="'+esc(c.name)+'修读状态" data-status="'+i+'">'+options(H.states,c.status)+'</select></td>'+
          '<td><button class="link" data-memory-row="'+i+'">修改</button>　<button class="link danger" data-drop-row="'+i+'">删除</button></td></tr>';
      }).join('')+'</tbody></table></div>';
  }
  function activityEditor(index) {
    const term=focus,expected=vault,r=expected.records[term];
    ManualUI.open({history:{
      item:r?.activities?.[index],
      apply(item) {
        const list=[...(r?.activities||[])];
        if(item) list[index??list.length]=item;
        else list.splice(index,1);
        const updated=list.length||r?.rows.length?H.edit(r,r?.rows||[],list):null;
        save({[term]:updated},expected,term,'已更新'+term+'的固定事务。');
      }
    }});
  }
  function remove(index) {
    const term=focus,expected=vault,r=expected.records[term];
    const rows=index===undefined?[]:r.rows.filter((_,i)=>i!==index);
    const desc=index===undefined?term+'全部 '+count(r):term+'的「'+esc(r.rows[index].name)+'」';
    const keep=rows.length||(index!==undefined&&r.activities?.length);
    dialog(keep?'删除课程':'清空学期','<p>确定删除'+desc+'？培养方案将同步扣除相应学分。'+
      (!keep?'此学期的课表也会移除。':'')+'</p>',[['取消',closeDialog],['确认删除',()=>{
      save({[term]:keep?H.edit(r,rows):null},expected,term,'已更新'+term+'的课表记忆。');
    },'primary dangerFill']]);
  }
  function editor(index) {
    const term=focus,expected=vault,r=expected.records[term],old=r?.rows[index],s=old?.section;
    let categoryTrack=old?.categoryTrack;
    const cats=[...new Set([...Object.keys(ChemPlan.tracks[data.track]?.needs||{}),
      '体育','大学英语','思政必修','通识','专业基础','专业核心','专业选修','自主选修','待认定',
      ...data.courses.map(c=>c.category),...data.completed.map(c=>c.category)])];
    const times=s?.slots.map(([d,a,b],i)=>d+':'+a+'-'+b+(s.parity?.[i]||'')).join(',')||'';
    const input=(id,label,value,extra='')=>'<label>'+label+'<input id="past'+id+'" maxlength="100" value="'+esc(value)+'" '+extra+'></label>';
    const body='<p>可搜索课程库自动填写，也可手动输入。课号、名称、类别和学分必填。历史课表允许不填时间。</p>'+
      '<input id="pastSearch" aria-label="搜索课程库" placeholder="输入课号或课程名称"><div id="pastHits"></div>'+
      '<div class="pastForm">'+input('Id','课号',old?.id)+input('Name','课程名称',old?.name)+
      input('Category','学分归类',old?.category,'list="pastCategories"')+
      '<datalist id="pastCategories">'+options(cats)+'</datalist>'+input('Credits','学分',old?.credits,'inputmode="decimal"')+
      '<label>修读状态<select id="pastStatus">'+options(H.states,old?.status||'已选')+'</select></label>'+
      '<label>大学英语级别<select id="pastLevel"><option value="">自动识别 / 无</option>'+options(['A','B','C','C+','Y'],old?.englishLevel)+'</select></label>'+
      input('Section','班号',s?.id)+input('Teacher','教师',s?.teacher)+input('Room','教室',s?.room)+input('Weeks','起止周',s?.weeks,'placeholder="1-16"')+
      '<label>上课方式<select id="pastMode"><option value="time">固定时段或待定</option><option value="mooc">慕课</option></select></label>'+
      input('Slots','星期:节次，多个时段用逗号分隔',times,'placeholder="1:1-2,3:5-6单"')+
      input('Exam','考试时间（可选）',s?.exam,'placeholder="2027-01-06 08:00-10:00"')+'</div>';
    dialog(term+(old?' · 修改课程':' · 补录课程'),body,[['取消',closeDialog],['保存到'+term,()=>{
      const v=id=>$('past'+id).value.trim();
      const time=$('pastMode').value==='mooc'?H.timing('慕课'):H.timing(v('Slots'),v('Weeks'));
      if(!s?.parity&&!time.parity.some(Boolean)) delete time.parity;
      const section={id:v('Section'),teacher:v('Teacher'),room:v('Room'),...time,exam:v('Exam')};
      if(s&&v('Id')===old.id&&Object.keys(section).every(k=>JSON.stringify(section[k])===JSON.stringify(s[k])))
        section.source=s.source;
      const row={id:v('Id'),name:v('Name'),credits:v('Credits'),category:v('Category'),categoryTrack,status:v('Status'),englishLevel:v('Level'),section};
      const rows=[...(r?.rows||[])];
      rows[index??rows.length]=row;
      save({[term]:H.edit(r,rows)},expected,term,'已保存'+term+'的课程修改。');
    },'primary']]);
    $('pastMode').value=s?.mooc?'mooc':'time';
    $('pastMode').onchange=()=>{for(const k of ['pastSlots','pastWeeks']) $(k).disabled=$('pastMode').value==='mooc';};
    $('pastMode').onchange();
    $('pastId').oninput=$('pastCategory').oninput=()=>{categoryTrack=undefined;};
    $('pastSearch').oninput=e=>{
      const q=e.target.value.trim().toLowerCase();
      const matches=q?Catalog.records.filter(c=>c.id.includes(q)||c.name.toLowerCase().includes(q)).slice(0,6):[];
      $('pastHits').replaceChildren();
      for(const c of matches) {
        const b=document.createElement('button');
        b.className='link';b.textContent=c.id+' · '+c.name+'（'+c.credits+' 学分）';
        b.onclick=()=>{
          $('pastId').value=c.id;$('pastName').value=c.name;$('pastCredits').value=c.credits;
          $('pastCategory').value=Catalog.category(c,data.track);
          categoryTrack=data.track;
          $('pastLevel').value=CollegeEnglish.level(c);
          if(old&&c.id!==old.id) {
            for(const k of ['Section','Teacher','Room','Weeks','Slots','Exam']) $('past'+k).value='';
            $('pastStatus').value='已选';
          }
          $('pastSearch').value='';$('pastHits').replaceChildren();
        };
        $('pastHits').append(b);
      }
    };
  }
  function importTerm() {
    const expected=vault;
    let parsed,changes,selected;
    const body='<p>选择单学期或四年 JSON 备份、排课备份、UTF-8 CSV，也可从 Excel 复制含表头的课程列表。</p>'+
      '<div class="row flexible"><label>导入到　<select id="importSemester">'+options(H.terms,focus)+'</select></label>'+
      '<input id="pastFile" type="file" accept=".csv,.tsv,.txt,.json" aria-label="选择课表文件"></div>'+
      '<p>课程库可按课号补全名称、类别与学分。未写状态默认“已选”。网课可在上课时间填“慕课”。固定事务请留空课号，类别填“固定事务”。 <button class="link" id="termTemplate">下载 CSV 模板</button></p>'+
      '<textarea rows="5" id="pasteSchedule" aria-label="粘贴课表" placeholder="课号,课程,类别,学分,状态,班号,教师,上课时间,起止周&#10;TEST01,示例课程,通识,2,已通过,01,王老师,周一 3-4 节,1-16"></textarea>'+
      '<div id="importPreview" aria-live="polite"></div>';
    dialog('导入课表',body,[['取消',closeDialog],['确认导入',()=>{
      if(!parsed||!changes) throw Error('请先选择文件或粘贴课表。');
      const active=parsed.vault?.active||undefined;
      week=0;
      save(changes,expected,selected,'已导入 '+Object.keys(changes).length+' 个学期。',active);
    },'primary']]);
    $('termTemplate').onclick=()=>download('CourseCraft-课表导入模板.csv',
      '\uFEFF课号,课程,类别,学分,状态,班号,教师,教室,上课时间,起止周,英语级别,考试\r\n','text/csv;charset=utf-8');
    const submit=$('dialogActions').lastElementChild,selector=$('importSemester'),input=$('pasteSchedule');
    const preview=()=>{
      const all=parsed?.vault?.records;
      selector.disabled=!!all;submit.disabled=!parsed;
      $('importPreview').replaceChildren();changes=null;
      if(!parsed) return;
      changes=all||{[selector.value]:parsed};
      const terms=Object.keys(changes);
      selected=parsed.vault?.active||terms[0];
      const existing=terms.filter(t=>expected.records[t]);
      $('importPreview').innerHTML='<div class="archiveNotice">'+terms.map(t=>'<b>'+t+' · '+count(changes[t])+'</b><p>'+
        courseList(changes[t])+'</p>').join('')+'</div>'+
        (existing.length?'<div class="warning">将整张替换 '+existing.join('、')+' 的已有课表。其他学期保留。</div>':'');
      submit.textContent=existing.length?'确认替换并导入':'确认导入';
    };
    function parse(raw) {
      parsed=null;message('dialogError');
      try {
        if(raw.trim()) parsed=H.parseImport(raw,data.track);
        if(H.terms.includes(parsed?.term)) selector.value=parsed.term;
      } catch(e) {message('dialogError',e instanceof SyntaxError?'JSON 格式有误，请检查备份内容。':e.message);}
      preview();
    }
    selector.onchange=preview;
    let revision=0;
    input.oninput=()=>{revision++;$('pastFile').value='';parse(input.value);};
    $('pastFile').onchange=async e=>{
      const f=e.target.files[0],version=++revision;
      input.value='';parse('');
      if(!f) return;
      try {
        if(f.size>12*1024*1024) throw Error('请使用 12 MB 以内的课表备份。');
        const raw=await f.text();
        if(input.isConnected&&version===revision) parse(raw);
      } catch(e) {if(input.isConnected&&version===revision) message('dialogError',e.message);}
    };
    preview();
  }
  // 新学期仅继承早于该学期的通过记录，不将待结课课程作为先修课。
  function openPlanner(term,record) {
    const description=record?'将恢复已确认的班级和排课设置。':
      '沿用当前专业、英语分级及此前已通过的课程。请从课程库添加候选，并核对该学期的班次。';
    dialog((record?'打开':'规划')+term,'<p>'+description+'将替换当前未确认的排课内容，已记入的课表不受影响。</p>',
      [['取消',closeDialog],['继续',()=>{
        if(record) {savedUI.loadMemory(record,term);return;}
        const next=H.newSemester(term,data,vault);
        CourseRules.parse(next,policy);
        savedUI.detach();data=next;sample=false;$('planInput').value=data.plan;
        $('localSearch').value='';message('planError');target(term);
        closeDialog();reset();savedUI.keep();setPage('catalog');
      },'primary']]);
  }
  function init() {
    read();
    $('studyTerm').innerHTML=options(H.terms,focus);
    $('studyTerm').onchange=e=>{target(e.target.value);message('saveHint');renderDegree();workspaceUI.record('更改记入学期');};
    $('memoryState').onclick=()=>{focus=$('studyTerm').value;week=0;setPage('memory');};
    $('confirmSelection').onclick=confirmSelection;
    $('termTiles').onclick=e=>{
      const t=e.target.closest('[data-term]')?.dataset.term;
      if(t) {focus=t;week=0;show();}
    };
    $('memoryDetail').onclick=e=>{
      const b=e.target.closest('button');
      if(!b) return;
      if(b.hasAttribute('data-activity')) activityEditor(+b.dataset.activity);
      if(b.hasAttribute('data-memory-row')) editor(+b.dataset.memoryRow);
      if(b.hasAttribute('data-drop-row')) remove(+b.dataset.dropRow);
    };
    $('memoryDetail').onchange=e=>{
      const index=e.target.dataset.status;
      if(index===undefined) return;
      const r=vault.records[focus],rows=r.rows.slice();
      rows[index]={...rows[index],status:e.target.value};
      try {save({[focus]:H.edit(r,rows)},vault,focus,'已更新修读状态和学分进度。');}
      catch(err) {show();message('memoryAlert',err.message);}
    };
    $('importTerm').onclick=importTerm;
    $('exportMemory').onclick=()=>file('四年课表',vault);
    window.addEventListener('storage',e=>{
      if(e.key!==H.key&&e.key!==null) return;
      read();message('saveHint');refresh('其他页面已更新课表记忆。');
    });
    const last=vault.active;
    target(last||H.suggest(data));
    if(last) {
      const r=vault.records[last];
      if(r.workspace) {
        try {savedUI.loadMemory(r,last);}
        catch(e) {setPage('memory');message('memoryAlert','无法恢复排课设置，已保留课程记录。'+e.message);}
      } else {
        if(r.profile) {
          const next=H.newSemester(last,r.profile,vault);
          data=next;sample=false;$('planInput').value=next.plan;reset();savedUI.keep();
        }
        setPage('memory');
      }
    }
    sync();renderDegree();
  }
  return {init,sync,target,show,degree,renderRequirements,planningData};
})();
memoryUI.init();
