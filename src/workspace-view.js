'use strict';
globalThis.workspaceUI=(()=>{
  const W=Workspace;
  const snapshot=()=>savedUI.snapshot();
  const term=()=>$('studyTerm').value;
  const start=()=>W.initial(snapshot(),term());
  let log=start(),known=null,blocked=false;
  const stamp=date=>new Date(date).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
  function status(text,warn=false) {
    $('draftStatus').textContent=text;
    $('draftStatus').classList.toggle('draftWarning',warn);
    $('undoEdit').disabled=log.at===0;
    $('redoEdit').disabled=log.at===log.entries.length-1;
  }
  const warn=e=>{e.preventDefault();e.returnValue='';};
  function backedUp() {
    window.removeEventListener('beforeunload',warn);
  }
  function conflict() {
    blocked=true;
    status('其他页面已修改草稿，已暂停自动保存。请备份或在编辑历史中重新载入。',true);
  }
  function persist() {
    if(!blocked) {
      try {
        known=W.write(localStorage,known,log);
        savedUI.keep();
        window.removeEventListener('beforeunload',warn);
        status('草稿已保存到本机 · '+stamp(log.entries[log.at].date));
        return;
      } catch(e) {
        if(e.message.includes('其他页面')) conflict();
        else status('草稿保存失败，请下载备份或检查浏览器存储空间。',true);
      }
    } else status('自动保存已暂停，请下载备份或在编辑历史中处理冲突。',true);
    window.addEventListener('beforeunload',warn);
  }
  function record(label) {
    const next=W.append(log,snapshot(),term(),label);
    if(next===log) return;
    $('switchStatus').hidden=true;
    log=next;
    persist();
  }
  function view() {
    const state=log.entries[log.at].state;
    state.week=displayWeek;state.weekend=showWeekend;
    if(known&&!blocked) persist();
  }
  // 往期成绩独立保存，回退排课时仍使用最新成绩。
  function refreshPast() {
    log.entries[log.at].state=snapshot();
  }
  function load(item) {
    const s=structuredClone(item.state);
    s.data=memoryUI.planningData(s.data);
    const opts=SavedPlans.options(s.form,prefs);
    SavedPlans.readCandidates(SavedPlans.candidates(s.data,opts),policy);
    if(!Number.isInteger(s.week)||s.week<0||s.week>24||typeof s.weekend!=='boolean')
      throw Error('草稿的教学周无效。');
    let loaded;
    let recalculate=false;
    if(s.plans.length) {
      try {loaded=SavedPlans.restore(s,policy,prefs);}
      catch(e) {
        if(JSON.stringify(s.data.completed)===JSON.stringify(item.state.data.completed)) throw e;
        recalculate=true;
      }
    }
    savedUI.showState(loaded||{...s,current:0,draft:null,result:null},item.term);
    if(recalculate) message('saveHint','往期成绩有变化，原方案无法使用，已按当前成绩重新排课。');
    $('switchStatus').hidden=true;
  }
  function move(i) {
    if(i===log.at||!log.entries[i]) return;
    try {
      load(log.entries[i]);
      log.at=i;
      refreshPast();
      persist();
    } catch(e) {status('无法恢复该步骤 · '+e.message,true);}
  }
  const undo=()=>move(log.at-1);
  function confirmed() {
    log=start();$('switchStatus').hidden=true;
    backedUp();
    try {
      if(blocked) {conflict();return;}
      known=W.write(localStorage,known,null);
      status('已确认选课 · 继续编辑会生成新草稿');
    } catch {status('已确认选课，旧草稿未清除，请检查编辑历史。',true);}
  }
  function restore() {
    const raw=localStorage.getItem(W.key);
    const previous=W.parse(raw);
    if(previous) {
      load(previous.entries[previous.at]);
      log=previous;
      refreshPast();
    } else log=start();
    known=raw;blocked=false;
    window.removeEventListener('beforeunload',warn);
    status(previous?'已恢复本机草稿 · '+stamp(log.entries[log.at].date):'自动保存已开启 · 本机草稿');
  }
  function manage() {
    const rows=log.entries.map((entry,i)=>{
      const active=i===log.at;
      return '<button class="historyStep" data-step="'+i+'" '+(active?'aria-current="step" disabled':'')+'>'+
        '<span>'+esc(entry.label)+'<small>'+esc(entry.term)+' · '+entry.state.data.courses.length+' 门候选 · '+stamp(entry.date)+'</small></span>'+
        '<strong>'+(active?'当前':i>log.at?'重做至此':'回到此步')+'</strong></button>';
    }).reverse().join('');
    const body='<p>自动保留当前工作区和最近 20 次编辑，空间不足时优先保留最近步骤。确认选课后清空草稿历史。撤销不会改动已确认课表、成绩或收藏。</p>'+
      '<div class="historyList">'+rows+'</div>';
    const actions=[['关闭',closeDialog]];
    if(blocked) actions.push(['重新载入草稿',()=>{
      if(!localStorage.getItem(W.key)) throw Error('草稿已在其他页面清除，请先备份当前修改，再刷新页面。');
      restore();closeDialog();
    }]);
    if(known!==null||blocked) actions.push(['清除本机草稿',()=>{
      const expected=localStorage.getItem(W.key);
      closeDialog();
      dialog('清除本机草稿','<p>将删除本机自动保存的排课草稿及撤销历史，当前页面仍保留。刷新后会打开已确认的课表或初始示例。其他页面的草稿也会受影响。</p>',
        [['取消',closeDialog],['确认清除',()=>{
          known=W.write(localStorage,expected,null);blocked=false;log=start();backedUp();savedUI.keep();
          $('switchStatus').hidden=true;
          closeDialog();status('已清除草稿 · 下次编辑时自动保存');
        },'outline dangerFill']]);
    }]);
    dialog('编辑历史',body,actions);
    $('dialogContent').querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>{closeDialog();move(+b.dataset.step);});
  }
  $('undoEdit').onclick=undo;
  $('redoEdit').onclick=()=>move(log.at+1);
  $('editHistory').onclick=manage;
  window.addEventListener('storage',e=>{
    if((e.key===W.key||e.key===null)&&e.newValue!==known) conflict();
  });
  try {restore();}
  catch(e) {
    blocked=true;
    status('本机草稿无法恢复，原数据已保留。请查看编辑历史或下载备份。',true);
  }
  return {record,view,refreshPast,confirmed,undo,backedUp};
})();
