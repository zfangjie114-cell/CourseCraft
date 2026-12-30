'use strict';
globalThis.savedUI=(()=>{
  const Store=SavedPlans;
  const controls=['exact','finalTerm','currentOnly',...Object.keys(prefs)];
  const limits=['min','target','max'];
  let openRecord=null,signature='',openedFromFile=false;
  const read=()=>Store.read(window.localStorage);
  // 自动保存失败时仍提供离开保护。课表记忆带入的往期成绩不算本页修改。
  const candidates=()=>Store.candidates(data,getOptions());
  const work=()=>JSON.stringify({...candidates(),completed:data.completed.filter(c=>!c.memoryFrom)});
  let kept=work();
  function warn(e) {e.preventDefault();e.returnValue='';}
  function watch() {
    if(kept!==work()) window.addEventListener('beforeunload',warn);
    else window.removeEventListener('beforeunload',warn);
  }
  function keep() {
    kept=work();
    window.removeEventListener('beforeunload',warn);
  }
  function downloadCandidates(raw=candidates()) {
    Store.readCandidates(raw,policy);
    download('CourseCraft.json',formatted(raw),'application/json');
    if(JSON.stringify(raw)===JSON.stringify(candidates())) {keep();globalThis.workspaceUI?.backedUp();}
  }
  function capture() {
    if(!currentPlan()) throw Error('暂无可保存的课表。');
    return snapshot();
  }
  function snapshot() {
    const form={busy,lock:[...locked],exclude:[...excluded]};
    for(const k of limits) form[k]=$(k).value;
    for(const k of controls) form[k]=$(k).checked;
    return Store.capture({data,form,plans:result?.plans||[],current,draft:draftPlan,week:displayWeek,weekend:showWeekend});
  }
  function label(s) {
    return (s.draft?'待补选草稿':'方案 '+'ABC'[s.current])+' · '+(s.week?'第 '+s.week+' 周':'全学期');
  }
  function defaultName(s) {
    return [s.data.title||s.data.track||'我的课表',label(s)].join(' · ').slice(0,60);
  }
  function hint(text,warn=false) {
    message('saveHint',text);
    $('saveHint').classList.toggle('saveWarning',warn);
  }
  function refreshCount() {
    try {const n=read().list.length;$('savedCount').textContent=n;$('savedCount').hidden=!n;}
    catch {$('savedCount').textContent='—';}
  }
  function mark(record,fromFile=false) {
    openRecord=record;openedFromFile=fromFile;
    signature=JSON.stringify(record.state);
  }
  function sync() {
    watch();
    if(!openRecord) {hint('');return;}
    if(!currentPlan()||signature!==JSON.stringify(capture())) {
      hint('课表有修改 · 点击“确定选课”写入所选学期',true);
    } else hint((openedFromFile?'已导入 · 尚未保存到此浏览器':'已保存在此浏览器')+' · '+openRecord.name);
  }
  function restore(record,fromFile=false,term='') {
    // 验证完成后才切换页面状态。无法读取的文件不覆盖正在编辑的课表。
    const state=record.state;
    const loaded=Store.restore(term?{...state,data:memoryUI.planningData(state.data)}:state,policy,prefs);
    showState(loaded,term,record,fromFile);
    hint(term?'已打开'+term+'课表 · 修改后请重新确定选课':'已打开 '+record.name+' · 点击“确定选课”写入所选学期');
  }
  function showState(loaded,term,record=null,fromFile=false) {
    const form=loaded.form;
    for(const k of limits) $(k).value=form[k];
    for(const k of controls) $(k).checked=form[k];
    data=loaded.data;sample=false;locked=new Set(form.lock);excluded=new Set(form.exclude);
    busy=form.busy;displayWeek=loaded.week;showWeekend=loaded.weekend;
    $('planInput').value=data.plan;$('localSearch').value='';message('planError');
    closeDialog();
    if(term||!record) detach();else mark(record,fromFile);
    globalThis.memoryUI?.target(term||StudyMemory.suggest(data));
    compute(loaded.draft,loaded,record?'打开课表':false);setPage('schedule');keep();
  }
  function file(record) {
    const name=record.name.replace(/[\\/:*?"<>|]/g,'-').slice(0,60);
    download('CourseCraft-'+name+'.schedule.json',JSON.stringify(record),'application/json');
  }
  function backup() {
    if(!currentPlan()) {downloadCandidates();return;}
    const state=capture();
    file(Store.make(state,defaultName(state)));keep();workspaceUI.backedUp();
  }
  function storageError(error) {
    if(error.name==='QuotaExceededError') return '浏览器存储空间不足，请下载备份或删除不需要的旧版本。';
    if(error.name==='SecurityError') return '当前浏览器禁用了本地存储，可以下载课表备份。';
    if(error.name==='SyntaxError') return '本地课表记录无法读取，原记录未改动。';
    return error.message;
  }
  function detach() {openRecord=null;signature='';hint('');}
  function summary(r) {
    const s=r.state;
    const courses=new Map(s.data.courses.map(c=>[c.id,c]));
    const rows=s.plans[s.current],credits=rows.reduce((sum,[id])=>sum+CourseRules.units(courses.get(id).credits),0)/100;
    return label(s)+' · '+rows.length+' 门 · '+credits+' 学分';
  }
  function askOpen(record,fromFile=false) {
    const prompt='<p>将打开「'+esc(record.name)+'」。当前未保存的修改会被替换。</p>'+
      (fromFile?'<p>打开后可点击“确定选课”记入指定学期。</p>':'');
    closeDialog();
    dialog(fromFile?'导入课表备份':'打开已保存的课表',prompt,[['返回',list],['确认打开',()=>{
      if(fromFile) {restore(record,true);return;}
      const fresh=read().list.find(r=>r.id===record.id);
      if(!fresh) throw Error('这份课表已被删除。');
      restore(fresh);
      try {Store.update(window.localStorage,fresh.id,{activate:true});}
      catch {hint('课表已打开，但无法更新下次自动恢复的版本。',true);}
    },'primary']]);
  }
  function rename(r) {
    closeDialog();
    dialog('重命名课表','<label class="savedName">课表名称<input id="savedName" maxlength="60"></label>',[
      ['取消',list],['保存名称',()=>{
        const updated=Store.update(window.localStorage,r.id,{name:$('savedName').value});
        if(openRecord?.id===r.id&&!openedFromFile) {openRecord=updated;sync();}
        list();
      },'primary']
    ]);
    $('savedName').value=r.name;$('savedName').select();
  }
  function remove(r) {
    closeDialog();
    dialog('删除已保存的课表','<p>确定删除「'+esc(r.name)+'」？仅删除此浏览器中的这个版本，当前页面的课表会保留。</p>',[
      ['取消',list],['确认删除',()=>{
        Store.update(window.localStorage,r.id,{remove:true});
        if(openRecord?.id===r.id&&!openedFromFile) {
          openRecord=null;signature='';hint('已删除本地记录 · 当前页面仍可继续编辑');
        }
        list();
      },'primary dangerFill']
    ]);
  }
  function list() {
    closeDialog();
    let vault={list:[]},error='';
    try {vault=read();} catch(e) {error=storageError(e);}
    refreshCount();
    const rows=vault.list.map((r,i)=>{
      let desc;
      try {desc=summary(r);} catch {desc='记录不完整，可先下载备份';}
      return '<article class="savedEntry"><div><strong>'+esc(r.name)+'</strong>'+
        '<small>'+esc(desc)+'</small><small>'+esc(new Date(r.date).toLocaleString('zh-CN',{hour12:false}))+'</small></div>'+
        '<div class="savedButtons">'+[['load','打开'],['rename','重命名'],['file','下载备份'],['remove','删除']].map(([k,t])=>
          '<button class="link '+(k==='remove'?'danger':'')+'" data-saved="'+k+'" data-entry="'+i+'">'+t+'</button>').join('')+'</div></article>';
    }).join('');
    const body='<p>此处可打开排课备份和旧版存档。点击“确定选课”才会写入课表记忆。导入 CSV 或四年备份请前往“课表记忆”。</p>'+
      '<div id="savedEntries">'+(rows||'<div class="noMatch">暂无旧版存档</div>')+'</div>'+
      '<input id="planFile" type="file" accept=".json,application/json" hidden>';
    const actions=[['导入课表备份',()=>$('planFile').click()]];
    if(currentPlan()) actions.push(['备份当前课表',backup]);
    actions.push(['完成',closeDialog,'primary']);
    dialog('课表备份与旧版存档',body,actions);
    $('dialog').scrollTop=0;
    if(error) message('dialogError',error);
    $('savedEntries').onclick=e=>{
      const b=e.target.closest('[data-saved]');
      if(!b) return;
      const r=vault.list[+b.dataset.entry];
      ({load:askOpen,rename,file,remove})[b.dataset.saved](r);
    };
    $('planFile').onchange=async e=>{
      const f=e.target.files[0];
      if(!f) return;
      e.target.value='';
      try {
        if(f.size>12*1024*1024) throw Error('备份文件过大，请选择 12 MB 以内的课表备份。');
        const r=Store.fromFile(await f.text());
        if(e.target.isConnected&&$('dialog').open) askOpen(r,true);
      } catch(err) {message('dialogError',err instanceof SyntaxError?'请选择正确的课表备份 JSON 文件。':err.message);}
    };
  }
  $('savePlan').onclick=backup;$('savedList').onclick=list;
  window.addEventListener('storage',e=>{
    if(e.key!==Store.key&&e.key!==null) return;
    refreshCount();
    if(!openRecord||openedFromFile) return;
    try {
      const existing=read().list.find(r=>r.id===openRecord.id);
      if(existing) {openRecord=existing;sync();}
      else {openRecord=null;signature='';hint('这份本地记录已被删除，当前页面仍可继续编辑。',true);}
    } catch(e) {hint(storageError(e),true);}
  });
  refreshCount();
  try {
    const vault=read(),record=vault.list.find(r=>r.id===vault.active);
    if(record&&!window.localStorage.getItem(StudyMemory.key)) restore(record);
  } catch(e) {
    hint('未自动恢复 · '+storageError(e),true);
  }
  keep();
  return {sync,capture,snapshot,showState,detach,keep,candidates,downloadCandidates,loadMemory:(record,term)=>restore({state:StudyMemory.stateOf(record),name:term},false,term)};
})();
