'use strict';
globalThis.catalogUI=(()=>{
  const size=20;
  let pageIndex=0, matches=[],starred=false,stars=[],starError='';
  const favorite=id=>stars.find(f=>f.id===id);
  function loadStars() {
    try {stars=Workspace.favorites(localStorage);starError='';}
    catch {starError='无法读取收藏夹，请检查本地存储。';}
  }
  loadStars();
  window.addEventListener('storage',e=>{
    if(e.key===Workspace.favoriteKey||e.key===null) {loadStars();refresh();}
  });
  function saveStar(c,group) {
    try {
      stars=Workspace.favorite(localStorage,c,group);starError='';
      closeDialog();refresh();
      message('catalogAlert',c.name+(group===null?' · 已取消收藏':' · 已收藏至「'+(group||'未分组')+'」'));
    } catch(e) {message($('dialog').open?'dialogError':'catalogAlert','收藏未保存，请检查存储空间或分组名称。');}
  }
  function starButtons(c,i) {
    const item=favorite(c.id),label=(item?'取消收藏':'收藏')+c.name;
    return '<button class="starToggle" data-star="'+i+'" aria-label="'+esc(label)+'" title="'+esc(label)+'" aria-pressed="'+!!item+'">'+(item?'★':'☆')+'</button>'+
      (starred&&item?'<button data-group="'+i+'" class="starFolder" title="更改收藏分组">'+esc(item.group)+' ✎</button>':'');
  }
  function editGroup(c) {
    dialog('收藏分组 · '+c.name,'<label class="savedName">分组名称<input id="starName" maxlength="24" list="starGroups" placeholder="例如 下学期、感兴趣的通识课"></label>'+
      '<datalist id="starGroups">'+[...new Set(stars.map(f=>f.group))].map(g=>'<option value="'+esc(g)+'"></option>').join('')+'</datalist>',
      [['取消',closeDialog],['保存分组',()=>saveStar(c,$('starName').value.trim()),'primary']]);
    $('starName').value=favorite(c.id).group;
    $('starName').select();
  }
  function reuse(c) {
    const listing=c.sections.map(s=>'<p>'+esc(s.id+' 班 · '+when(s))+'</p>').join('');
    dialog(c.name,'<p>手动收藏 · '+esc(c.credits)+' 学分。加入前请核对本学期班次、考试与教室。</p>'+listing,
      [['取消',closeDialog],['加入本学期候选',()=>{
        if(existing(c)||data.completed.some(x=>x.id===c.id)) throw Error('该课已修或已在候选中，请核对。');
        const next={...data,courses:[...data.courses,structuredClone(c)]};
        CourseRules.parse(next,policy);data=next;closeDialog();compute();
        message('catalogAlert',c.name+' · 已加入本学期候选');
      },'primary']]);
  }
  const number=n=>n.toLocaleString('en-US');
  const existing=c=>data.courses.find(x=>x.id===c.id || Catalog.norm(c.name)===Catalog.norm(x.name));
  const allowed=(c,s)=>Timetable.allowable(data,c,{source:Timetable.history,slots:s[3].map(x=>x.slice(0,3)),parity:s[3].map(x=>x[3])});
  const fromHistory=c=>c.sections?.some(s=>s.source==='2025秋历史班次');
  const selected=()=>({track:data.track,query:$('search').value,scope:$('scope').value,
    unit:$('unitFilter').value,credit:$('creditFilter').value,day:$('dayFilter').value,onlyTimed:$('onlyTimed').checked});
  for (const unit of Catalog.units) $('unitFilter').add(new Option(unit,unit));
  days.forEach((day,i)=>$('dayFilter').add(new Option(day,i+1)));
  const sourceLink=(name,url)=>'<a target="_blank" rel="noreferrer" href="'+url+'">'+name+' ↗</a>';
  const timetable='https://dean.pku.edu.cn/service/web/courseSearch.php';
  const history='https://github.com/Chen571428/CoSel/blob/main/getCourseList/unique_courses.csv';
  function info(c) {
    const plan=Catalog.trackInfo(c,data.track);
    if (plan) return tag(plan[0])+(plan[2]?'<small>'+esc(plan[2])+'</small>':'');
    if (CollegeEnglish.level(c)) return tag(c.kind,CollegeEnglish.label(c))+
      (CollegeEnglish.archive.has(c.id)?'<small>仅往年目录</small>':'');
    if (c.ge) return tag('通识',c.ge[1]+' '+c.ge[0]);
    if (c.plan) return tag('其他','其他方向');
    return tag(c.kind,c.kind||'待确认');
  }
  function switchPane(mine,onlyStars=false) {
    starred=onlyStars;
    pageIndex=0;
    $('browseStars').classList.toggle('active',starred);
    $('starFilters').hidden=!starred;
    message('catalogAlert',starError);
    $('discovery').hidden=mine;
    $('myBasket').hidden=!mine;
    $('browseAll').classList.toggle('active',!mine&&!starred);
    $('browseMine').classList.toggle('active',mine);
    if (mine) { $('localSearch').value=''; renderCatalog(); }
    refresh();
  }
  function refresh() {
    const direct=Catalog.records.filter(c=>CourseReviews.lookup(c)).length;
    $('scope').querySelector('[value="reviewed"]').textContent='测评直达 · '+direct+' 门';
    $('scope').querySelector('[value="unlinked"]').textContent='待补测评链接 · '+(Catalog.records.length-direct)+' 门';
    const added=data.courses.filter(c=>c.manual&&!Catalog.byId.has(c.id)).length;
    $('browseAll').textContent='全部课程 '+number(Catalog.records.length+added);
    $('browseMine').textContent='我的候选 '+data.courses.length;
    $('browseStars').textContent='收藏夹 '+stars.length;
    if (page!=='catalog'||$('discovery').hidden) return;
    $('sourceNote').textContent='当前方向 · '+(data.track||'自定义')+'　｜　2026 化院培养方案、通识目录及 '+number(Catalog.sectionsCount)+' 条历史教学班记录。试排使用 2025 秋季时段，请查证本学期开课情况。';
    if(starred) {
      const group=$('starGroup').value;
      const groups=[...new Set(stars.map(f=>f.group))];
      $('starGroup').replaceChildren(new Option('全部分组',''),...groups.map(g=>new Option(g,g)));
      if(groups.includes(group)) $('starGroup').value=group;
    }
    const filters=selected();
    const local=new Map(),ids=new Set();
    const extras=starred?stars.filter(f=>f.manual&&!data.courses.some(c=>c.id===f.id)).map(f=>f.manual):[];
    for(const c of [...data.courses,...extras]) {
      const rows=Catalog.manualSections(c,filters);
      if(!rows.length) continue;
      local.set(c,rows);ids.add(c.id);
    }
    matches=[...local.keys(),...Catalog.filter(filters).filter(c=>!ids.has(c.id))];
    if(filters.scope==='reviewed') matches=matches.filter(c=>CourseReviews.lookup(c));
    if(filters.scope==='unlinked') matches=matches.filter(c=>!CourseReviews.lookup(c));
    if(starred) {
      const group=$('starGroup').value;
      const ids=new Set(stars.filter(f=>!group||f.group===group).map(f=>f.id));
      matches=matches.filter(c=>ids.has(c.id));
    }
    renderEnglishNote(filters);
    $('catalogCount').textContent=(starred?'我的收藏':'课程目录')+' · '+number(matches.length)+' 门';
    const count=Math.ceil(matches.length/size);
    pageIndex=Math.max(0,Math.min(count-1,pageIndex));
    const start=size*pageIndex;
    $('resultSize').textContent=matches.length?'共 '+number(matches.length)+' 门 · 当前 '+(start+1)+'–'+Math.min(start+size,matches.length)+' 门':'没有匹配的课程';
    $('pageNo').textContent=(count?pageIndex+1:0)+' / '+count;
    $('prev').disabled=pageIndex===0;
    $('next').disabled=pageIndex+1>=count;
    $('matches').innerHTML=matches.slice(start,start+size).map((c,i)=>{
      const star=starButtons(c,start+i);
      if(local.has(c)) {
        const rows=local.get(c),index=data.courses.indexOf(c);
        const label=index<0?'已收藏':c.removed?'已从课表删除':currentPlan()?.items.some(x=>x.course.id===c.id)?'已选':'候选中';
        const section=rows[0];
        const desc=[section.id+' 班',section.teacher,when(section)].filter(Boolean).join(' · ');
        const attr=index<0?'data-reuse="'+(start+i)+'"':'data-local-course="'+index+'"';
        return '<tr><td>'+star+'<button class="link titleLink" '+attr+'>'+esc(c.name)+'</button>'+
          '<small>'+esc(c.id)+' · '+label+'</small>'+ReviewUI.anchor(c,true)+'</td>'+
          '<td>'+esc(Catalog.byId.get(c.id)?.unit||'—')+'</td><td>'+tag(c.category,CollegeEnglish.label(c))+'</td>'+
          '<td><b>'+esc(c.credits)+'</b></td><td>'+(index<0?'收藏班次':'本学期录入')+' · '+rows.length+' 班<small>'+esc(desc)+'</small></td>'+
          '<td><button class="outline" '+attr+'>'+(index<0?'查看并加入':c.manual?'修改课程':'查看候选')+'</button></td></tr>';
      }
      const plan=Catalog.trackInfo(c,data.track);
      const rows=Catalog.matchingSections(c,filters);
      const usable=rows.filter(s=>Catalog.canUse(c,s)&&allowed(c,s));
      const planned=currentPlan()?.items.find(x=>x.course.id===c.id)?.section;
      const chosen=planned?.source===Timetable.history&&usable.find(s=>s[0]===planned.id);
      const exam=chosen||usable[0];
      const hint=chosen?'方案 '+'ABC'[current]+' · '+exam[0]+' 班':exam?('可试排 '+usable.length+' 班'):rows.length?'需核对':'需录入班次';
      const detail=exam?(chosen?'':'示例 '+exam[0]+' 班 · ')+Catalog.describe(exam):plan?.[3]?'建议 '+plan[3]:'暂无可用时段';
      const done=data.completed.some(d=>d.id===c.id);
      const candidate=existing(c);
      const state=done?'已修':candidate?.id===c.id?'候选中':candidate?'同名候选':'';
      return `<tr><td>${star}<button class="link titleLink" data-details="${c.id}">${esc(c.name)}</button>
        <small>${c.id==='NEW-CHEMBIO-LAB'?'新开课 · 课号待定':esc(c.id)} ${state?' · '+state:''}</small>${ReviewUI.anchor(c,true)}</td>
        <td>${esc(exam?.[5]||c.unit)}</td><td>${info(c)}</td><td><b>${c.credits}</b></td>
        <td>${hint}<small>${esc(detail)}</small></td>
        <td><button class="outline" data-details="${c.id}">${state?'查看详情':exam?'查看班次':'查看课程'}</button></td></tr>`;
    }).join('')||'<tr><td colspan="6" class="empty">没有找到匹配课程，试试减少筛选条件或输入部分课名。</td></tr>';
    if(starred&&!stars.length) $('matches').innerHTML='<tr><td colspan="6" class="empty">还没有收藏。点击“全部课程”中课程名称旁的 ☆ 即可收藏。</td></tr>';
    $('matches').querySelectorAll('[data-star]').forEach(b=>b.onclick=()=>{
      const c=matches[+b.dataset.star];
      saveStar(c,favorite(c.id)?null:'未分组');
    });
    $('matches').querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>editGroup(matches[+b.dataset.group]));
    $('matches').querySelectorAll('[data-reuse]').forEach(b=>b.onclick=()=>reuse(matches[+b.dataset.reuse]));
    $('matches').querySelectorAll('[data-local-course]').forEach(b=>b.onclick=()=>{
      const index=+b.dataset.localCourse,c=data.courses[index];
      if(c.manual) ManualUI.open({courseIndex:index,sectionId:local.get(c)[0].id});
      else {switchPane(true);$('localSearch').value=c.id;renderCatalog();}
    });
    $('matches').querySelectorAll('[data-details]').forEach(b=>b.onclick=()=>details(Catalog.byId.get(b.dataset.details)));
  }
  function rerun() {pageIndex=0;message('catalogAlert');refresh();}
  $('search').oninput=rerun;
  for (const id of ['scope','unitFilter','creditFilter','dayFilter','onlyTimed']) $(id).onchange=rerun;
  $('resetSearch').onclick=()=>{
    for (const key of ['search','scope','unitFilter','creditFilter','dayFilter']) $(key).value='';
    $('starGroup').value='';$('onlyTimed').checked=false;rerun();
  };
  $('discoverText').textContent='从 '+number(Catalog.records.length)+' 门课中添加';
  $('discoverCourses').onclick=()=>{setPage('catalog');$('search').focus({preventScroll:true});};
  $('reviewManager').onclick=()=>ReviewUI.manage();
  $('browseAll').onclick=()=>switchPane(false);
  $('browseMine').onclick=()=>switchPane(true);
  $('browseStars').onclick=()=>{
    for(const key of ['search','scope','unitFilter','creditFilter','dayFilter','starGroup']) $(key).value='';
    $('onlyTimed').checked=false;switchPane(false,true);
  };
  $('starGroup').onchange=rerun;
  for (const id of ['prev','next']) $(id).onclick=()=>{
    pageIndex+=id==='prev'?-1:1;refresh();$('discovery').scrollIntoView({block:'start'});
  };
  function sourceText(c) {
    const source=[];
    for (const [i,v] of Object.entries(c.plan||{})) {
      source.push(esc(Catalog.tracks[i])+' · '+esc(v.filter((_,j)=>j!==1).filter(Boolean).join(' / '))+' · 2026 理科卷第 '+v[1]+' 页'+(v[2]==='必修'||v[2]==='表内任选'?'起':''));
    }
    if (c.refs) for(const [key,p] of Object.entries(c.refs)) {
      const ge=key==='ge25';
      source.push(sourceLink(ge?'2025 年 6 月通识目录':'2025–2026 第二学期选课手册',
        'https://dean.pku.edu.cn/web/download_down.php?type=down&amp;id='+(ge?'221':'224')+'#page='+p)+' · PDF 第 '+p+' 页');
    }
    if(CollegeEnglish.level(c)) {
      if(CollegeEnglish.archive.has(c.id)) source.push(c.id==='03835963'?
        sourceLink('2024 秋大学英语课程列表','https://dean.pku.edu.cn/web/notice_details.php?id=616'):
        sourceLink('2025 秋大学英语选课列表','https://dean.pku.edu.cn/web/notice_details.php?id=696'));
      else source.push(sourceLink('2026 级大学英语课程介绍','https://dean.pku.edu.cn/web/notice_details.php?id=762'));
    }
    if(c.sections) source.push(sourceLink('CoSel · 2025 秋季历史课表',history)+' · 原类别 '+esc(c.kind));
    return source.join('<br>');
  }
  function details(c) {
    const current=existing(c);
    const done=data.completed.some(x=>x.id===c.id);
    const sameName=current && current.id!==c.id;
    // Only a demo placeholder may be substituted by a course bearing a different code.
    const canReplace=!sameName||(sample && /^(PE|GE|EN|NS|ME)\d+$/.test(current.id));
    const cat=Catalog.category(c,data.track);
    const used=fromHistory(current||{})?current.sections.map(s=>s.id):[];
    const sections=c.sections||[], usable=sections.filter(s=>Catalog.canUse(c,s)&&allowed(c,s));
    const categoryOptions=[...new Set([cat,'待认定','通识','体育','大学英语','军事理论','思政必修','思政选择性必修','国家安全教育','心理健康','专业选修','自主选修','信息科学'])];
    const types=categoryOptions.map(k=>'<option>'+esc(k)+'</option>').join('');
    const sources=sourceText(c);
    const matching=new Set(Catalog.matchingSections(c,selected()).filter(s=>Catalog.canUse(c,s)&&allowed(c,s)));
    const restricted=matching.size!==usable.length;
    const en=CollegeEnglish.level(c),why=en?CollegeEnglish.reason(data,CollegeEnglish.study(data),{...c,category:cat}):'';
    const intro=`${en?'<p>'+info(c)+' '+esc(why||'课程级别按大学英语教研室目录标注')+'</p>':''}<p>${esc(c.unit)}　·　${esc(c.id)}　·　${c.credits} 学分</p>
      ${c.ge?'<p>'+esc(c.ge[1]+' · '+c.ge[0]+' '+Catalog.series[c.ge[0]])+(c.unit==='化学与分子工程学院'?'。本院通识原则上不计入本院学生的通识学分。':'')+'</p>':''}
      ${ReviewUI.anchor(c)}${ReviewUI.editor(c)}<details><summary>查看来源与适用方向</summary><p>${sources}</p></details>
      ${c.oldCredits!==undefined?'<div class="warning">历史课表为 '+c.oldCredits+' 学分，通识目录为 '+c.credits+' 学分，需核对后手动录入。</div>':''}
      ${current?'<p>候选中已有 '+esc(current.name)+'（'+esc(current.id)+'）。'+(canReplace?'若应用历史班次，原有班次将被替换。':'已保留原记录，请核对同名不同课号的情况。')+'</p>':''}
      ${done?'<p>该课已在已修记录中。</p>':''}
      ${!done&&canReplace?`<label>学分归类　<select aria-label="学分归类" id="addCategory" ${Catalog.trackInfo(c,data.track)?'disabled':''}>${types}</select></label>
       <p>“待认定”只计入总学分，不充抵任何类别。请按个人培养方案核对。</p>`:''}`;
    const sectionHtml=sections.length?`<h3>2025 秋季 · ${sections.length} 条班次记录</h3>
      <p>仅供历史试排。按起止周和单双周检查冲突，考试待核。请另查班级资格、校区和上机配套要求。</p>
      ${restricted?'<p>显示全部班次，符合筛选的可试排班次有 '+matching.size+' 个。可自行调整勾选。</p>':''}
      <div class="sectionChoices">${sections.map(s=>{
        const ok=Catalog.canUse(c,s)&&allowed(c,s)&&!done&&canReplace;
        const checked=ok&&(!restricted&&used.length?used.includes(s[0]):matching.size<=40&&matching.has(s));
        return `<label class="historical"><input type="checkbox" value="${esc(s[0])}" ${ok?'':'disabled'} ${checked?'checked':''}>
          <span><b>${esc(s[0])} 班 · ${esc(s[1]||'教师待定')}</b>
          <small>${restricted&&matching.has(s)?'符合筛选 · ':''}${esc(s[2])} 周 ${allowed(c,s)?'':'与 2026 秋统一时段不符 · '}${esc(s[4])} ${esc(s[5])}</small></span>
          <span>${esc(Catalog.describe(s))}</span></label>`;
      }).join('')}</div>${usable.length>40?'<p>单门课最多试排 40 个班次，请勾选部分班次。</p>':''}`:'<p>没有附带班次。请根据本学期课表录入上课时间。</p>';
    const actions=[['关闭',closeDialog]];
    const setCat=v=>({...v,category:$('addCategory').value,manualCategory:$('addCategory').value!==cat});
    if (current) actions.push(['查看候选',()=>{closeDialog();switchPane(true);$('localSearch').value=current.id;renderCatalog();}]);
    if (!done && canReplace && !current) actions.push(['手动录入班次',()=>{
      const item=setCat({id:c.id,name:c.name,credits:c.credits,sections:[],fromCatalog:true});
      closeDialog();editSections(-1,item);
    }]);
    if (!done && canReplace && usable.length) actions.push([current?'替换为历史班次':'加入候选',()=>{
      const ids=[...document.querySelectorAll('.sectionChoices input:checked')].map(el=>el.value);
      const added=setCat(Catalog.addable(c,data.track,ids));
      const next=structuredClone(data);
      if (current) {
        if (current.requires) added.requires=current.requires;
        const replacement={...current,...added};
        next.courses[data.courses.indexOf(current)]=replacement;
        Timetable.unpin(next,current.id);
      } else next.courses.push(added);
      CourseRules.parse(next,policy);
      if(sameName) {locked.delete(current.id);excluded.delete(current.id);}
      data=next;closeDialog();compute();
      message('catalogAlert',c.name+' · 已加入 '+ids.length+' 个历史班次。可在“我的候选”中锁定或调整。');
    },'primary']);
    dialog(c.name,intro+sectionHtml+'<p>'+sourceLink('去北大教务部核查开课信息',timetable)+'</p>',actions);
    ReviewUI.bind(c);
  }
  function remove(i) {
    const c=data.courses[i];
    dialog('移出候选', '<p>将 '+esc(c.name)+' 从当前计划移除。课程目录将保留原记录。</p>',[
      ['取消',closeDialog],['确认移除',()=>{
        const next=structuredClone(data);Timetable.unpin(next,c.id);next.courses.splice(i,1);
        CourseRules.parse(next,policy);data=next;locked.delete(c.id);excluded.delete(c.id);
        closeDialog();message('catalogAlert');compute();
      },'primary']
    ]);
  }
  $('useHistory').onclick=()=>{
    dialog('用 2025 秋季的班次试排',
      '<p>载入 17 门候选课，含普通化学实验、计算概论及上机、四个系列的通识课和体育课。按 2026 化学专业框架演示。考试时间与本学期开课情况未核验。</p>'+
      '<p>载入将替换当前页面的课程、已修信息和选课条件。可先下载现有课程资料。已记入的各学期课表会保留。</p>',
      [['取消',closeDialog],['下载当前 JSON',()=>savedUI.downloadCandidates()],
       ['载入并试排',()=>{
         const next=Catalog.historicalDemo();CourseRules.parse(next,policy);data=next;sample=false;globalThis.memoryUI?.target('大一上');
         $('planInput').value=data.plan;$('localSearch').value='';message('catalogAlert');message('planError');
         savedUI.detach();closeDialog();reset();savedUI.keep();setPage('schedule');
       },'primary']]);
  };
  refresh();
  return {refresh,switchPane,remove};
})();
