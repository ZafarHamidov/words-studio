/* Pure reporting rules shared by assignment views, downloads, and checks. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.WordsReports=factory();
})(typeof window==='object'?window:globalThis,()=>{
  'use strict';
  const state=(student,total)=>student.learned>=total?'completed':student.learned+student.learning>0?'learning':'new';
  function summarize(students=[],total=1){
    const completed=students.filter(s=>state(s,total)==='completed').length;
    const notStarted=students.filter(s=>state(s,total)==='new').length;
    const learned=students.reduce((sum,s)=>sum+s.learned,0);
    return {total:students.length,completed,notStarted,inProgress:students.length-completed-notStarted,
      due:students.filter(s=>s.due>0).length,learned,percent:students.length&&total?Math.round(learned/(students.length*total)*100):0};
  }
  function select(students=[],total=1,{filter='all',query='',sort='progress'}={}){
    const text=String(query).trim().toLocaleLowerCase();
    return students.filter(s=>s.name.toLocaleLowerCase().includes(text)&&(
      filter==='all'||filter==='pending'&&state(s,total)!=='completed'||filter==='new'&&state(s,total)==='new'||
      filter==='completed'&&state(s,total)==='completed'||filter==='due'&&s.due>0
    )).sort((a,b)=>(sort==='name'?0:sort==='most'?b.learned-a.learned:sort==='due'?b.due-a.due:a.learned-b.learned)||a.name.localeCompare(b.name));
  }
  function csv(rows){
    return rows.map(row=>row.map(value=>{
      let cell=String(value??'');
      if(/^[\t\r\n]|^\s*[=+\-@]/.test(cell))cell="'"+cell;
      return '"'+cell.replace(/"/g,'""')+'"';
    }).join(',')).join('\r\n');
  }
  function studentSummary(words=[]){
    const learned=words.filter(w=>w.status==='learned').length,learning=words.filter(w=>w.status==='learning').length;
    const attempts=words.reduce((sum,w)=>sum+w.attempts,0),correct=words.reduce((sum,w)=>sum+w.correct,0);
    return {learned,learning,attempts,correct,accuracy:attempts?Math.round(correct/attempts*100):0};
  }
  function assignments(rows=[],{archived=false,query='',filter='all',sort='due'}={}){
    const text=String(query).trim().toLocaleLowerCase(),range=/^#?(\d+)(?:\s*[-–]\s*#?(\d+))?$/.exec(text);
    return rows.filter(a=>!!a.archived===archived).filter(a=>{
      if(filter==='pending'&&a.type==='Completed'||filter==='completed'&&a.type!=='Completed'||filter==='overdue'&&!['Closed','Overdue'].includes(a.type))return false;
      if(range){const start=Number(range[1]),end=Number(range[2]||range[1]);return start>=1&&start<=end&&end<=570&&a.start<=end&&a.start+a.count-1>=start;}
      return (a.title+' '+(a.instructions||'')).toLocaleLowerCase().includes(text);
    }).sort((a,b)=>sort==='newest'?0:Number(a.type==='Completed')-Number(b.type==='Completed')||String(a.due).localeCompare(String(b.due)));
  }
  return Object.freeze({state,summarize,select,csv,studentSummary,assignments});
});
