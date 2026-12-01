const {test}=require('node:test');
const assert=require('node:assert/strict');
const reports=require('../classroom/report-model.js');
const rows=[
  {id:'done',name:'Alex',learned:10,learning:0,due:2},
  {id:'learning',name:'Sam',learned:3,learning:2,due:1},
  {id:'new',name:'Jordan',learned:0,learning:0,due:0},
];
test('assignment summaries distinguish completed, in-progress, unstarted, and due students',()=>{
  assert.deepEqual(reports.summarize(rows,10),{total:3,completed:1,notStarted:1,inProgress:1,due:2,learned:13,percent:43});
  assert.equal(reports.summarize([],10).percent,0);
  assert.equal(reports.summarize([],10).total,0);
});
test('assignment filters combine with trimmed names and retain the original data order',()=>{
  assert.deepEqual(reports.select(rows,10,{filter:'pending'}).map(s=>s.id),['new','learning']);
  assert.deepEqual(reports.select(rows,10,{filter:'completed'}).map(s=>s.id),['done']);
  assert.deepEqual(reports.select(rows,10,{filter:'due',query:' SAM '}).map(s=>s.id),['learning']);
  assert.deepEqual(reports.select(rows,10,{filter:'new'}).map(s=>s.id),['new']);
  assert.deepEqual(rows.map(s=>s.id),['done','learning','new']);
});
test('report sorting can focus on completion, names, or due reviews',()=>{
  assert.deepEqual(reports.select(rows,10,{sort:'most'}).map(s=>s.id),['done','learning','new']);
  assert.deepEqual(reports.select(rows,10,{sort:'name'}).map(s=>s.name),['Alex','Jordan','Sam']);
  assert.deepEqual(reports.select(rows,10,{sort:'due'}).map(s=>s.id),['done','learning','new']);
});
test('CSV preserves Unicode, commas, quotes and line breaks while neutralizing formulas',()=>{
  const csv=reports.csv([['Łukasz','a,b','say "hello"','line\nnext',null],['=SUM(A1:A2)',' +1','@name','-2','\tvalue']]);
  assert.equal(csv,'"Łukasz","a,b","say ""hello""","line\nnext",""\r\n"\'=SUM(A1:A2)","\' +1","\'@name","\'-2","\'\tvalue"');
});
test('student detail metrics use the latest word records and exact review counts',()=>{
  assert.deepEqual(reports.studentSummary([{status:'learned',attempts:30,correct:7},{status:'learning',attempts:10,correct:2}]),
    {learned:1,learning:1,attempts:40,correct:9,accuracy:23});
  assert.deepEqual(reports.studentSummary([]),{learned:0,learning:0,attempts:0,correct:0,accuracy:0});
});
test('assignment search finds names, instructions and overlapping word ranges without changing source order',()=>{
  const tasks=[{id:'later',title:'Reading',instructions:'Write five sentences',start:100,count:10,type:'Active',due:'2026-12-10'},
    {id:'late',title:'First words',start:1,count:5,type:'Closed',due:'2026-11-30'},
    {id:'done',title:'Finished set',start:100,count:10,type:'Completed',due:'2026-11-29'},
    {id:'old',title:'Archive',start:100,count:10,type:'Archived',archived:true,due:'2026-11-01'}];
  assert.deepEqual(reports.assignments(tasks).map(a=>a.id),['late','later','done']);
  assert.deepEqual(reports.assignments(tasks,{query:' SENTENCES '}).map(a=>a.id),['later']);
  assert.deepEqual(reports.assignments(tasks,{query:'#105'}).map(a=>a.id),['later','done']);
  assert.deepEqual(reports.assignments(tasks,{query:'109–120',filter:'pending'}).map(a=>a.id),['later']);
  assert.deepEqual(reports.assignments(tasks,{filter:'overdue'}).map(a=>a.id),['late']);
  assert.deepEqual(reports.assignments(tasks,{archived:true}).map(a=>a.id),['old']);
  assert.deepEqual(reports.assignments(tasks,{sort:'newest'}).map(a=>a.id),['later','late','done']);
  for(const query of ['#0','571','120-119'])assert.deepEqual(reports.assignments(tasks,{query}),[]);
  assert.deepEqual(tasks.map(a=>a.id),['later','late','done','old']);
});
