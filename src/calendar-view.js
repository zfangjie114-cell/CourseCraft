'use strict';
(()=>{
  const dates=new Map();
  $('exportCalendar').onclick=()=>{
    const plan=currentPlan(),activities=data.activities||[];
    if(!plan||draftPlan) return;
    const term=$('studyTerm').value;
    const last=dates.get(term);
    const body='<p>按北京时间和北大校本部节次导出整个学期。请查校历填写第一周的周一，核对教学周数。</p>'+
      '<div class="calendarFields"><label>第一周周一<input type="date" id="firstMonday" required></label>'+
      '<label>教学周数<input id="teachingWeeks" type="number" min="1" max="24" step="1" value="16"></label></div>'+
      '<label class="pref" '+(activities.length?'':'hidden')+'>包含固定事务（'+activities.length+' 项）<input type="checkbox" id="includeActivities" checked></label>'+
      '<div class="archiveNotice" id="calendarPreview" role="status"></div>'+
      '<p>仅导出固定时段，自动处理单双周和分段周次。慕课、考试、节假日和调课请另行核对。可导入苹果日历、Outlook 等日历应用。</p>';
    function create() {
      return CourseCalendar.build(plan,activities,{monday:$('firstMonday').value,weeks:$('teachingWeeks').valueAsNumber,
        includeActivities:$('includeActivities').checked});
    }
    dialog('导出日历 · '+term,body,[['取消',closeDialog],['下载 .ics',()=>{
      const out=create();
      if(!out.classes&&!out.events) throw Error('所选范围没有固定时段。');
      dates.set(term,{date:$('firstMonday').value,weeks:$('teachingWeeks').value});
      download('CourseCraft-'+term+'.ics',out.text,'text/calendar;charset=utf-8');closeDialog();
    },'primary']]);
    if(last) {$('firstMonday').value=last.date;$('teachingWeeks').value=last.weeks;}
    const preview=()=>{
      const btn=$('dialogActions').lastElementChild;
      btn.disabled=true;
      try {
        const out=create();
        const parts=['课程 '+out.classes+' 次，固定事务 '+out.events+' 次。'];
        if(out.online) parts.push('已跳过 '+out.online+' 门慕课。');
        if(out.historical) parts.push('有 '+out.historical+' 门使用历史班次，请先核实时段。');
        if(out.skipped.length) parts.push('没有落在导出范围的安排：'+out.skipped.join('、')+'。');
        $('calendarPreview').textContent=parts.join(' ');
        btn.disabled=!out.classes&&!out.events;
      } catch(e) {$('calendarPreview').textContent=e.message;}
    };
    for(const key of ['firstMonday','teachingWeeks','includeActivities']) $(key).oninput=preview;
    preview();
  };
})();
