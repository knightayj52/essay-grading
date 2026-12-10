const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('fs'),path=require('path');
const I=require('../import-core.js'),C=require('../core.js');const {JSDOM}=require('jsdom');const DP=new JSDOM('').window.DOMParser;
const buf=()=>{const b=fs.readFileSync(path.join(__dirname,'fixtures/rubric.hwpx'));return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);};
const lv=(a,b,c)=>[{level:'상',score:a,criterion:'모두 씀'},{level:'중',score:b,criterion:'하나만 씀'},{level:'하',score:c,criterion:'쓰지 못함'}];
const ai=()=>({title:'4학년 2학기 사회 서·논술형 평가',subject:'사회',grade:'4학년',unit:'민주주의와 자치',warnings:['1번 글에 오타 의심: 푹패신하게'],questions:[
  {label:'1',points:30,standards:['[4사08-01] 민주주의'],eval_element:'설명하기',material:'가람 마을 놀이터는 …',prompt:'민주주의를 실천한 모습 1가지와 좋은 점 1가지를 서술하시오.',conditions:[],answer_format:'줄 10개',model_answer:'회의를 하고 투표로 정했다.',
   criteria:[{name:'모습 찾기',levels:lv(15,10,5)},{name:'좋은 점 설명하기',levels:lv('15','10','5')}],feedback:{상:'잘함',중:'하나 아쉬움',하:'연습 필요'},notes:['인정: 투표로 정함']},
  {label:'2',points:35,material:'시간 | 오전\n세워진 차 | 21대',prompt:'원인과 해결방안, 까닭을 서술하시오.',model_answer:'내려 줄 곳이 없다.',criteria:[{name:'원인',levels:lv(10,7,4)},{name:'방안',levels:lv(10,7,4)},{name:'까닭',levels:lv(15,10,5)}]}]});
test('an HWPX file is read in place: paragraphs, tables and merged cells come out as text',async()=>{
  const t=await I.hwpxToText(buf(),DP);
  assert.ok(t.includes('4학년 2학기 사회과 서·논술형 평가 루브릭 (1번 · 30점)'));
  assert.ok(t.includes('| 단원명 | 1. 민주주의와 자치 |'));
  const row=t.split('\n').find(l=>l.includes('중(10)')&&l.includes('놀이터가 좋아졌다'));
  assert.ok(row&&row.includes('주민 참여의')&&row.startsWith('| 채점'),'세로로 합친 칸의 글이 아래 행에도 붙는다');
  assert.equal((t.match(/\[표\]/g)||[]).length,3);assert.ok(t.includes('[4사10-01]'));});
test('files that are not HWPX are refused with a clear message',async()=>{
  await assert.rejects(I.hwpxToText(new TextEncoder().encode('그냥 글입니다. '.repeat(20)).buffer,DP),/HWPX/);
  assert.throws(()=>I.sectionXmlToText('<a><b></a>',DP),/읽지 못했습니다/);});
test('the prompt carries both documents and tells the AI to copy, not rewrite',()=>{
  const p=I.buildImportPrompt([{role:'sheet',name:'평가지.hwpx',text:'1. 다음 글을 읽고 [30점]'},{role:'rubric',name:'루브릭.hwpx',text:'| 상(15) | 알맞게 씀 |'}]);
  assert.ok(p.includes('평가지(문제지) — 평가지.hwpx')&&p.includes('채점 기준표(루브릭) — 루브릭.hwpx')&&p.includes('상(15)')&&p.includes('지어내지 않습니다')&&p.includes('"criteria"'));
  assert.ok(I.buildImportPrompt([{role:'auto',name:'a',text:'가'.repeat(I.MAX_CHARS+500)}]).length<I.MAX_CHARS+4000);});
test('AI output is cleaned up, checked against the points and turned into rubrics the grading core accepts',()=>{
  const p=I.normalizeImport(ai());
  assert.equal(p.grade,4);assert.equal(p.questions[0].criteria[1].levels[0].score,15);assert.equal(p.questions[0].criteria[0].levels[1].feedback,'하나 아쉬움','문항 전체 피드백을 수준별로 옮긴다');
  assert.deepEqual(I.validateImport(p).issues,[]);assert.equal(I.totalPoints(p),65);
  const {data,rubrics}=I.toEvaluation(p);
  assert.equal(data.questionCount,2);assert.equal(data.scaleType,'3단계');assert.equal(data.subject,'사회');assert.equal(data.grade,4);assert.equal(data.pagesPerStudent,2);
  assert.ok(data.questions[1].content.includes('세워진 차 | 21대')&&data.questions[0].modelAnswer.includes('인정: 투표로 정함'));
  for(const r of rubrics)assert.equal(C.validateRubric(r.rubric),true);
  assert.deepEqual(rubrics[1].rubric.map(c=>c.scales[0].score),[10,10,15]);});
test('wrong totals, missing rubrics and blank scores block saving',()=>{
  const d=ai();d.questions[0].points=40;d.questions[1].criteria=[];d.grade='';const p=I.normalizeImport(d);
  const v=I.validateImport(p);
  assert.ok(v.issues.some(x=>x.includes('배점은 40점인데')&&x.includes('30점')));assert.ok(v.issues.some(x=>x.includes('[2번]')&&x.includes('채점 기준을 찾지 못했습니다')));assert.ok(v.issues.some(x=>x.includes('학년')));
  const d2=ai();d2.questions[0].criteria[0].levels[2].score='';d2.questions[0].criteria[0].levels[1].criterion='';d2.questions[1].points=0;
  const v2=I.validateImport(I.normalizeImport(d2));
  assert.ok(v2.issues.some(x=>x.includes('점수가 없습니다'))&&v2.issues.some(x=>x.includes('판정 기준이 비어')));assert.ok(v2.warn.some(x=>x.includes('만점 합(35점)')));
  assert.equal(I.validateImport(I.normalizeImport({})).issues.length,1);});
