'use strict';
// 所有班次都从 slots、weeks 和与各时段一一对应的 parity 生成时间。
// 周一为 1。节次遵循北大校本部教学作息，区间含首末节。
globalThis.Timetable=(()=>{
  const start=['08:00','09:00','10:10','11:10','13:00','14:00','15:10','16:10','17:10','18:40','19:40','20:40'];
  const end=['08:50','09:50','11:00','12:00','13:50','14:50','16:00','17:00','18:00','19:30','20:30','21:30'];
  const days=Array.from('一二三四五六日',d=>'周'+d);
  const limit=24;
  function range(s) {
    if (s.weeks==null||s.weeks==='') return [1,limit];
    const m=String(s.weeks).trim().match(/^(\d{1,2})(?:\s*[-–—~至]\s*(\d{1,2}))?$/);
    if(!m || +m[1]<1 || +(m[2]||m[1])>limit || +(m[2]||m[1])<+m[1])
      throw Error('起止周须为 1–24 内的连续周次，例如 6-14。');
    return [+m[1],+(m[2]||m[1])];
  }
  function active(s,i,w) {
    if (!w) return true;
    const [a,b]=range(s), parity=s.parity?.[i];
    return w>=a && w<=b && (!parity||parity===(w%2?'单':'双'));
  }
  // 一个教学周 84 位。缺少起止周时覆盖全学期，禁止把未知周次当成空闲。
  function termMask(s,hours) {
    if(s.mooc!==undefined&&typeof s.mooc!=='boolean') throw Error('慕课标记必须为布尔值。');
    if(s.mooc&&(s.slots.length||s.weeks||s.source===history)) throw Error('慕课不能同时填写固定上课节次或起止周。');
    const [a,b]=range(s);
    if(s.parity!=null && (!Array.isArray(s.parity)||s.parity.length!==s.slots.length||
      s.parity.some(p=>!['','单','双'].includes(p)))) throw Error('请为每个上课时段分别标明单、双或留空。');
    let occupied=0n;
    for (const [i,slot] of s.slots.entries()) {
      const flag=s.parity?.[i], bits=hours(...slot);
      const first=a+Number(!!flag && flag!==(a%2?'单':'双'));
      if (first>b) throw Error('单双周与起止周不一致。');
      for(let w=first;w<=b;w+=flag?2:1) occupied|=bits<<BigInt((w-1)*84);
    }
    return occupied;
  }
  const clock=([,a,b])=>start[a-1]+'–'+end[b-1];
  const weekLabel=(s,i)=>[s.weeks?'第 '+s.weeks+' 周':'',s.parity?.[i]?s.parity[i]+'周':''].filter(Boolean).join(' · ');
  function format(s,withClock=true) {
    if(s.mooc) return '慕课';
    return s.slots.map(([d,a,b],i)=>days[d-1]+' '+a+(a===b?'':'–'+b)+' 节'+
      (s.parity?.[i]?'（'+s.parity[i]+'周）':'')+(withClock?' '+clock(s.slots[i]):'')).join('、')+(s.weeks?' · 第 '+s.weeks+' 周':'');
  }
  const history='2025秋历史班次';
  // 仅用于比对 2026 秋校本部统一排课时段。通知没有公布具体教师和班号。
  const autumn={
    '00130201':['2,1,2|5,3,4','2,3,4|5,1,2'],
    '00130211':['2,10,11'],
    '04831410':['2,7,9'],
    '00131460':['1,3,4|3,1,2']
  };
  const matchesNotice=(id,s)=>autumn[id]?.includes(s.slots.map(row=>row.join(',')).sort().join('|'))&&
    !s.parity?.some(Boolean);
  function compatible(courseA,a,courseB,b) {
    const key=[courseA,courseB].sort().join('/');
    if(key==='04831410/04831650'&&[a.source,b.source].every(x=>[history,imported].includes(x)))
      return a.source===b.source&&a.id.replace(/^0+/,'')===b.id.replace(/^0+/,'');
    if(key==='00130201/00130211'&&[a.source,b.source].includes(imported)&&[a.source,b.source].includes(history)) return false;
    if(a.source!==history||b.source!==history) return true;
    // 历史高数 B 习题课按同一任课教师匹配，不能按相同班号拼接。
    if(key==='00130201/00130211') return !!a.teacher && a.teacher===b.teacher;
    return true;
  }
  function unpin(data,id) {
    const pairs=[['00130201','00130211'],['04831410','04831650']];
    const ids=id===undefined?null:pairs.find(pair=>pair.includes(id))||[id];
    for (const c of data.courses) if (!ids||ids.includes(c.id)) delete c.fixedSection;
  }
  const imported='2026秋教务表录入';
  function allowable(data,c,s,currentOnly=false) {
    if(data.term!=='2026秋'||s.source!==history) return true;
    if(currentOnly) return false;
    return !Object.hasOwn(autumn,c.id)||matchesNotice(c.id,s);
  }
  function status(data,c,s) {
    if(s.mooc) return '慕课';
    if (s.source===imported) return '2026 秋录入';
    if (s.source!==history) return '手动录入';
    if (data.term!=='2026秋') return '2025 秋历史';
    return matchesNotice(c.id,s)?'统一时段':'时段待核';
  }
  function readSlots(value) {
    if(value.trim()==='慕课') return {slots:[],parity:[],mooc:true};
    let raw=value.normalize('NFKC').replace(/\s+/g,'').replace(/星期/g,'周')
      .replace(/周([一二三四五六日天1-7])/g,(_,d)=>(Number(d)||'一二三四五六日'.indexOf(d.replace('天','日'))+1)+':')
      .replace(/[第节()]/g,'').replace(/[—–~至]/g,'-').replace(/([单双])周/g,'$1');
    const slots=[], parity=[];
    const rest=raw.replace(/([1-7]):(\d{1,2})(?:-(\d{1,2}))?([单双])?(?=[,、;]|[1-7]:|$)/g,(_,d,a,b,p)=>{
      slots.push([+d,+a,+(b||a)]);parity.push(p||'');return '';
    }).replace(/[,、;]/g,'');
    if (rest||!slots.length) throw Error('无法识别上课时间“'+value+'”，请核对每个时段。');
    return {slots,parity};
  }
  return {start,end,days,limit,range,active,termMask,clock,weekLabel,format,history,matchesNotice,compatible,unpin,imported,allowable,status,readSlots};
})();
if(typeof module!=='undefined') module.exports=globalThis.Timetable;
