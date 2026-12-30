'use strict';
globalThis.CourseCalendar=(()=>{
  const T=globalThis.Timetable||require('./timetable');
  const day=86400000;
  const stamp=ms=>new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const escapeText=text=>String(text).replace(/\\/g,'\\\\').replace(/\r\n?|\n/g,'\\n').replace(/[,;]/g,'\\$&');
  // iCalendar 每行最多 75 个 UTF-8 字节，续行开头的空格也计入。
  function fold(line) {
    const encoder=new TextEncoder();
    let out='',bytes=0;
    for(const char of line) {
      const n=encoder.encode(char).length;
      if(bytes+n>75) {out+='\r\n ';bytes=1;}
      out+=char;bytes+=n;
    }
    return out;
  }
  function build(plan,activities,{monday,weeks=16,includeActivities=true,now=Date.now()}) {
    if(!plan||plan.gapsPending) throw Error('请先补齐待选课程，再导出日历。');
    const base=Date.parse(monday+'T00:00:00Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(monday)||!Number.isFinite(base)||new Date(base).toISOString().slice(0,10)!==monday||
       new Date(base).getUTCDay()!==1) throw Error('请填写第一教学周的周一日期。');
    if(!Number.isInteger(weeks)||weeks<1||weeks>T.limit) throw Error('教学周数须为 1–24 的整数。');
    const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//CourseCraft//Schedule 1.1//ZH','CALSCALE:GREGORIAN'];
    const generated=stamp(now);
    let classes=0,events=0,online=0,historical=0;
    const skipped=[];
    function add(name,s,key,notes,activity=false) {
      if(s.mooc) {online++;return;}
      if(s.source===T.history) historical++;
      let used=false;
      for(let w=1;w<=weeks;w++) for(const [i,[d,a,b]] of s.slots.entries()) {
        if(!T.active(s,i,w)) continue;
        const date=base+((w-1)*7+d-1)*day;
        const utc=clock=>{
          const [hour,minute]=clock.split(':').map(Number);
          return stamp(date+((hour-8)*60+minute)*60000);
        };
        used=true;
        if(activity) events++;else classes++;
        const start=utc(T.start[a-1]);
        lines.push('BEGIN:VEVENT','UID:'+encodeURIComponent(key)+'-'+start+'@coursecraft.local',
          'DTSTAMP:'+generated,'DTSTART:'+start,'DTEND:'+utc(T.end[b-1]),'SUMMARY:'+escapeText(name));
        if(s.room) lines.push('LOCATION:'+escapeText(s.room));
        lines.push('DESCRIPTION:'+escapeText(['第 '+w+' 周 · 第 '+a+'–'+b+' 节',...notes].filter(Boolean).join('\n')),'END:VEVENT');
      }
      if(!used) skipped.push(name);
    }
    for(const {course:c,section:s} of plan.items)
      add(c.name,s,'course-'+c.id,[c.id+' · '+s.id+' 班',s.teacher,s.source===T.history?'历史班次，须核查本学期安排':'']);
    if(includeActivities) activities.forEach((a,i)=>add(a.name,a,'activity-'+i+'-'+a.name,['固定事务'],true));
    lines.push('END:VCALENDAR');
    return {text:lines.map(fold).join('\r\n')+'\r\n',classes,events,online,historical,skipped};
  }
  return {build};
})();
if(typeof module!=='undefined') module.exports=globalThis.CourseCalendar;
