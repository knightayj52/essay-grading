// AI 선택(Gemini / Claude) 회귀 테스트 — 실제 통신 없이 가짜 fetch로 요청 모양과 응답 처리를 확인한다.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
function setup(){const dom=new JSDOM(fs.readFileSync('index.html','utf8'),{url:'https://example.org/essay-grading/',runScripts:'outside-only',pretendToBeVisual:true});const w=dom.window;w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;w.AbortSignal=AbortSignal;w.confirm=()=>true;w.scrollTo=()=>{};w.fetch=async()=>{throw Error('Unexpected real network request');};Object.defineProperty(w.crypto,'subtle',{value:crypto.subtle});for(const file of ['core.js','app.js','workspace.js','grading.js','quality-core.js','quality-test.js'])vm.runInContext(fs.readFileSync(file,'utf8'),dom.getInternalVMContext(),{filename:file});return{w,dom,run:s=>vm.runInContext(s,dom.getInternalVMContext())};}
const reply=(status,body,headers={})=>({ok:status>=200&&status<300,status,headers:{get:k=>headers[k.toLowerCase()]??null},json:async()=>body});
const claudeOk=(text,extra={})=>reply(200,{type:'message',model:'claude-sonnet-5-5',content:[{type:'thinking',thinking:'(생각)',signature:'x'},{type:'text',text}],stop_reason:'end_turn',usage:{input_tokens:120,output_tokens:30},...extra});
const claudeErr=(status,type,message)=>reply(status,{type:'error',error:{type,message}});
const visible=(t,id)=>!t.w.document.getElementById(id).hidden;
const options=t=>[...t.w.document.querySelectorAll('#model-select-area input[name="ai-model"]')].map(e=>e.value);

test('default stays Gemini; choosing Claude swaps the key card and the model list without touching Gemini settings',()=>{const t=setup();try{
  t.w.localStorage.setItem('eg_gemini_key','AIza-test-gemini-key-000');t.w.localStorage.setItem('eg_model','gemini-3.8-flash');
  t.w.renderApiKeyStatus();t.w.renderModelSelect();
  assert.equal(t.run('getProvider()'),'gemini');assert.equal(visible(t,'card-gemini-key'),true);assert.equal(visible(t,'card-claude-key'),false);
  assert.equal(t.run('getModel()'),'gemini-3.8-flash');assert.ok(options(t).every(id=>id.startsWith('gemini-')));
  t.w.selectProvider('claude');
  assert.equal(t.run('getProvider()'),'claude');assert.equal(visible(t,'card-gemini-key'),false);assert.equal(visible(t,'card-claude-key'),true);
  assert.deepEqual(options(t),['claude-sonnet-5-5','claude-haiku-5-5','claude-opus-5-5']);
  assert.equal(t.run('getModel()'),'claude-sonnet-5-5');assert.equal(t.run('getAiKey()'),'');
  assert.match(t.w.document.querySelector('#api-status-indicator').textContent,/AI 설정/);
  t.w.selectModel('claude-haiku-5-5');
  assert.equal(t.w.localStorage.getItem('eg_claude_model'),'claude-haiku-5-5');assert.equal(t.w.localStorage.getItem('eg_model'),'gemini-3.8-flash');
  t.w.selectProvider('gemini');
  assert.equal(t.run('getModel()'),'gemini-3.8-flash');assert.equal(t.run('getAiKey()'),'AIza-test-gemini-key-000');assert.equal(visible(t,'card-gemini-key'),true);
}finally{t.dom.window.close();}});

test('Claude request: browser headers, no sampling parameters, images converted, JSON read from a fenced reply',async()=>{const t=setup();try{
  t.w.localStorage.setItem('eg_provider','claude');t.w.localStorage.setItem('eg_claude_key','sk-ant-test-key-0000000');
  let call;t.w.fetch=async(url,o)=>{call={url,headers:o.headers,body:JSON.parse(o.body)};return claudeOk('```json\n{"status":"readable","text":"답안"}\n```');};
  let meta;const out=await t.w.geminiRequest([{text:'채점 지시문'},{inlineData:{mimeType:'image/jpeg',data:'SlBH'}}],{onResponse:m=>{meta=m;}});
  assert.deepEqual(JSON.parse(JSON.stringify(out)),{status:'readable',text:'답안'});
  assert.equal(call.url,'https://api.anthropic.com/v1/messages');
  assert.equal(call.headers['x-api-key'],'sk-ant-test-key-0000000');assert.equal(call.headers['anthropic-version'],'2023-06-01');assert.equal(call.headers['anthropic-dangerous-direct-browser-access'],'true');
  assert.equal(call.body.model,'claude-sonnet-5-5');assert.ok(call.body.max_tokens>=8192+12000);
  for(const k of ['temperature','top_p','top_k','thinking'])assert.equal(k in call.body,false,k+' must not be sent');
  const c=call.body.messages[0].content;
  assert.equal(c[0].type,'text');assert.deepEqual(c[1],{type:'image',source:{type:'base64',media_type:'image/jpeg',data:'SlBH'}});
  assert.match(c[c.length-1].text,/JSON만 출력/);
  assert.equal(meta.modelVersion,'claude-sonnet-5-5');assert.equal(meta.usageMetadata.promptTokenCount,120);assert.equal(meta.usageMetadata.candidatesTokenCount,30);assert.equal(meta.usageMetadata.totalTokenCount,150);
}finally{t.dom.window.close();}});

test('the model name decides where a request goes, so a job started on Gemini keeps using Gemini after switching',async()=>{const t=setup();try{
  t.w.localStorage.setItem('eg_provider','claude');t.w.localStorage.setItem('eg_claude_key','sk-ant-test-key-0000000');t.w.localStorage.setItem('eg_gemini_key','AIza-test-gemini-key-000');
  const urls=[];t.w.fetch=async(url,o)=>{urls.push([url,o.headers['x-goog-api-key']||o.headers['x-api-key']]);return url.includes('anthropic')?claudeOk('{"ok":true}'):reply(200,{candidates:[{finishReason:'STOP',content:{parts:[{text:'{"ok":true}'}]}}]});};
  await t.w.geminiRequest([{text:'x'}],{model:'gemini-3.7-flash'});await t.w.geminiRequest([{text:'x'}],{model:'claude-opus-5-5'});
  assert.match(urls[0][0],/generativelanguage\.googleapis\.com.*gemini-3\.7-flash/);assert.equal(urls[0][1],'AIza-test-gemini-key-000');
  assert.match(urls[1][0],/api\.anthropic\.com/);assert.equal(urls[1][1],'sk-ant-test-key-0000000');
  t.w.localStorage.removeItem('eg_claude_key');
  await assert.rejects(t.w.geminiRequest([{text:'x'}],{model:'claude-opus-5-5'}),/Claude API 키를 입력하세요/);
}finally{t.dom.window.close();}});

test('Claude errors: no credit and bad key stop at once; rate limit and overload retry; cut-off and unreadable replies are errors',async()=>{const t=setup();try{
  t.w.localStorage.setItem('eg_provider','claude');t.w.localStorage.setItem('eg_claude_key','sk-ant-test-key-0000000');
  t.run('setTimeout=f=>{f();return 0;}');   // 재시도 대기 시간을 건너뜀
  let n=0;t.w.fetch=async()=>{n++;return claudeErr(400,'invalid_request_error','Your credit balance is too low to access the Anthropic API.');};
  await assert.rejects(t.w.geminiRequest([{text:'x'}]),/크레딧이 부족합니다.*Gemini로 바꿔/);assert.equal(n,1);
  n=0;t.w.fetch=async()=>{n++;return claudeErr(401,'authentication_error','invalid x-api-key');};
  await assert.rejects(t.w.geminiRequest([{text:'x'}]),/Claude API 키를 확인하세요 \(401\)/);assert.equal(n,1);
  n=0;t.w.fetch=async()=>{n++;return n===1?claudeErr(429,'rate_limit_error','slow down'):n===2?claudeErr(529,'overloaded_error','Overloaded'):claudeOk('{"ok":true}');};
  assert.deepEqual(JSON.parse(JSON.stringify(await t.w.geminiRequest([{text:'x'}]))),{ok:true});assert.equal(n,3);
  n=0;t.w.fetch=async()=>{n++;return claudeErr(429,'rate_limit_error','slow down');};
  await assert.rejects(t.w.geminiRequest([{text:'x'}],{retries:0}),/사용 한도를 넘었습니다/);assert.equal(n,1);
  t.w.fetch=async()=>claudeOk('{"status":"read',{stop_reason:'max_tokens'});
  await assert.rejects(t.w.geminiRequest([{text:'x'}]),/완료되지 않았습니다 \(MAX_TOKENS\)/);
  t.w.fetch=async()=>claudeOk('채점할 수 없습니다.');
  await assert.rejects(t.w.geminiRequest([{text:'x'}]),/JSON 응답을 읽지 못했습니다/);
}finally{t.dom.window.close();}});

test('saving a Claude key runs a connection test; quality test can compare Gemini and Claude models when both keys exist',async()=>{const t=setup();try{
  t.w.selectProvider('claude');let n=0;t.w.fetch=async url=>{n++;assert.match(url,/api\.anthropic\.com\/v1\/messages/);return claudeOk('{"ok": true}');};
  t.w.document.querySelector('#claude-key-input').value='sk-ant-test-key-0000000';await t.w.saveClaudeKey();
  assert.equal(n,1);assert.equal(t.w.localStorage.getItem('eg_claude_key'),'sk-ant-test-key-0000000');assert.equal(t.w.document.querySelector('#claude-key-input').value,'');
  assert.match(t.w.document.querySelector('#api-status-indicator').textContent,/AI 테스트 완료/);
  assert.doesNotMatch(t.run('qualityOptions()'),/gemini-/);
  t.w.localStorage.setItem('eg_gemini_key','AIza-test-gemini-key-000');
  const both=t.run('qualityOptions()');assert.match(both,/claude-sonnet-5-5/);assert.match(both,/gemini-3\.7-flash/);
  t.w.fetch=async url=>{assert.match(url,/api\.anthropic\.com\/v1\/models/);return reply(200,{data:[{id:'claude-sonnet-5-5',display_name:'Claude Sonnet 5.5'},{id:'claude-next-9',display_name:'Claude Next 9'}]});};
  await t.w.refreshModels();
  assert.ok(options(t).includes('claude-next-9'));assert.equal(t.w.document.querySelectorAll('#model-select-area .model-option.disabled').length,2);
}finally{t.dom.window.close();}});

test('parseAiJson accepts plain, fenced and wrapped JSON and rejects prose',()=>{const t=setup();try{
  const p=s=>t.run('JSON.stringify(parseAiJson('+JSON.stringify(s)+'))');
  assert.equal(p('{"a":1}'),'{"a":1}');assert.equal(p('```json\n[1,2]\n```'),'[1,2]');assert.equal(p('결과입니다.\n{"a":{"b":[1]}}\n이상입니다.'),'{"a":{"b":[1]}}');assert.equal(p('JSON이 아닙니다'),undefined);
}finally{t.dom.window.close();}});

test('batch grading halts instead of failing every remaining student when credit runs out or the model is missing',()=>{
  const src=fs.readFileSync('grading.js','utf8'),m=src.match(/if\((\/[^/]+\/)\.test\(e\.message\)\)grading\.stop=true;/);assert.ok(m);const re=eval(m[1]);
  const t=setup();try{for(const r of [{code:400,raw:'Your credit balance is too low'},{code:401,raw:'x'},{code:404,raw:'x'}])assert.match(t.run('claudeErrorKo('+JSON.stringify(r)+',"claude-sonnet-5-5")'),re);
    assert.doesNotMatch(t.run('claudeErrorKo({code:429,raw:"x"},"m")'),re);assert.doesNotMatch(t.run('claudeErrorKo({code:529,raw:"x"},"m")'),re);}finally{t.dom.window.close();}});
