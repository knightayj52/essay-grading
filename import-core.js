/*
  © 2026 영쌤클래스 · 교육용으로 제작 · 무단 복제·재배포 금지
  만들어 둔 평가지·루브릭 파일로 평가 등록 — 핵심 로직 (화면 없이 테스트 가능)
  한글(HWPX) 파일을 브라우저에서 직접 읽어 글과 표로 바꾸고, AI가 문항·채점 기준으로 정리한 결과를 점검·변환한다.
*/
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.ImportCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- ZIP 읽기 (HWPX는 ZIP 안에 XML이 든 형식) ---------- */
  async function inflateRaw(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function unzip(buffer, want) {
    const b = new Uint8Array(buffer), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 70000); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw Error('한글(HWPX) 파일 형식이 아닙니다.');
    const count = v.getUint16(eocd + 10, true); let p = v.getUint32(eocd + 16, true);
    const files = {}, dec = new TextDecoder('utf-8');
    for (let i = 0; i < count && p + 46 <= b.length; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nlen = v.getUint16(p + 28, true), elen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
      const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
      if (want(name)) {
        const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), data = b.subarray(start, start + csize);
        files[name] = method === 0 ? data : method === 8 ? await inflateRaw(data) : null;
        if (!files[name]) throw Error('이 파일의 압축 방식은 읽을 수 없습니다.');
      }
      p += 46 + nlen + elen + clen;
    }
    return files;
  }

  /* ---------- HWPX 본문(section XML) → 글과 표 ---------- */
  const SKIP = new Set(['secPr', 'header', 'footer', 'footNote', 'endNote', 'linesegarray', 'parameterset', 'pageNum', 'autoNum', 'newNum', 'fieldBegin', 'fieldEnd', 'bookmark']);
  const kids = n => Array.from(n.children || []);
  function textOfT(t) {
    let s = '';
    for (const n of Array.from(t.childNodes)) {
      if (n.nodeType === 3) s += n.nodeValue;
      else if (n.localName === 'lineBreak') s += '\n';
      else if (/tab|Space/.test(n.localName || '')) s += ' ';
      else s += n.textContent || '';
    }
    return s;
  }
  function para(p, out) {
    let buf = '';
    const flush = () => { const t = buf.replace(/[ \t]+/g, ' ').trim(); if (t) out.push(t); buf = ''; };
    const walk = node => {
      for (const c of kids(node)) {
        const n = c.localName;
        if (SKIP.has(n)) continue;
        if (n === 't') buf += textOfT(c);
        else if (n === 'tbl') { flush(); out.push(tableText(c)); }
        else if (n === 'pic') buf += ' [그림] ';
        else if (n === 'script') buf += ' [수식: ' + (c.textContent || '').trim() + '] ';
        else if (n === 'p') { flush(); para(c, out); }           // 글상자 안 문단
        else walk(c);
      }
    };
    walk(p); flush();
  }
  function blocks(node, out) {
    for (const c of kids(node)) {
      const n = c.localName;
      if (SKIP.has(n)) continue;
      if (n === 'p') para(c, out); else if (n === 'tbl') out.push(tableText(c)); else blocks(c, out);
    }
    return out;
  }
  // 표: 세로로 합친 칸은 아래 행에도 같은 글을 되풀이해, 한 행만 읽어도 뜻이 통하게 한다
  function tableText(tbl) {
    const grid = [];
    const put = (r, c, val) => { (grid[r] = grid[r] || [])[c] = val; };
    kids(tbl).filter(x => x.localName === 'tr').forEach((tr, ri) => {
      let ci = 0;
      kids(tr).filter(x => x.localName === 'tc').forEach(tc => {
        const addr = kids(tc).find(x => x.localName === 'cellAddr'), span = kids(tc).find(x => x.localName === 'cellSpan');
        const num = (el, a, d) => { const v = el ? parseInt(el.getAttribute(a), 10) : NaN; return Number.isFinite(v) ? v : d; };
        const r = num(addr, 'rowAddr', ri), c = num(addr, 'colAddr', ci), rs = Math.max(1, num(span, 'rowSpan', 1)), cs = Math.max(1, num(span, 'colSpan', 1));
        const inner = [];
        kids(tc).filter(x => x.localName === 'subList').forEach(s => blocks(s, inner));
        const text = inner.join(' ⏎ ').replace(/\n+/g, ' ⏎ ').replace(/\|/g, '/').trim();
        for (let a = 0; a < rs; a++) for (let k = 0; k < cs; k++) put(r + a, c + k, k === 0 ? text : null);
        ci = c + cs;
      });
    });
    const lines = grid.filter(Boolean).map(row => '| ' + Array.from(row, x => x === undefined ? '' : x).filter(x => x !== null).join(' | ') + ' |');
    return '[표]\n' + lines.join('\n') + '\n[표 끝]';
  }
  function sectionXmlToText(xml, DOMParserCtor) {
    const doc = new DOMParserCtor().parseFromString(xml, 'application/xml');
    if (!doc.documentElement || doc.getElementsByTagName('parsererror').length) throw Error('본문을 읽지 못했습니다. 암호가 걸렸거나 배포용으로 잠긴 문서일 수 있습니다.');
    return blocks(doc.documentElement, []).join('\n');
  }
  async function hwpxToText(buffer, DOMParserCtor) {
    const files = await unzip(buffer, n => /^Contents\/section\d+\.xml$/i.test(n));
    const names = Object.keys(files).sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
    if (!names.length) throw Error('한글(HWPX) 파일에서 본문을 찾지 못했습니다. 옛 형식(.hwp)이라면 한글에서 "다른 이름으로 저장 → HWPX"로 바꿔 주세요.');
    const dec = new TextDecoder('utf-8');
    const text = names.map(n => sectionXmlToText(dec.decode(files[n]), DOMParserCtor)).join('\n').trim();
    if (!text) throw Error('파일에서 글을 찾지 못했습니다. 내용이 그림으로만 들어 있는지 확인해 주세요.');
    return text;
  }

  /* ---------- AI 지시문 ---------- */
  const MAX_CHARS = 60000;
  function buildImportPrompt(files) {
    const P = [];
    P.push(`당신은 한국 초등학교 교사가 이미 만들어 둔 서·논술형 평가지와 채점 기준표(루브릭)를 채점 도구에 등록하도록 돕습니다. 아래 문서의 내용을 **옮겨 정리**하는 일입니다. 새로 만들거나 고치지 않습니다.

## 지킬 것
- 문서에 적힌 문장을 **그대로** 옮깁니다. 요약하거나 다듬지 않습니다. 오타로 보이는 것도 그대로 두고 warnings에 적습니다.
- 문서에 없는 내용을 지어내지 않습니다. 없는 칸은 빈 문자열이나 빈 배열로 둡니다(예: 예시 답안이 없으면 model_answer는 "").
- 점수는 숫자로 적습니다. "상(10)"은 level "상", score 10입니다. 수준 이름은 문서에 적힌 그대로(상/중/하, 매우 잘함/잘함/보통/노력 요함 등) 씁니다.
- 평가지의 문항과 채점 기준표를 **문항 번호와 내용으로 짝지어** 주세요. 채점 기준표가 문항마다 한 장씩이면 순서와 평가 요소, 배점으로 짝을 찾습니다. 짝을 찾지 못한 문항은 criteria를 빈 배열로 두고 warnings에 적습니다.
- 한 문항 안에 물음이 여러 개여도 답란과 배점이 하나면 문항 하나입니다. 소문항마다 배점과 채점 기준이 따로 있으면 소문항 하나를 문항 하나로 나눕니다(label "1-1", "1-2").
- 제시 자료(글, 표, 대화)는 material에 빠짐없이 옮깁니다. 표는 줄바꿈과 | 로 적습니다. 그림은 옮길 수 없으니 "[그림]"이라고 적고 warnings에 알립니다.
- 표에서 "⏎"는 칸 안의 줄바꿈입니다. 세로로 합쳐진 칸은 아래 행에도 같은 글이 되풀이되어 있습니다.
- 채점 기준표에 문항 전체에 대한 수준별 피드백(상/중/하)이 있으면 feedback에, 채점 요소·수준마다 따로 있으면 그 수준의 feedback에 옮깁니다.`);
    let left = MAX_CHARS;
    files.forEach((f, i) => {
      const text = String(f.text || '').slice(0, left); left -= text.length;
      const role = f.role === 'sheet' ? '평가지(문제지)' : f.role === 'rubric' ? '채점 기준표(루브릭)' : '평가지와 채점 기준표';
      P.push(`\n## 문서 ${i + 1}: ${role} — ${f.name || ''}\n"""\n${text}\n"""`);
    });
    P.push(`\n## 출력 (JSON만 출력하세요)
{
  "title": "평가 이름 (문서 제목)",
  "subject": "교과 (예: 사회)",
  "grade": 4,
  "unit": "단원명 (여러 개면 쉼표로)",
  "questions": [
    {
      "label": "문항 번호 (예: 1)",
      "points": 30,
      "standards": ["성취기준 코드와 문장 (채점 기준표에 있으면)"],
      "eval_element": "평가 요소",
      "material": "제시 자료 본문 전체",
      "prompt": "발문 (학생에게 묻는 문장)",
      "conditions": ["조건이 있으면"],
      "answer_format": "답란 형태 (예: 줄 10개, 표 칸)",
      "model_answer": "예시 답안",
      "criteria": [
        {"name": "채점 요소 이름", "levels": [{"level": "상", "score": 15, "criterion": "판정 기준 문장", "feedback": ""}]}
      ],
      "feedback": {"상": "문항 전체 피드백이 있으면", "중": "", "하": ""},
      "notes": ["채점 유의 사항이나 인정 답안이 따로 적혀 있으면"]
    }
  ],
  "warnings": ["교사가 확인해야 할 점 (짝을 못 찾은 문항, 읽기 어려운 부분, 배점 불일치, 오타 의심 등)"]
}`);
    return P.join('\n');
  }

  /* ---------- AI 결과 정리 ---------- */
  const str = x => x == null ? '' : String(x).trim();
  function normalizeImport(d) {
    d = d && typeof d === 'object' ? d : {};
    const g = parseInt(String(d.grade).replace(/[^\d]/g, ''), 10);
    const p = { title: str(d.title), subject: str(d.subject), grade: g >= 1 && g <= 6 ? g : 0, unit: str(d.unit), warnings: (Array.isArray(d.warnings) ? d.warnings : []).map(str).filter(Boolean) };
    p.questions = (Array.isArray(d.questions) ? d.questions : []).filter(q => q && (q.prompt || q.material || (q.criteria || []).length)).map((q, i) => {
      const fb = q.feedback && typeof q.feedback === 'object' ? q.feedback : {};
      return {
        label: str(q.label) || String(i + 1), points: Number(q.points) > 0 ? Number(q.points) : 0, page: Number(q.page) > 0 ? Number(q.page) : i + 1,
        standards: (Array.isArray(q.standards) ? q.standards : []).map(str).filter(Boolean), eval_element: str(q.eval_element),
        material: str(q.material), prompt: str(q.prompt), conditions: (Array.isArray(q.conditions) ? q.conditions : []).map(str).filter(Boolean),
        answer_format: str(q.answer_format), model_answer: str(q.model_answer), notes: (Array.isArray(q.notes) ? q.notes : []).map(str).filter(Boolean),
        criteria: (Array.isArray(q.criteria) ? q.criteria : []).filter(c => c && Array.isArray(c.levels)).map(c => ({
          name: str(c.name), levels: c.levels.filter(Boolean).map(l => ({ level: str(l.level), score: l.score === '' || l.score == null ? NaN : Number(l.score), criterion: str(l.criterion), feedback: str(l.feedback) || str(fb[str(l.level)]) }))
        }))
      };
    });
    return p;
  }
  const maxScore = q => q.criteria.reduce((a, c) => a + Math.max(0, ...c.levels.map(l => Number.isFinite(l.score) ? l.score : 0)), 0);
  function totalPoints(p) { return p.questions.reduce((a, q) => a + (q.points || maxScore(q)), 0); }
  function validateImport(p) {
    const issues = [], warn = [];
    if (!p || !p.questions || !p.questions.length) return { issues: ['문항을 찾지 못했습니다. 파일이 평가지가 맞는지 확인해 주세요.'], warn };
    if (!p.title) warn.push('평가 이름이 비어 있습니다');
    if (!p.subject) issues.push('교과가 비어 있습니다');
    if (!p.grade) issues.push('학년을 골라 주세요');
    const counts = new Set(), labels = new Set();
    p.questions.forEach(q => {
      const tag = '[' + q.label + '번] ';
      if (labels.has(q.label)) issues.push(tag + '문항 번호가 겹칩니다'); labels.add(q.label);
      if (!q.prompt) issues.push(tag + '발문이 비어 있습니다');
      if (!q.material) warn.push(tag + '제시 자료가 없습니다. 그림 자료였다면 채점에 필요한 내용을 글로 적어 주세요');
      if (!q.model_answer) warn.push(tag + '예시 답안이 없습니다');
      if (!q.criteria.length) { issues.push(tag + '채점 기준을 찾지 못했습니다. 직접 입력하거나 루브릭 파일을 함께 올려 다시 분석해 주세요'); return; }
      const names = new Set();
      q.criteria.forEach((c, k) => {
        const ct = tag + (c.name || '채점 요소 ' + (k + 1)) + ': ';
        if (!c.name) issues.push(ct + '채점 요소 이름이 없습니다');
        if (names.has(c.name)) issues.push(ct + '같은 이름의 채점 요소가 또 있습니다'); names.add(c.name);
        if (c.levels.length < 2) issues.push(ct + '수준이 ' + c.levels.length + '개뿐입니다');
        counts.add(c.levels.length);
        const lv = new Set();
        c.levels.forEach(l => {
          if (!l.level) issues.push(ct + '수준 이름이 비어 있습니다'); else if (lv.has(l.level)) issues.push(ct + '수준 "' + l.level + '"이 두 번 나옵니다'); lv.add(l.level);
          if (!l.criterion) issues.push(ct + (l.level || '?') + ' 수준의 판정 기준이 비어 있습니다');
          if (!Number.isFinite(l.score) || l.score < 0) issues.push(ct + (l.level || '?') + ' 수준의 점수가 없습니다');
        });
        const sc = c.levels.map(l => l.score);
        if (sc.every(Number.isFinite) && sc.some((s, i) => i && s >= sc[i - 1])) warn.push(ct + '점수가 높은 수준부터 차례로 낮아지지 않습니다 (' + sc.join(' → ') + ')');
      });
      const m = maxScore(q);
      if (q.points && m !== q.points) issues.push(tag + `배점은 ${q.points}점인데 채점 기준의 만점 합은 ${m}점입니다`);
      if (!q.points) warn.push(tag + `문제지에서 배점을 찾지 못해 채점 기준의 만점 합(${m}점)을 배점으로 씁니다`);
    });
    if (counts.size > 1) warn.push('채점 요소마다 수준 개수가 다릅니다 (' + [...counts].sort().join(', ') + '단계)');
    return { issues, warn };
  }

  /* ---------- 앱의 평가·문항·루브릭 구조로 ---------- */
  function toEvaluation(p) {
    const questions = p.questions.map((q, i) => ({
      number: i + 1, group: i + 1, sub: 0, label: q.label,
      content: [q.prompt, q.conditions.length ? '<조건>\n' + q.conditions.map(c => '- ' + c).join('\n') : '', q.material ? '[제시 자료]\n' + q.material : ''].filter(Boolean).join('\n\n'),
      modelAnswer: [q.model_answer, q.notes.length ? '[채점 유의] ' + q.notes.join(' / ') : ''].filter(Boolean).join('\n'),
      keyElements: q.criteria.map(c => c.name).join(', '), page: Number(q.page) || 1, hint: q.answer_format
    }));
    const rubrics = p.questions.map((q, i) => ({ number: i + 1, rubric: q.criteria.map((c, k) => ({ number: k + 1, name: c.name, scales: c.levels.map(l => ({ level: l.level, score: l.score, criterion: l.criterion, feedback: l.feedback })) })) }));
    const levels = Math.max(0, ...p.questions.flatMap(q => q.criteria.map(c => c.levels.length)));
    const stds = [...new Set(p.questions.flatMap(q => q.standards.map(s => (s.match(/\[[^\]]+\]/) || [''])[0])).filter(Boolean))];
    const data = { subject: p.subject, grade: p.grade, unit: p.unit || stds.join(' '), name: p.title || p.subject + ' 서·논술형 평가', scaleType: levels >= 4 ? '4단계' : '3단계', useAI: true, evalType: '다중문항',
      questions, questionCount: questions.length, pagesPerStudent: Math.max(1, ...questions.map(q => q.page)), gradingMethod: '총점비율', question: '' };
    return { data, rubrics };
  }

  return { unzip, sectionXmlToText, hwpxToText, buildImportPrompt, normalizeImport, validateImport, toEvaluation, maxScore, totalPoints, MAX_CHARS };
});
