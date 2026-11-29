/* v4 workspace; existing data columns retain their original order. */
const workspace = { evaluationId:'', tab:'evaluations', modelVerified:'', models:[], claudeModels:[], summary:[], busy:false, demo:false, writeChain:Promise.resolve() };
SHEET_SPECS.find(s=>s.name==='학생페이지매핑').headers.push('PDF파일ID','매칭방식','결시빈답안포함');
SHEET_SPECS.push({name:'채점작업',headers:['평가ID','학년','반','번호','이름','작업JSON','수정일시'],bg:{r:.94,g:.93,b:1}});
SHEET_SPECS.push({name:'채점이력',headers:['평가ID','학년','반','번호','시각','변경유형','기록JSON'],bg:{r:.94,g:.97,b:1}});
function makeOAuthState(){const n=crypto.randomUUID();sessionStorage.setItem('eg_oauth_state',n);return n;}
function draftKey(part){return 'eg_v4_'+(state.user?.email||'demo')+'_'+state.sheetId+'_'+part;}
function readLocal(key,fallback=null){try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}}
function saveLocal(key,data){try{localStorage.setItem(key,JSON.stringify(data));return true;}catch{showToast('이 브라우저에 임시저장할 공간이 없습니다. 저장 버튼으로 Drive에 저장해 주세요.');return false;}}
function setSaveStatus(text){const e=$('save-state');if(e)e.textContent=text;}
const originalAuthFetch=authFetch;
authFetch=async function(url,options={}){
  if(workspace.demo)throw Error('샘플에서는 Google 요청을 보내지 않습니다.');
  const res=await fetch(url,{...options,headers:{...(options.headers||{}),Authorization:'Bearer '+state.token}});
  if(res.status===401){captureDrafts();const error=Error('Google 로그인이 만료되었습니다. 작성 내용은 임시저장됩니다. 상단의 다시 로그인 버튼을 눌러 주세요.');error.status=401;throw error;}
  return res;
};
async function atomicReplace(changes){
  const action=async()=>{
    if(workspace.demo){for(const c of changes){demoSheets[c.name]=[demoSheets[c.name]?.[0]||[],...(demoSheets[c.name]||[]).slice(1).filter(r=>!c.match(r)),...c.rows];}return;}
    const sheetId=state.sheetId;
    if(!sheetId)throw Error('저장할 시트를 연결하세요.');
    if(new Set(changes.map(c=>c.name)).size!==changes.length)throw Error('중복된 시트 저장 요청');
    const requests=[];
    for(const c of changes){if(state.sheetIds[c.name]===undefined)await getSpreadsheetMeta();const vals=await readSheet(c.name);requests.push(...GradingCore.replacementRequests(state.sheetIds[c.name],vals,c.match,c.rows));}
    if(!requests.length)return;
    if(state.sheetId!==sheetId)throw Error('저장 중 연결이 변경되었습니다.');
    setSaveStatus('Drive에 저장 중…');
    const res=await authFetch(SHEETS_API+sheetId+':batchUpdate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requests})});
    if(!res.ok)throw Error('Drive 저장 실패 ('+res.status+'). 이전 자료는 유지됩니다. 통신 오류 후에는 새로고침하여 저장 여부를 확인하세요.');
    setSaveStatus('Drive 저장 완료 · '+new Date().toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'}));
  };
  const run=()=>navigator.locks?navigator.locks.request('eg-write-'+state.sheetId,action):action();
  const result=workspace.writeChain.then(run,run);workspace.writeChain=result.catch(()=>{});return result;
}
saveRubricForQuestion=async function(id,num,rubric){GradingCore.validateRubric(rubric);await atomicReplace([{name:'루브릭',match:r=>r[0]===id&&Number(r[1])===Number(num),rows:rubric.flatMap(c=>c.scales.map(s=>[id,Number(num),c.number,c.name,s.level,s.score,s.criterion,s.feedback]))}]);localStorage.removeItem(draftKey('rubric_'+id+'_'+num));};
saveStudents=async function(g,k,students){await atomicReplace([{name:'학생명단',match:r=>Number(r[0])===g&&Number(r[1])===k,rows:students.map(s=>[g,k,s.number,s.name])}]);};
function questionRows(id,questions){return questions.filter(q=>q.content?.trim()).map((q,i)=>[id,Number(q.number)||i+1,q.content,q.modelAnswer||'',q.keyElements||'',makeLabel(q),Number(q.page)||1,q.hint||'']);}
saveQuestionsForEvaluation=async function(id,qs){await atomicReplace([{name:'문항목록',match:r=>r[0]===id,rows:questionRows(id,qs)}]);};
createEvaluation=async function(data){const id='EV_'+crypto.randomUUID();await atomicReplace([{name:'평가목록',match:()=>false,rows:[[id,...evaluationRowValues(data,nowStr())]]},{name:'문항목록',match:()=>false,rows:questionRows(id,data.questions||[])}]);clearEvaluationDraft();return id;};
updateEvaluation=async function(id,data){const old=(await readSheet('평가목록')).find(r=>r[0]===id);if(!old)throw Error('평가가 없습니다.');await atomicReplace([{name:'평가목록',match:r=>r[0]===id,rows:[[id,...evaluationRowValues(data,old[8]||nowStr())]]},{name:'문항목록',match:r=>r[0]===id,rows:questionRows(id,data.questions||[])}]);clearEvaluationDraft();};
deleteEvaluationData=async function(id){await atomicReplace(['평가목록','문항목록','루브릭','채점결과','AI원본','학생페이지매핑','채점기준샘플','채점작업','채점이력'].map(name=>({name,match:r=>r[0]===id,rows:[]})));};
// AI connectivity: saved credentials, model-list access and successful generation are separate states.
getModel=function(){return getProvider()==='claude'?(localStorage.getItem(LS.CLAUDE_MODEL)||CLAUDE.default):(localStorage.getItem(LS.MODEL)||MODELS[0].id);};
renderApiKeyStatus=function(){renderProvider();const has=!!getAiKey();const verified=workspace.modelVerified===getModel()&&has;$('api-status-indicator').textContent=verified?'AI 테스트 완료':has?'키 저장됨 · 테스트 필요':'AI 설정';$('api-status-indicator').className='badge '+(verified?'badge-green':'badge-blue');$('api-key-status').textContent=getGeminiKey()?'이 브라우저에 API 키가 저장되어 있습니다.':'키를 입력한 뒤 사용할 모델을 확인하세요.';if($('claude-key-status'))$('claude-key-status').textContent=getClaudeKey()?'이 브라우저에 Claude API 키가 저장되어 있습니다.':'키를 입력한 뒤 연결 테스트를 실행하세요.';};
// 사용할 AI 선택: 고른 AI의 키 카드만 보이고, 모델 목록도 그 AI의 것으로 바뀐다.
function renderProvider(){const area=$('provider-select-area');if(!area)return;const cur=getProvider();
  const opts=[{id:'gemini',name:'Google Gemini',desc:'무료 키로 시작할 수 있습니다.'},{id:'claude',name:'Anthropic Claude',desc:'유료 키(크레딧)가 있을 때 고르세요. 무료 키는 없습니다.'}];
  area.innerHTML=opts.map(o=>`<label class="model-option ${o.id===cur?'selected':''}"><input type="radio" name="ai-provider" value="${o.id}" ${o.id===cur?'checked':''}><div><strong>${o.name}</strong><span class="desc">${o.desc}</span></div></label>`).join('');
  area.querySelectorAll('input').forEach(e=>e.onchange=()=>selectProvider(e.value));
  $('card-gemini-key').hidden=cur==='claude';$('card-claude-key').hidden=cur!=='claude';}
function selectProvider(id){if(workspace.busy)return showToast('채점을 일시정지한 뒤 변경하세요.');localStorage.setItem(LS.PROVIDER,id==='claude'?'claude':'gemini');workspace.modelVerified='';renderApiKeyStatus();renderModelSelect();showToast(aiName()+'(으)로 바꿨습니다. '+(getAiKey()?'연결 테스트를 실행해 주세요.':'API 키를 입력해 주세요.'));}
async function saveClaudeKey(){const key=$('claude-key-input').value.trim();if(!key||key.length<20)return showToast('API 키를 확인하세요.');localStorage.setItem(LS.CLAUDE_KEY,key);$('claude-key-input').value='';workspace.modelVerified='';renderApiKeyStatus();await testModel();}
function deleteClaudeKey(){if(!confirm('저장된 Claude API 키를 삭제할까요?'))return;localStorage.removeItem(LS.CLAUDE_KEY);workspace.modelVerified='';renderApiKeyStatus();showToast('Claude API 키를 삭제했습니다');}
async function refreshClaudeModels(){try{if(!getClaudeKey())throw Error('먼저 Claude API 키를 저장하세요.');let res;try{res=await fetch(CLAUDE.modelsUrl,{headers:claudeHeaders(getClaudeKey()),signal:AbortSignal.timeout(30000)});}catch{throw Error('모델 목록을 불러오지 못했습니다. 추천 모델을 그대로 쓰셔도 됩니다.');}if(!res.ok)throw Error('모델 목록 조회 실패 ('+res.status+')');const data=await res.json();workspace.claudeModels=(data.data||[]).filter(m=>isClaudeModel(m.id)).map(m=>({id:m.id,name:m.display_name||m.id,desc:m.id}));if(!workspace.claudeModels.length)throw Error('사용 가능한 Claude 모델을 찾지 못했습니다.');renderModelSelect();const ok=CLAUDE.list.filter(m=>workspace.claudeModels.some(x=>x.id===m.id)).length;showToast('추천 모델 '+ok+'/'+CLAUDE.list.length+'개 사용 가능 · 전체 '+workspace.claudeModels.length+'개');}catch(e){showToast(e.message);}}
selectModel=function(id){localStorage.setItem(getProvider()==='claude'?LS.CLAUDE_MODEL:LS.MODEL,id);workspace.modelVerified='';renderModelSelect();renderApiKeyStatus();};
// 모델 선택: 권장 모델을 먼저, 나머지는 접어 둔다. 채점에 쓸 수 없는 모델(이미지·음성·임베딩 등)은 숨긴다.
const MODEL_HIDE=/(tts|image|imagen|embedding|embed|aqa|live|audio|native-audio|robotics|computer-use|learnlm|gemma|veo|lyria|thinking-exp|-exp)/i;
function modelGroups(){const claude=getProvider()==='claude',REC=claude?CLAUDE.list:MODELS,list=claude?workspace.claudeModels:workspace.models;const fetched=list.length?list:null;const cur=getModel();
  const rec=REC.map((m,i)=>{const live=fetched?fetched.find(x=>x.id===m.id):null;return {id:m.id,name:m.name,desc:m.desc,rank:i,available:fetched?!!live:null};});
  const others=fetched?fetched.filter(m=>!REC.some(r=>r.id===m.id)&&!MODEL_HIDE.test(m.id)).sort((a,b)=>b.id.localeCompare(a.id)):[];
  if(fetched&&!rec.some(r=>r.id===cur)&&!others.some(o=>o.id===cur)&&fetched.some(f=>f.id===cur))others.unshift(fetched.find(f=>f.id===cur));
  return {rec,others,hidden:fetched?fetched.length-others.length-rec.filter(r=>r.available).length:0};}
renderModelSelect=function(){const cur=getModel();const {rec,others,hidden}=modelGroups();
  const opt=(m,badge)=>`<label class="model-option ${m.id===cur?'selected':''} ${m.available===false?'disabled':''}"><input type="radio" name="ai-model" value="${escapeHtml(m.id)}" ${m.id===cur?'checked':''} ${m.available===false?'disabled':''}><div><strong>${badge||''}${escapeHtml(m.name)}</strong><span class="desc">${escapeHtml(m.available===false?'이 API 키로는 사용할 수 없는 모델입니다.':m.desc||m.id)}</span></div></label>`;
  const claude=getProvider()==='claude',loaded=(claude?workspace.claudeModels:workspace.models).length;
  const badges=claude?['<span class="badge badge-green">추천</span> ','<span class="badge badge-amber">저비용</span> ','<span class="badge badge-purple">정밀·고비용</span> ']:['<span class="badge badge-green">추천</span> ','<span class="badge badge-blue">신뢰도 우선</span> ','<span class="badge badge-amber">무료·저비용</span> ','<span class="badge badge-purple">정밀·고비용</span> '];
  const curOther=others.some(o=>o.id===cur);
  $('model-select-area').innerHTML=`<p class="helper">처음이라면 <strong>추천</strong> 모델을 그대로 쓰세요. ${claude?'Claude는 쓴 만큼 크레딧이 빠져나갑니다. 학생이 많으면 <strong>저비용</strong>을 고르세요.':'무료 키로 학생이 많으면 <strong>무료·저비용</strong>을 고르세요.'}${loaded?'':' "사용 가능한 모델 불러오기"를 누르면 내 키로 쓸 수 있는지 표시됩니다.'}</p>`+rec.map((m,i)=>opt(m,badges[i])).join('')+
   (others.length?`<details class="model-more" ${curOther?'open':''}><summary>다른 모델 ${others.length}개 보기 (고급)</summary><p class="helper">채점 품질을 확인하지 않은 모델입니다. 바꾸면 품질 테스트로 먼저 확인하세요.${hidden>0?' 채점에 쓸 수 없는 모델 '+hidden+'개는 숨겼습니다.':''}</p>${others.map(m=>opt(m)).join('')}</details>`:'');
  $('model-select-area').querySelectorAll('input').forEach(e=>e.onchange=()=>selectModel(e.value));};
async function refreshModels(){if(getProvider()==='claude')return refreshClaudeModels();try{if(!getGeminiKey())throw Error('먼저 API 키를 저장하세요.');let token='',all=[];do{const res=await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000'+(token?'&pageToken='+encodeURIComponent(token):''),{headers:{'x-goog-api-key':getGeminiKey()},signal:AbortSignal.timeout(30000)});if(!res.ok)throw Error('모델 목록 조회 실패 ('+res.status+')');const data=await res.json();all.push(...(data.models||[]));token=data.nextPageToken||'';}while(token);workspace.models=all.filter(m=>m.supportedGenerationMethods?.includes('generateContent')&&/^models\/gemini-/.test(m.name)).map(m=>({id:m.name.replace('models/',''),name:m.displayName||m.name,desc:m.name.replace('models/','')}));if(!workspace.models.length)throw Error('사용 가능한 Gemini 생성 모델을 찾지 못했습니다.');if(!workspace.models.some(m=>m.id===getModel())){const ok=MODELS.find(m=>workspace.models.some(x=>x.id===m.id));selectModel(ok?ok.id:workspace.models[0].id);}renderModelSelect();const ok=MODELS.filter(m=>workspace.models.some(x=>x.id===m.id)).length;showToast('추천 모델 '+ok+'/'+MODELS.length+'개 사용 가능 · 전체 '+workspace.models.length+'개');}catch(e){showToast(e.message);}}
saveApiKey=async function(){const key=$('api-key-input').value.trim();if(!key||key.length<20)return showToast('API 키를 확인하세요.');try{const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models',{headers:{'x-goog-api-key':key},signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('키 확인 실패 ('+r.status+')');localStorage.setItem(LS.GEMINI_KEY,key);workspace.modelVerified='';$('api-key-input').value='';renderApiKeyStatus();await refreshModels();}catch(e){showToast(e.message);}};
async function testModel(){const out=$('model-test-status');if(out)out.textContent='선택 모델에 짧은 테스트 요청을 보내는 중…';try{await geminiRequest([{text:'Return JSON: {"ok": true}'}],{model:getModel(),maxTokens:256,retries:0});workspace.modelVerified=getModel();renderApiKeyStatus();if(out)out.textContent='연결 테스트 완료 · 실제 PDF 인식 품질은 대표 답안으로 확인하세요.';showToast('선택 모델의 생성 호출이 정상입니다.');}catch(e){workspace.modelVerified='';renderApiKeyStatus();if(out)out.textContent=e.message;showToast(e.message);}}
const baseSwitchTab=switchTab;
switchTab=function(name){captureDrafts();if(workspace.busy&&!['grading','results'].includes(name)){showToast('채점을 일시정지한 뒤 준비 내용을 변경하세요.');return;}if(workspace.tab==='results'&&name!=='results'&&guardReview())return;workspace.tab=name;baseSwitchTab(name);renderContext();if(name==='evaluations')loadEvaluations();if(name==='results')loadResults().catch(e=>showToast(e.message));};
function renderContext(){const ev=findEvaluation(workspace.evaluationId);const box=$('workspace-context');box.hidden=!ev;if(!ev)return;box.innerHTML=`<div><strong>${escapeHtml(ev.name)}</strong><div class="save-state" id="save-state">${ev.grade}학년 · ${escapeHtml(ev.subject)} · ${workspace.demo?'샘플 체험 · 외부 저장 없음':'기록은 내 Drive에 저장'}</div></div><div class="workflow-steps"><button onclick="openRubricEditor(workspace.evaluationId)" class="${workspace.tab==='rubric'?'active':''}">1 문항·기준</button><button onclick="openGrading(workspace.evaluationId)" class="${workspace.tab==='grading'?'active':''}">2 답안·채점</button><button onclick="switchTab('results')" class="${workspace.tab==='results'?'active':''}">3 검토·결과</button></div>`;}
async function openGrading(id){workspace.evaluationId=id;switchTab('grading');await prepareGradingTab();$('grading-eval-select').value=id;if(!$('grading-class-select').value&&state.classes.length===1)$('grading-class-select').value=state.classes[0].grade+'_'+state.classes[0].class;await onGradingSetupChanged();renderContext();}
const baseSetupChanged=onGradingSetupChanged;
onGradingSetupChanged=async function(){workspace.evaluationId=$('grading-eval-select').value;renderContext();await baseSetupChanged();};
const baseOpenRubric=openRubricEditor;
openRubricEditor=async function(id){captureDrafts();workspace.evaluationId=id;await baseOpenRubric(id);renderContext();};
const baseRenderRubric=renderRubricEditor;
renderRubricEditor=function(){const q=state.currentQuestions[state.currentQuestionIndex];if(q){const saved=readLocal(draftKey('rubric_'+state.currentEvaluation.id+'_'+q.number));if(saved&&!state.rubricDraft[q.number])state.rubricDraft[q.number]=saved;}baseRenderRubric();};
let activeEvaluationDraft='';
const baseRenderEvaluation=renderEvaluationForm;
renderEvaluationForm=function(ev,qs){activeEvaluationDraft='evaluation_'+(ev?.id||'new');baseRenderEvaluation(ev,qs);const draft=readLocal(draftKey(activeEvaluationDraft));if(draft){const notice=document.createElement('div');notice.className='info-box';notice.innerHTML='이 브라우저에 작성 중이던 내용이 있습니다. <button class="btn btn-small" id="restore-evaluation">임시저장 복구</button>';$('modal-box').prepend(notice);$('restore-evaluation').onclick=()=>{for(const [id,val] of Object.entries(draft.fields)){const el=$(id);if(el){if(el.type==='checkbox')el.checked=val;else el.value=val;}}const r=document.querySelector('input[name="eval-type"][value="'+draft.type+'"]');if(r)r.checked=true;onEvalTypeChange();state.formQuestions=draft.questions||[];if(draft.type==='다중문항')renderQuestionsInput();notice.remove();showToast('작성 중인 내용을 복구했습니다.');};}};
function clearEvaluationDraft(){if(activeEvaluationDraft)localStorage.removeItem(draftKey(activeEvaluationDraft));activeEvaluationDraft='';}
function captureDrafts(){if(workspace.demo)return;if($('ev-name')&&activeEvaluationDraft){collectFormQuestions();const fields={};$('modal-box').querySelectorAll('[id^="ev-"]').forEach(e=>{if('value'in e)fields[e.id]=e.type==='checkbox'?e.checked:e.value;});saveLocal(draftKey(activeEvaluationDraft),{fields,type:document.querySelector('input[name="eval-type"]:checked')?.value,questions:state.formQuestions});}if(workspace.tab==='rubric'&&state.currentEvaluation&&document.querySelector('.criterion-editor')){const q=state.currentQuestions[state.currentQuestionIndex];if(q){const r=collectRubricFromUI(true);state.rubricDraft[q.number]=r;saveLocal(draftKey('rubric_'+state.currentEvaluation.id+'_'+q.number),r);setSaveStatus('이 브라우저에 임시저장됨 · 루브릭 저장 시 Drive 반영');}}}
const baseCloseModal=closeModal;
closeModal=function(){captureDrafts();baseCloseModal();activeEvaluationDraft='';};
let draftTimer;document.addEventListener('input',()=>{clearTimeout(draftTimer);draftTimer=setTimeout(captureDrafts,600);});
window.addEventListener('beforeunload',e=>{captureDrafts();if(workspace.busy){e.preventDefault();e.returnValue='';}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('modal-overlay').classList.contains('show'))closeModal();if(e.key==='Tab'&&$('modal-overlay').classList.contains('show')){const items=[...$('modal-box').querySelectorAll('button,input,select,textarea,a,[tabindex]')].filter(x=>!x.disabled&&x.offsetParent!==null);if(items.length){if(e.shiftKey&&document.activeElement===items[0]){e.preventDefault();items.at(-1).focus();}else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0].focus();}}}});
const baseShowModal=showModal;showModal=function(html){baseShowModal(html);$('modal-box').focus();};
renderEvaluationList=function(){const q=($('evaluation-search')?.value||'').toLowerCase();const rows=state.evaluations.slice().reverse().filter(e=>(e.name+e.subject).toLowerCase().includes(q));$('evaluation-list').innerHTML=rows.length?rows.map(ev=>`<article class="eval-card"><div class="card-meta"><span class="badge badge-blue">${ev.grade}학년 · ${escapeHtml(ev.subject)}</span><span class="badge badge-green">${ev.questionCount}문항</span></div><div class="card-title">${escapeHtml(ev.name)}</div><p class="muted">${escapeHtml(ev.unit||'단원 미입력')}</p><div class="eval-status">${evaluationStatus(ev.id)}</div><div class="card-actions"><button class="btn btn-primary" data-action="continue" data-id="${escapeHtml(ev.id)}">이어서 작업 →</button><button class="btn btn-secondary btn-small" data-action="rubric" data-id="${escapeHtml(ev.id)}">채점 기준</button><button class="btn btn-ghost btn-small" data-action="edit" data-id="${escapeHtml(ev.id)}">수정</button><button class="btn btn-ghost btn-small" data-action="copy" data-id="${escapeHtml(ev.id)}">복제</button><button class="btn btn-ghost btn-small" data-action="delete" data-id="${escapeHtml(ev.id)}">삭제</button></div></article>`).join(''):'<div class="card empty-state">'+(q?'검색 결과가 없습니다.':'아직 평가가 없습니다. 새 평가 만들기로 시작하세요.')+'</div>';$('evaluation-list').querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>{const id=b.dataset.id;({continue:continueEvaluation,rubric:openRubricEditor,edit:showEvaluationForm,copy:duplicateEvaluation,delete:confirmDeleteEvaluation})[b.dataset.action](id);});};
function evaluationStatus(id){const rs=workspace.summary.filter(r=>r[0]===id);return rs.length?`${rs.filter(r=>r[12]==='확정').length}/${rs.length}명 확정 · ${rs.filter(r=>r[12]!=='확정').length}명 검토 대기`:'문항과 채점 기준을 준비해 주세요.';}
async function continueEvaluation(id){workspace.evaluationId=id;const r=workspace.summary.some(r=>r[0]===id);if(r)switchTab('results');else{const rubrics=await getRubricRows(id);if(rubrics.length)await openGrading(id);else await openRubricEditor(id);}}
const baseLoadEvaluations=loadEvaluations;
loadEvaluations=async function(){await baseLoadEvaluations();try{workspace.summary=(await readSheet('채점결과')).slice(1);$('dashboard-summary').innerHTML=`<div class="summary-grid"><div><small>내 평가</small><strong>${state.evaluations.length}</strong><small>평가별로 준비하고 이어가기</small></div><div><small>검토 대기</small><strong>${workspace.summary.filter(r=>r[12]!=='확정').length}</strong><small>선생님의 확인을 기다립니다</small></div><div><small>확정된 답안</small><strong>${workspace.summary.filter(r=>r[12]==='확정').length}</strong><small>피드백 출력 가능</small></div></div>`;renderEvaluationList();}catch(e){showToast(e.message);}};
// Restore file identity together with page mappings; legacy rows remain readable.
getPageMappings=async function(id,g,k){return(await readSheet('학생페이지매핑')).slice(1).filter(r=>r[0]===id&&Number(r[1])===g&&Number(r[2])===k).map(r=>({number:Number(r[3]),startPage:Number(r[4])||0,endPage:Number(r[5])||0,isAbsent:r[6]==='예'||isTrue(r[6]),note:String(r[7]||''),pdfId:String(r[8]||''),mode:String(r[9]||'unified'),keepBlank:isTrue(r[10])}));};
savePageMappings=async function(id,g,k,maps){const m=state.match;await atomicReplace([{name:'학생페이지매핑',match:r=>r[0]===id&&Number(r[1])===g&&Number(r[2])===k,rows:maps.map(x=>[id,g,k,x.number,x.startPage||0,x.endPage||0,x.isAbsent?'예':'아니오',x.note||'',m.mode==='unified'?m.selectedPdfId||'':m.individual[x.number]||'',m.mode,!!x.keepBlank])}]);};
const baseRefreshMatching=refreshMatching;
refreshMatching=async function(){const previous=state.match;await baseRefreshMatching();const m=state.match;if(!m)return;const same=previous&&previous.evId===m.evId&&previous.grade===m.grade&&previous.classNum===m.classNum;const saved=await getPageMappings(m.evId,m.grade,m.classNum);if(same){m.mode=previous.mode;m.mappings=previous.mappings;m.selectedPdfId=previous.selectedPdfId;m.individual=previous.individual;}else if(saved.length){m.mode=saved[0].mode;for(const x of m.mappings){const s=saved.find(y=>y.number===x.number);if(s)Object.assign(x,s);}if(m.mode==='unified'){const id=saved.find(s=>s.pdfId)?.pdfId;if(id)m.selectedPdfId=id;}else{m.individual={};saved.forEach(s=>{if(s.pdfId)m.individual[s.number]=s.pdfId;});}}m.pageCount=m.selectedPdfId?state.pageCounts[m.selectedPdfId]||0:0;renderModeToggle();renderMatching();if(m.selectedPdfId)await loadPageCount(m.selectedPdfId);};
toggleAbsent=function(num,on){const m=state.match,x=m.mappings.find(v=>v.number===num);if(!x)return;if(on){const keep=confirm('결시생의 빈 답안지가 PDF에 포함되어 있나요?\n확인: 빈 답안지 포함 (페이지 유지)\n취소: 답안지 없음 (뒤 페이지를 당김)');x.keepBlank=keep;x.isAbsent=true;x.note=keep?'결시 · 빈 답안지 포함':'결시 · 답안지 없음';if(!keep){const amount=x.endPage-x.startPage+1;const oldEnd=x.endPage;x._previousStart=x.startPage;m.mappings.forEach(v=>{if(v!==x&&v.startPage>oldEnd){v.startPage-=amount;v.endPage-=amount;}});}}else{if(!x.keepBlank){const index=m.mappings.indexOf(x),before=m.mappings.slice(0,index).filter(v=>v.endPage>0).at(-1);const start=x.startPage||(before?before.endPage+1:1);m.mappings.slice(index+1).forEach(v=>{if(v.startPage>=start){v.startPage+=m.pps;v.endPage+=m.pps;}});x.startPage=start;x.endPage=start+m.pps-1;}x.isAbsent=false;x.keepBlank=false;x.note='';}m.savedMapping=false;renderMatching();};
setStartPage=function(num,val){const m=state.match,x=m.mappings.find(v=>v.number===num),n=Number(val);if(!x||!Number.isInteger(n)||n<1)return showToast('올바른 시작 쪽을 입력하세요.');x.startPage=n;x.endPage=n+m.pps-1;m.savedMapping=false;renderMatching();};
const baseRenderMatching=renderMatching;
renderMatching=function(){baseRenderMatching();const m=state.match;if(!m)return;$('matching-body').querySelectorAll('input[type=number]').forEach(e=>e.title='이 학생의 페이지만 변경합니다. 중복 페이지는 채점 전에 검사합니다.');if(m.mode==='individual')$('matching-body').insertAdjacentHTML('beforeend','<button class="btn btn-secondary" onclick="saveMappingUI()">답안 연결 저장</button>');};
const originalReadSheet=readSheet;let demoSheets={};
readSheet=async function(name){return workspace.demo?structuredClone(demoSheets[name]||[]):originalReadSheet(name);};

function clearLocalDrafts(){if(workspace.busy)return showToast('채점을 먼저 일시정지하세요.');if(!confirm('이 브라우저의 평가·루브릭·검토 초안, 품질 테스트 답안·결과와 복구 기록을 삭제할까요? Drive 기록은 유지됩니다.'))return;const keys=[];for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k.startsWith('eg_v4_'))keys.push(k);}keys.forEach(k=>localStorage.removeItem(k));if(typeof quality!=='undefined'){quality.key='';quality.suite=null;quality.report=null;}showToast('브라우저 임시 기록을 삭제했습니다.');}
function restoreReviewDraft(){const j=currentJob();if(!j)return;const d=readLocal(draftKey('review_'+jobIdentity(j)));if(!d)return;if(d.version!==j.version)return showToast('기준 버전이 달라 이 초안을 복구할 수 없습니다.');if(!confirm('현재 화면에 브라우저의 검토 초안을 불러올까요? Drive에는 저장 버튼을 눌러야 반영됩니다.'))return;Object.assign(j,d);localStorage.removeItem(draftKey('review_'+jobIdentity(j)));showReview(j);grading.reviewDirty=true;}
// Values interpolated into legacy inline handlers must survive both HTML and JS parsing.
escapeJs=function(s){return String(s??'').replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/[&<>"\n\r]/g,c=>({'&':'\\x26','<':'\\x3c','>':'\\x3e','"':'\\x22','\n':'\\n','\r':'\\r'}[c]));};
function getPickerKey(){return localStorage.getItem('eg_picker_key')||'';}
function showSheetConnectionOptions(){showModal(`<div class="modal-header"><strong>기존 평가 시트 연결</strong><button class="modal-close" onclick="closeModal()">×</button></div><p class="helper">이 앱에서 이전에 사용한 시트는 주소로 연결할 수 있습니다. 아직 접근을 허용하지 않은 파일은 Google 파일 선택 창에서 선택해야 합니다.</p><div class="form-row"><label for="sheet-url">Google 스프레드시트 주소</label><input type="text" id="sheet-url" placeholder="https://docs.google.com/spreadsheets/d/…"></div><div id="sheet-url-error" role="status"></div><div class="toolbar"><button class="btn btn-primary" onclick="connectSheetUrl()">주소로 연결</button><button class="btn btn-secondary" onclick="closeModal();pickExistingSheet()">Google에서 파일 선택</button></div>`);}
async function connectSheetUrl(){const value=$('sheet-url').value.trim();const id=value.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1];if(!id)return $('sheet-url-error').textContent='Google 스프레드시트 주소를 입력하세요.';const before=state.sheetId;try{state.sheetId=id;await checkAndMigrateSheet(false);localStorage.setItem(LS.SHEET_ID,id);tagSheet(id,true);closeModal();showApp();}catch(e){state.sheetId=before;$('sheet-url-error').textContent=e.message+' · 처음 사용하는 파일이라면 Google 파일 선택기로 접근 권한을 부여하세요.';}}
function showPickerSettings(){showModal(`<div class="modal-header"><strong>Google 파일 선택기 설정</strong><button class="modal-close" onclick="closeModal()">×</button></div><p class="helper">Google 파일 선택 창을 여는 데 쓰는 키입니다. Gemini 키와 별개입니다. 이 앱에는 기본 키가 들어 있어 <strong>보통은 입력할 필요가 없습니다.</strong> 파일 선택 창이 열리지 않을 때만 관리자 안내에 따라 입력하세요.</p><p class="helper">이 설정 없이도 새 시트를 만들거나 PDF를 기기에서 직접 업로드할 수 있습니다.</p><div class="form-row"><label for="picker-key">Picker API 키</label><input id="picker-key" type="password" autocomplete="off" placeholder="이 브라우저에만 저장"></div><div class="toolbar"><button class="btn btn-primary" onclick="savePickerKey()">브라우저에 저장</button><button class="btn btn-ghost" onclick="localStorage.removeItem('eg_picker_key');closeModal();showToast('파일 선택기 키를 삭제했습니다.')">키 삭제</button></div>`);}
function savePickerKey(){const key=$('picker-key').value.trim();if(key.length<20)return showToast('키를 확인하세요.');localStorage.setItem('eg_picker_key',key);closeModal();showToast('파일 선택기 키를 이 브라우저에 저장했습니다.');}

/* ============================================================
   계정에서 채점 시트 자동 찾기 — 다른 기기·브라우저에서 로그인해도 같은 시트로 이어지게
   drive.file 권한으로는 이 앱이 만들었거나 이 앱으로 연 파일만 보이므로, 보이는 스프레드시트 = 이 앱의 시트 후보
   ============================================================ */
const SHEET_MIME='application/vnd.google-apps.spreadsheet';
async function findMySheets(){
  const files=await driveList(`mimeType='${SHEET_MIME}' and trashed=false`,'id,name,modifiedTime,appProperties');
  const tagged=files.filter(f=>f.appProperties&&f.appProperties.egApp==='1');
  const rest=files.filter(f=>!tagged.includes(f)).sort((a,b)=>String(b.modifiedTime||'').localeCompare(String(a.modifiedTime||''))).slice(0,8);
  // 표시가 없는 파일은 '평가목록' 탭이 있는지로 채점 시트인지 확인
  const checked=await Promise.all(rest.map(async f=>{try{const r=await authFetch(`https://sheets.googleapis.com/v4/spreadsheets/${f.id}?fields=sheets.properties.title`);if(!r.ok)return null;const m=await r.json();return (m.sheets||[]).some(s=>s.properties.title==='평가목록')?f:null;}catch(e){return null;}}));
  return tagged.concat(checked.filter(Boolean));
}
async function tagSheet(id,main){
  try{const props={egApp:'1'};if(main)props.egMain=String(Date.now());await authFetch(DRIVE_API+'/'+id+'?fields=id',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({appProperties:props})});}catch(e){}
}
async function useSheet(id,message){
  const before=state.sheetId;
  try{state.sheetId=id;await checkAndMigrateSheet(false);localStorage.setItem(LS.SHEET_ID,id);tagSheet(id,true);closeModal();showApp();if(message)showToast(message);return true;}
  catch(e){state.sheetId=before;const el=$('connect-status');if(el)el.textContent='⚠ '+e.message;return false;}
}
async function sheetEvalCount(id){try{const r=await authFetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent('평가목록!A2:A')}`);if(!r.ok)return null;return ((await r.json()).values||[]).filter(v=>v[0]).length;}catch(e){return null;}}
async function mySheetsHtml(list,currentId){
  const counts=await Promise.all(list.slice(0,8).map(f=>sheetEvalCount(f.id)));
  return `<div class="my-sheets"><strong>이 계정에서 찾은 채점 시트 ${list.length}개</strong><p class="helper">쓰실 시트를 고르면 다른 기기에서도 그 시트로 자동 연결됩니다.</p>${list.slice(0,8).map((f,i)=>`<div class="my-sheet"><div><b>${escapeHtml(f.name)}</b>${f.id===currentId?' <span class="badge">지금 사용 중</span>':''}<br><span class="helper">평가 ${counts[i]==null?'?':counts[i]}개 · 마지막 수정 ${escapeHtml(String(f.modifiedTime||'').slice(0,10))} · <a href="https://docs.google.com/spreadsheets/d/${f.id}" target="_blank" rel="noopener">시트 열기</a></span></div><button class="btn btn-primary btn-small" onclick="useSheet('${f.id}','이 시트로 연결했습니다. 다른 기기에서도 이 시트가 열립니다.')">이 시트 사용</button></div>`).join('')}</div>`;
}
// 로그인 직후 연결된 시트가 없을 때: 찾아서 하나로 정해지면 바로 연결, 여러 개면 목록을 보여 준다
async function autoConnectSheet(allowAuto){
  showConnect();const el=$('connect-status');el.innerHTML='<span class="spinner"></span>이 계정에서 쓰던 채점 시트를 찾는 중...';
  let files=[];try{files=await findMySheets();}catch(e){el.textContent='';return false;}
  const pick=GradingCore.chooseSheet(files);
  if(allowAuto&&pick.auto&&await useSheet(pick.auto,'이 계정에서 쓰던 채점 시트를 찾아 연결했습니다.'))return true;
  if(pick.list.length)el.innerHTML=await mySheetsHtml(pick.list,null);
  else el.innerHTML='이 계정에서 이 앱으로 만든 채점 시트를 찾지 못했습니다. 처음이면 "새 스프레드시트 만들기"를, Apps Script 버전에서 쓰던 시트가 있으면 "기존 스프레드시트 연결"을 눌러 주세요.';
  return false;
}
// 이미 연결된 기기: 주 시트 표시가 아직 어디에도 없으면 지금 시트를 주 시트로 표시해 다른 기기가 따라오게 한다
async function markCurrentSheetIfNone(){
  try{const files=await driveList(`mimeType='${SHEET_MIME}' and trashed=false`,'id,appProperties');const mains=files.filter(f=>f.appProperties&&Number(f.appProperties.egMain)>0);
    if(!mains.length)return tagSheet(state.sheetId,true);
    const top=mains.sort((a,b)=>Number(b.appProperties.egMain)-Number(a.appProperties.egMain))[0];
    if(top.id!==state.sheetId){const box=$('workspace-context');if(box){box.hidden=false;box.innerHTML='⚠ 다른 기기에서는 다른 채점 시트를 쓰고 있습니다. 평가가 나뉘어 저장되지 않도록 <button class="btn btn-ghost btn-small" onclick="showMySheets()">시트 목록에서 하나로 맞추기</button>';}}
  }catch(e){}
}
async function showMySheets(){
  showModal('<div class="modal-header"><strong>내 계정의 채점 시트</strong><button class="modal-close" onclick="closeModal()">×</button></div><div id="my-sheets-box"><span class="spinner"></span>찾는 중...</div>');
  try{const files=await findMySheets();const box=$('my-sheets-box');if(!box)return;box.innerHTML=files.length?await mySheetsHtml(GradingCore.chooseSheet(files).list,state.sheetId):'<p class="helper">이 계정에서 찾은 채점 시트가 없습니다.</p>';}
  catch(e){const box=$('my-sheets-box');if(box)box.textContent='시트 목록을 불러오지 못했습니다: '+e.message;}
}
disconnectSheet=function(){if(!confirm('이 브라우저에서 스프레드시트 연결을 해제할까요? (시트 자체는 삭제되지 않습니다)'))return;localStorage.removeItem(LS.SHEET_ID);state.sheetId=null;autoConnectSheet(false);};
