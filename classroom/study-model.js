/* Pure study planning, shared by the live classroom, demo, and unit checks. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.WordsStudy=factory();
})(typeof window==='object'?window:globalThis,()=>{
  'use strict';
  const pending=assignment=>!assignment.archived&&['Active','Closed','Overdue'].includes(assignment.type);
  const assignmentStatus=assignment=>assignment.type==='Closed'?'Overdue':assignment.type;
  function currentAssignment(assignments=[]){
    return assignments.filter(pending).slice().sort((a,b)=>String(a.due||'9999').localeCompare(String(b.due||'9999'))||a.start-b.start)[0]||null;
  }
  function scope(assignments,assignmentId,total){
    const assignment=assignmentId?assignments.find(a=>a.id===assignmentId&&!a.archived):currentAssignment(assignments);
    if(assignmentId&&!assignment)return [];
    const start=assignment?Math.max(1,assignment.start):1;
    const end=assignment?Math.min(total,start+assignment.count-1):total;
    return Array.from({length:Math.max(0,end-start+1)},(_,index)=>start+index);
  }
  function progressMap(progress,total){
    return new Map(progress.filter(word=>Number.isInteger(word.word_index)&&word.word_index>=1&&word.word_index<=total).map(word=>[word.word_index,word]));
  }
  function plan({progress=[],assignments=[],assignmentId=null,mode='mixed',size=5,now=Date.now(),total=570}={}){
    const saved=progressMap(progress,total),indices=scope(assignments,assignmentId,total);
    const candidates=assignmentId?indices:Array.from({length:total},(_,index)=>index+1);
    const due=candidates.filter(index=>saved.has(index)&&Date.parse(saved.get(index).due_at)<=now)
      .sort((a,b)=>Date.parse(saved.get(a).due_at)-Date.parse(saved.get(b).due_at)||a-b);
    const unseen=indices.filter(index=>!saved.has(index));
    if(mode==='due')return due.slice(0,size);
    if(mode==='new')return unseen.slice(0,size);
    // An explicitly chosen assignment can always be revised. Suggested mixed
    // sessions leave future reviews alone instead of filling with premature repeats.
    const future=assignmentId?indices.filter(index=>saved.has(index)&&!due.includes(index)):[];
    return [...due,...unseen,...future].slice(0,size);
  }
  function summary({progress=[],assignments=[],now=Date.now(),total=570}={}){
    const saved=progressMap(progress,total),future=[...saved.values()].map(word=>Date.parse(word.due_at)).filter(time=>time>now);
    const indices=scope(assignments,null,total);
    return {
      due:[...saved.values()].filter(word=>Date.parse(word.due_at)<=now).length,
      newWords:indices.filter(index=>!saved.has(index)).length,
      allNewWords:total-saved.size,
      nextDue:future.length?Math.min(...future):null,
      assignment:currentAssignment(assignments)
    };
  }
  function matchesWord(word,index,query=''){
    const text=String(query).trim().toLowerCase();
    const numbers=/^#?(\d+)(?:\s*[-–]\s*#?(\d+))?$/.exec(text);
    if(numbers){const first=Number(numbers[1]),last=Number(numbers[2]||numbers[1]);return first>=1&&first<=last&&last<=570&&index>=first&&index<=last;}
    return (word.word+' '+word.hint).toLowerCase().includes(text);
  }
  return Object.freeze({currentAssignment,assignmentStatus,plan,summary,matchesWord});
});
