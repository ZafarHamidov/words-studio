const {test}=require('node:test');
const assert=require('node:assert/strict');
const study=require('../classroom/study-model.js');
const now=Date.parse('2026-12-01T12:00:00Z');
const word=(word_index,due_at,status='learning')=>({word_index,due_at,status});
const task=(id,start,count,type='Active',due='2026-12-08')=>({id,start,count,type,due});

test('overdue unfinished assignments come before later active assignments',()=>{
  const tasks=[task('new',100,5),task('old',50,5,'Closed','2026-11-30'),{...task('archived',1,5,'Closed','2026-11-01'),archived:true}];
  assert.equal(study.currentAssignment(tasks).id,'old');
  assert.equal(study.assignmentStatus(tasks[1]),'Overdue');
  assert.deepEqual(study.plan({assignments:tasks,now}),[50,51,52,53,54]);
});
test('suggested practice revisits due words across the whole deck before new assigned words',()=>{
  const progress=[word(3,'2026-11-30'),word(2,'2026-11-29'),word(100,'2026-12-02')];
  assert.deepEqual(study.plan({progress,assignments:[task('a',100,5)],now}),[2,3,101,102,103]);
});
test('an explicitly selected assignment stays inside its own word range',()=>{
  const progress=[word(3,'2026-11-30'),word(100,'2026-12-02')];
  assert.deepEqual(study.plan({progress,assignments:[task('a',100,3)],assignmentId:'a',now}),[101,102,100]);
  assert.deepEqual(study.plan({progress,assignments:[task('a',100,3)],assignmentId:'gone',now}),[]);
});
test('due-only and new-only practice never mix the two kinds of word',()=>{
  const progress=[word(1,'2026-11-30'),word(2,'2026-12-02')];
  assert.deepEqual(study.plan({progress,now,mode:'due'}),[1]);
  assert.deepEqual(study.plan({progress,now,mode:'new',size:3}),[3,4,5]);
});
test('suggested sessions do not force future reviews when no words are ready',()=>{
  const progress=Array.from({length:5},(_,index)=>word(index+1,'2026-12-02','learned'));
  assert.deepEqual(study.plan({progress,now,total:5}),[]);
  assert.equal(study.summary({progress,now,total:5}).nextDue,Date.parse('2026-12-02'));
});
test('summary counts assigned new words separately from all unstarted words',()=>{
  const progress=[word(1,'2026-11-30'),word(100,'2026-12-02')];
  const result=study.summary({progress,assignments:[task('a',100,5)],now});
  assert.equal(result.due,1);assert.equal(result.newWords,4);assert.equal(result.allNewWords,568);
});
test('duplicate progress and invalid word numbers do not duplicate a session',()=>{
  const progress=[word(1,'2026-11-30'),word(1,'2026-11-29'),word(-1,'2026-11-30'),word(900,'2026-11-30')];
  assert.deepEqual(study.plan({progress,now}),[1,2,3,4,5]);
  assert.equal(study.summary({progress,now}).due,1);
});
test('completed assignments do not block exploration of the rest of the deck',()=>{
  assert.equal(study.currentAssignment([task('done',1,5,'Completed')]),null);
  assert.deepEqual(study.plan({progress:[word(1,'2026-12-02')],assignments:[task('done',1,5,'Completed')],now}),[2,3,4,5,6]);
});
test('word search trims pasted text and accepts exact word numbers or ranges',()=>{
  const value={word:'academic',hint:'Relating to study'};
  assert.equal(study.matchesWord(value,120,' ACADEMIC '),true);
  assert.equal(study.matchesWord(value,120,' #120 '),true);
  assert.equal(study.matchesWord(value,120,'119–121'),true);
  assert.equal(study.matchesWord(value,120,'121-130'),false);
  assert.equal(study.matchesWord(value,120,'130-121'),false);
  assert.equal(study.matchesWord(value,120,'0-570'),false);
  assert.equal(study.matchesWord(value,120,'study'),true);
});
