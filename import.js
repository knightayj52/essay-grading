/*
  © 2026 영쌤클래스 · 교육용으로 제작 · 무단 복제·재배포 금지
  만들어 둔 평가지·루브릭 파일로 평가 등록 — 화면
  흐름: 파일 올리기(HWPX·PDF) → AI가 문항·채점 기준으로 정리 → 교사가 확인·수정 → 저장
*/
(function () {
  'use strict';
  const IC = window.ImportCore;
  const IS = { step: 'upload', files: { sheet: null, rubric: null }, result: null, error: '' };
  const esc = s => escapeHtml(s);

  async function readFile(file) {
    const name = file.name || '', ext = (name.split('.').pop() || '').toLowerCase();
    if (ext === 'hwp') throw Error('옛 한글 형식(.hwp)은 읽을 수 없습니다. 한글에서 "다른 이름으로 저장하기 → 한글 표준 문서(*.hwpx)"로 저장해 올려 주세요.');
    const buf = await file.arrayBuffer();
    if (ext === 'hwpx') return IC.hwpxToText(buf, DOMParser);
    if (ext === 'pdf') {
      const doc = await pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise, pages = [];
      for (let i = 1; i <= Math.min(doc.numPages, 30); i++) {
        const items = (await (await doc.getPage(i)).getTextContent()).items, rows = new Map();
        items.forEach(it => { const y = Math.round(it.transform[5] / 4); if (!rows.has(y)) rows.set(y, []); rows.get(y).push(it); });
        pages.push([...rows.entries()].sort((a, b) => b[0] - a[0]).map(r => r[1].sort((a, b) => a.transform[4] - b.transform[4]).map(x => x.str).join(' ').trim()).filter(Boolean).join('\n'));
      }
      const text = pages.join('\n\n').trim();
      if (text.length < 30) throw Error('이 PDF에는 글자 정보가 없습니다(스캔한 문서). 한글(HWPX) 파일이나 글자가 들어 있는 PDF로 올려 주세요.');
      return text;
    }
    throw Error('한글(.hwpx) 또는 PDF 파일을 올려 주세요.');
  }

  function frame(title, body, actions) {
    const steps = [['upload', '① 파일 올리기'], ['review', '② 확인하고 고치기']];
    showModal(`<h2>${esc(title)}</h2>
      <div class="pp-steps">${steps.map(s => `<span class="${s[0] === IS.step ? 'on' : ''}">${s[1]}</span>`).join('')}</div>
      ${IS.error ? `<div class="info-box warn">${esc(IS.error)}</div>` : ''}
      ${body}
      <div class="modal-actions" style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">${actions}</div>`);
  }
  const fileLine = role => {
    const f = IS.files[role];
    return f ? `<div class="im-file"><b>${esc(f.name)}</b> <span class="helper">${f.error ? '⚠ ' + esc(f.error) : '글자 ' + f.text.length.toLocaleString() + '자를 읽었습니다'}</span>
      <button type="button" class="btn btn-ghost btn-small" onclick="ImportEval.clear('${role}')">빼기</button>
      ${f.text ? `<details><summary>앱이 읽은 내용 보기</summary><pre>${esc(f.text.slice(0, 6000))}${f.text.length > 6000 ? '\n…' : ''}</pre></details>` : ''}</div>` : '';
  };
  function renderUpload() {
    IS.step = 'upload';
    const ready = Object.values(IS.files).some(f => f && f.text);
    frame('파일로 평가 등록', `
      <div class="info-box">이미 만들어 둔 <b>평가지</b>와 <b>채점 기준표(루브릭)</b> 파일을 올리면, AI가 문항·예시 답안·채점 기준으로 정리해 줍니다. 저장하기 전에 직접 확인하고 고칠 수 있습니다.<br>
        <span class="helper">한글(.hwpx)과 글자가 들어 있는 PDF를 읽을 수 있습니다. 옛 형식(.hwp)은 한글에서 HWPX로 저장해 주세요. 파일의 글은 설정에서 고른 AI로 보내집니다.</span></div>
      <div class="form-row"><label>평가지 (문제지)</label><input type="file" accept=".hwpx,.pdf,.hwp" onchange="ImportEval.pick('sheet', this)">${fileLine('sheet')}</div>
      <div class="form-row"><label>채점 기준표 (루브릭) <span class="helper">— 평가지와 한 파일이면 비워 두세요</span></label><input type="file" accept=".hwpx,.pdf,.hwp" onchange="ImportEval.pick('rubric', this)">${fileLine('rubric')}</div>`,
      `<button class="btn btn-ghost" onclick="closeModal()">닫기</button>
       ${IS.result ? '<button class="btn btn-secondary" onclick="ImportEval.show(\'review\')">분석해 둔 결과 보기</button>' : ''}
       <button class="btn btn-primary" ${ready ? '' : 'disabled'} onclick="ImportEval.analyze()">분석하기</button>`);
  }
  async function pick(role, input) {
    const file = input.files && input.files[0]; if (!file) return;
    IS.error = ''; IS.result = null;
    try { IS.files[role] = { name: file.name, text: await readFile(file) }; }
    catch (e) { IS.files[role] = { name: file.name, text: '', error: e.message }; }
    renderUpload();
  }

  async function analyze() {
    if (!getAiKey()) { showToast('먼저 설정 탭에서 AI API 키를 저장해 주세요.'); return; }
    const list = ['sheet', 'rubric'].filter(r => IS.files[r] && IS.files[r].text).map(r => ({ role: IS.files.sheet && IS.files.rubric && IS.files.sheet.text && IS.files.rubric.text ? r : 'auto', name: IS.files[r].name, text: IS.files[r].text }));
    if (!list.length) return;
    const total = list.reduce((a, f) => a + f.text.length, 0);
    IS.error = '';
    showModal(`<h2>파일로 평가 등록</h2><div class="pp-busy"><span class="spinner"></span><p><strong>문항과 채점 기준을 정리하고 있습니다…</strong></p><p class="helper">30초~2분쯤 걸릴 수 있습니다. 창을 닫지 말고 기다려 주세요.</p></div>`);
    const r = await callGeminiJSON(IC.buildImportPrompt(list), { maxTokens: 24000 });
    if (!r.success) { IS.error = r.message; return renderUpload(); }
    const p = IC.normalizeImport(r.data);
    if (!p.questions.length) { IS.error = '문항을 찾지 못했습니다. 평가지 파일이 맞는지 확인해 주세요.'; return renderUpload(); }
    if (total > IC.MAX_CHARS) p.warnings.unshift('파일이 길어 앞부분 ' + IC.MAX_CHARS.toLocaleString() + '자만 분석했습니다. 뒤쪽 문항이 빠졌는지 확인해 주세요.');
    if (!p.grade) { const m = (p.title + ' ' + list.map(f => f.text.slice(0, 300)).join(' ')).match(/([1-6])\s*학년/); if (m) p.grade = Number(m[1]); }
    IS.result = p; renderReview();
  }

  const ta = (path, val, rows) => `<textarea data-p="${path}" rows="${rows || 2}" oninput="ImportEval.edit(this)" onchange="ImportEval.recheck()">${esc(val == null ? '' : val)}</textarea>`;
  const num = (path, val) => `<input type="text" inputmode="numeric" data-p="${path}" value="${Number.isFinite(val) ? val : ''}" onchange="ImportEval.edit(this);ImportEval.recheck()">`;
  function checkHtml() {
    const p = IS.result, v = IC.validateImport(p), li = (a, c) => a.map(x => `<li class="${c}">${esc(x)}</li>`).join('');
    return `<div class="pp-check"><h3>점검 결과 <span class="helper">— 문항 ${p.questions.length}개 · 총 ${IC.totalPoints(p)}점</span></h3>
      ${v.issues.length ? `<p><b>고쳐야 저장할 수 있는 점 ${v.issues.length}개</b></p><ul>${li(v.issues, 'bad')}</ul>` : '<p class="ok">✔ 형식 점검 통과 (발문, 채점 요소, 수준별 기준과 점수, 배점 합계)</p>'}
      ${v.warn.length ? `<p><b>확인해 볼 점</b></p><ul>${li(v.warn, 'warn')}</ul>` : ''}
      ${p.warnings.length ? `<p><b>AI가 남긴 메모</b></p><ul>${li(p.warnings, 'warn')}</ul>` : ''}</div>`;
  }
  function renderReview() {
    IS.step = 'review';
    const p = IS.result;
    frame('확인하고 고치기', `
      <div class="info-box">AI가 파일에서 옮겨 정리한 내용입니다. <b>점수와 판정 기준이 원본과 같은지</b> 꼭 확인해 주세요. 칸을 눌러 바로 고칠 수 있습니다.</div>
      <div class="pp-edit">
        <label>평가 이름</label>${ta('title', p.title, 1)}
        <div class="pp-row"><div class="form-row"><label>교과</label>${ta('subject', p.subject, 1)}</div>
          <div class="form-row"><label>학년</label><select data-p="grade" onchange="ImportEval.edit(this);ImportEval.recheck()"><option value="0">고르기</option>${[1, 2, 3, 4, 5, 6].map(g => `<option value="${g}" ${g === p.grade ? 'selected' : ''}>${g}학년</option>`).join('')}</select></div>
          <div class="form-row" style="flex:3"><label>단원</label>${ta('unit', p.unit, 1)}</div></div>
        ${p.questions.map((q, i) => `<div class="pp-q"><h3>${esc(q.label)}번 <span class="helper">${esc(q.eval_element)}</span></h3>
          ${q.standards.length ? `<p class="helper">${q.standards.map(esc).join('<br>')}</p>` : ''}
          <div class="pp-row"><div class="form-row"><label>배점</label>${num(`questions.${i}.points`, q.points)}</div>
            <div class="form-row"><label>문제지 쪽</label>${num(`questions.${i}.page`, q.page)}</div>
            <div style="flex:3;align-self:center" class="helper">채점 기준 만점 합: <b id="im-max-${i}">${IC.maxScore(q)}</b>점 · 문제지 쪽은 학생 답안 스캔에서 이 문항이 있는 쪽 번호입니다.</div></div>
          <label>제시 자료</label>${ta(`questions.${i}.material`, q.material, Math.min(10, Math.max(3, q.material.split('\n').length)))}
          <label>발문</label>${ta(`questions.${i}.prompt`, q.prompt, 2)}
          <label>조건 (한 줄에 하나, 없으면 비워 둠)</label>${ta(`questions.${i}.conditions`, q.conditions.join('\n'), Math.max(1, q.conditions.length))}
          <label>답란 형태</label>${ta(`questions.${i}.answer_format`, q.answer_format, 1)}
          <label>예시 답안</label>${ta(`questions.${i}.model_answer`, q.model_answer, 4)}
          ${q.criteria.length ? q.criteria.map((c, k) => `<div class="pp-rub"><label>채점 요소 ${k + 1}</label>${ta(`questions.${i}.criteria.${k}.name`, c.name, 1)}
            <table><tr><th>수준</th><th>점수</th><th>판정 기준</th><th>피드백</th></tr>
            ${c.levels.map((l, j) => `<tr><td class="im-lv">${ta(`questions.${i}.criteria.${k}.levels.${j}.level`, l.level, 1)}</td><td class="im-sc">${num(`questions.${i}.criteria.${k}.levels.${j}.score`, l.score)}</td><td>${ta(`questions.${i}.criteria.${k}.levels.${j}.criterion`, l.criterion, 3)}</td><td>${ta(`questions.${i}.criteria.${k}.levels.${j}.feedback`, l.feedback, 3)}</td></tr>`).join('')}</table></div>`).join('')
            : '<div class="info-box warn">이 문항의 채점 기준을 파일에서 찾지 못했습니다. <button class="btn btn-secondary btn-small" onclick="ImportEval.addCriterion(' + i + ')">상·중·하 채점 요소 추가</button></div>'}
          ${q.notes.length ? `<p class="helper"><b>채점 유의</b> ${q.notes.map(esc).join(' / ')}</p>` : ''}</div>`).join('')}
      </div>
      <div id="im-check">${checkHtml()}</div>`,
      `<button class="btn btn-ghost" onclick="ImportEval.show('upload')">← 파일 다시 고르기</button>
       <button class="btn btn-secondary" onclick="ImportEval.analyze()">다시 분석</button>
       <button class="btn btn-primary" id="im-save" onclick="ImportEval.save()">이 평가로 저장</button>`);
  }
  function edit(el) {
    const keys = el.dataset.p.split('.'); let o = IS.result;
    keys.slice(0, -1).forEach(k => { o = o[k]; });
    const last = keys[keys.length - 1];
    if (last === 'conditions') o[last] = el.value.split('\n').map(s => s.trim()).filter(Boolean);
    else if (last === 'grade') o[last] = Number(el.value) || 0;
    else if (last === 'points' || last === 'page') { o[last] = Math.max(0, parseInt(el.value, 10) || 0); el.value = o[last] || ''; }
    else if (last === 'score') { const v = el.value.trim() === '' ? NaN : Number(el.value); o[last] = v; }
    else o[last] = el.value.trim();
    if (last === 'score') { const box = $('im-max-' + keys[1]); if (box) box.textContent = IC.maxScore(IS.result.questions[keys[1]]); }
  }
  function recheck() { const box = $('im-check'); if (box && IS.result) box.innerHTML = checkHtml(); }
  function addCriterion(i) {
    const q = IS.result.questions[i], P = q.points || 0;
    q.criteria.push({ name: q.eval_element || '채점 요소', levels: [['상', P], ['중', Math.round(P * 2 / 3)], ['하', Math.round(P / 3)]].map(x => ({ level: x[0], score: x[1], criterion: '', feedback: '' })) });
    renderReview();
  }
  async function save() {
    if (!state.sheetId) { showToast('먼저 Google 로그인과 시트 연결을 해 주세요.'); return; }
    const v = IC.validateImport(IS.result);
    if (v.issues.length) { recheck(); showToast('점검 결과의 "고쳐야 저장할 수 있는 점"을 먼저 고쳐 주세요.'); $('im-check').scrollIntoView({ block: 'center' }); return; }
    const conv = IC.toEvaluation(IS.result), btn = $('im-save');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>저장 중...';
    try {
      const id = await createEvaluation(conv.data), failed = [];
      for (const r of conv.rubrics) { try { await saveRubricForQuestion(id, r.number, r.rubric); } catch (e) { failed.push(conv.data.questions[r.number - 1].label + '번'); } }
      closeModal();
      showToast(failed.length ? '평가는 저장했지만 ' + failed.join(', ') + ' 채점 기준은 저장하지 못했습니다. 채점 기준 탭에서 확인해 주세요.' : '평가·문항·채점 기준을 저장했습니다. 채점 기준 탭에서 다시 볼 수 있습니다.');
      IS.result = null; IS.files = { sheet: null, rubric: null }; IS.step = 'upload';
      await loadEvaluations();
    } catch (e) { btn.disabled = false; btn.textContent = '이 평가로 저장'; showToast('저장 실패: ' + e.message); }
  }
  function show(step) { IS.error = ''; if (step === 'review' && IS.result) renderReview(); else renderUpload(); }

  window.ImportEval = { open() { show(IS.result ? 'review' : 'upload'); }, show, pick, analyze, edit, recheck, addCriterion, save,
    clear(role) { IS.files[role] = null; IS.result = null; renderUpload(); }, _state: IS };
})();
