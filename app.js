(function(){
/* ---------- 목록 정의 ---------- */
const OPT = {
  channel:['전화','카카오톡','문자','방문','기타'],
  process:['설비','욕실','주방','목공','타일','마루','도장','도배','필름','전기·조명','창호','가구','기타'],
  cause:['확인 중','시공 하자','자재 불량','고객 사용 부주의','노후·자연 마모','건물·공용 설비','기타'],
  charge:['확인 중','무상','유상','일부 유상'],
  costBearer:['회사','고객','담당자 예치금','협력업체','분담'],
  satisfaction:['매우 만족','만족','보통','불만'],
  ownerStatus:['재직','휴직','퇴사'],
  stage:null // 아래 STAGES + 보류
};
const STAGES = ['접수','고객 연락','일정 확정','처리 완료','종결'];
const HOLD = '보류';
OPT.stage = [...STAGES, HOLD];
const GROUPS = [['재직','재직자 현장'],['휴직','휴직자 현장'],['퇴사','퇴사자 현장']];
const COSTS = [['parts','부품비'],['trip','출장비'],['labor','공임 / 시공비'],['etc','기타']];

/* ---------- 작성 항목 ---------- */
const SECTIONS = [
  {no:'1', title:'접수', fields:[
    ['no','접수번호','text',{ph:'비워 두면 자동 부여 (AS-2026-001)'}],
    ['receivedAt','접수일','date'],
    ['channel','접수 경로','multi'],
    ['round','회차','number',{ph:'같은 현장의 몇 번째 AS인지'}]
  ]},
  {no:'2', title:'고객 · 현장', fields:[
    ['customer','고객명','text'],
    ['phone','고객 연락처','tel',{ph:'010-0000-0000'}],
    ['address','현장 주소','text',{wide:true,ph:'도로명 주소 정확히 기입'}],
    ['finishedAt','준공일 (마감일)','date'],
    ['builtYear','시공 연도','number',{ph:'준공일을 모르면 연도만 (예: 2024)'}]
  ]},
  {no:'3', title:'마감보고서 첨부', attach:true, guide:'이 현장의 마감보고서(엑셀)를 첨부해 주세요. 담당자가 이 파일을 보고 진행합니다. PDF·사진도 올릴 수 있습니다.', fields:[]},
  {no:'4', title:'현장 담당자 · 처리 담당', owner:true, guide:'현장 담당자는 마감보고서의 담당 디자이너입니다. 재직·휴직·퇴사 구분은 업무지원포털 직원 명단에서 자동으로 정해집니다.', fields:[]},
  {no:'5', title:'문제 내용', media:true, fields:[
    ['process','공정','multi',{wide:true}],
    ['symptom','문제 내용','textarea',{ph:'예: 세면대와 배수 부위가 분리되어 물이 배수관으로 내려가지 못하고 외부로 샘'}],
    ['note','비고','textarea',{ph:'예: 24년 공사 건으로 AS 비용 발생 가능성 사전 안내 완료'}],
    ['costNotice','비용 안내','check',{text:'부품비·출장비 발생 가능성을 고객에게 미리 안내함'}]
  ]},
  {no:'6', title:'처리', fields:[
    ['stage','진행 단계','select',{wide:true}],
    ['contactedAt','첫 고객 연락일','date'],
    ['visitAt','방문 일정','datetime'],
    ['vendor','처리 업체 / 기사','vendors',{wide:true}],
    ['cause','원인','multi',{wide:true}],
    ['charge','비용 구분','select',{wide:true}]
  ]},
  {no:'7', title:'비용', costs:true, guide:'합계는 자동 계산됩니다.', fields:[
    ['costBearer','비용 부담','multi',{wide:true}],
    ['customerCharge','고객 청구액 (원)','money']
  ]},
  {no:'8', title:'완료 · 고객 피드백', fields:[
    ['doneAt','처리 완료일','date'],
    ['satisfaction','고객 만족도','select'],
    ['result','처리 결과','textarea'],
    ['feedback','고객 피드백','textarea']
  ]}
];

/* ---------- 상태 ---------- */
const S = {
  view:'list', id:null, crewEmails:new Set(), tickets:[], loaded:false, supports:[], supOffline:false,
  f:{group:'전체', stage:'진행 중', q:'', mine:false, alert:'', owner:''},
  me:{isAdmin:false, name:''}, members:[], staff:false,
  session:null, authReady:false, email:null, uid:null, offline:false,
  photoUrls:{}, confirmDel:false, busy:false, usage:null, editLog:null
};
const app = document.getElementById('app');

/* ---------- 유틸 ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const won = n => (n===''||n==null||isNaN(n)) ? '' : Number(n).toLocaleString('ko-KR');
const parseNum = v => { const n = Number(String(v??'').replace(/[^\d.-]/g,'')); return isFinite(n)&&String(v??'').trim()!=='' ? n : ''; };
const pad = n => String(n).padStart(2,'0');
const dstr = d => d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const todayStr = () => dstr(new Date());
const addYears = (s,n) => { const [y,m,d] = String(s).split('-'); return `${(+y)+n}-${m}-${d}`; };
const days = (a,b) => { const x = new Date(a+'T00:00:00'), y = new Date((b||todayStr())+'T00:00:00'); const n = Math.round((y-x)/86400000); return isNaN(n)?'':n; };
const costTotal = t => COSTS.reduce((a,[k]) => a + (Number(t?.costs?.[k]?.amt)||0), 0);
const fmtDT = s => s ? String(s).replace('T',' ') : '';
const shortDT = iso => { const d = new Date(iso); return isNaN(d) ? '' : `${pad(d.getMonth()+1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function toast(msg){ const t=document.getElementById('toast'); t.textContent=msg; t.hidden=false; clearTimeout(toast._t); toast._t=setTimeout(()=>t.hidden=true,2600); }
const siteKey = a => String(a||'').replace(/\s+/g,'').replace(/[,.]/g,'');

/* ---------- 판정 ---------- */
const normStatus = s => { s = String(s||''); return s.includes('퇴사') ? '퇴사' : s.includes('휴직') ? '휴직' : s.trim()==='재직' ? '재직' : ''; };
const member = email => email ? S.members.find(x=>x.email===String(email).toLowerCase()) : null;
const nameOf = email => member(email)?.name || String(email||'').split('@')[0];
function ownerOf(t){
  const m = member(t.ownerEmail);
  if(m) return {name:m.name, status:normStatus(m.status), dept:m.dept, email:m.email};
  return {name:t.ownerName||'', status:normStatus(t.ownerStatus), dept:'', email:null};
}
const groupOf = t => ownerOf(t).status || '미확인';
const groupLabel = g => (GROUPS.find(x=>x[0]===g)||[,'담당자 미확인'])[1];
/** 휴직·퇴사자 현장은 현장팀이 맡는다 (2026-10-14 대표 지시). 사람이 바뀌면 이름만 고친다. */
const FIELD_TEAM = ['김응수','박명철'];
const TEAM = 'team:field';   // 예전 기록: 현장팀 두 분 공동 담당
/** 현장팀 한 사람의 처리 담당 값. 직원 명단에 있으면 이메일, 없으면 'name:이름'. */
const fieldValue = name => { const m = S.members.find(x=>x.name===name && normStatus(x.status)==='재직'); return m ? m.email : 'name:'+name; };
const fieldTeam = () => FIELD_TEAM.map(fieldValue).filter(v=>!v.startsWith('name:'));
/** 처리 담당 (이메일 목록). 지정했으면 그 사람, 아니면 재직자 현장은 담당자 본인.
    휴직·퇴사자 현장은 접수할 때 현장팀 중 한 명을 지정한다. */
function handlersOf(t){
  const h = t.handlerEmail;
  if(h===TEAM) return fieldTeam();
  if(h && h.startsWith('name:')){ const v = fieldValue(h.slice(5)); return v.startsWith('name:') ? [] : [v]; }
  if(h) return [h];
  const o = ownerOf(t);
  return o.status==='재직' && o.email ? [o.email] : [];
}
/** 처리 담당 표시용 이름. 명단에서 못 찾은 현장팀은 이름으로 보여 준다. */
function handlerLabel(t){
  const h = t.handlerEmail;
  if(h===TEAM) return '현장팀 ' + FIELD_TEAM.join('·');
  if(h && h.startsWith('name:')) return h.slice(5);
  const list = handlersOf(t); return list.length ? list.map(nameOf).join('·') : '';
}
/** 진행 중 건수가 적은 현장팀 사람 (같으면 앞사람). 휴직·퇴사자 현장 접수 때 자동으로 고른다. */
function lighterField(selfId){
  const load = name => S.tickets.filter(x=>x._id!==selfId && isOpen(x) && handlerLabel(x)===name).length;
  return FIELD_TEAM.map(n=>[n, load(n)]).sort((a,b)=>a[1]-b[1])[0];
}
const isMine = t => handlersOf(t).includes(S.email);
const stageIdx = t => STAGES.indexOf(t.stage||'접수');
const isOpen = t => (t.stage||'접수')!=='종결';
function warranty(t){
  const ref = t.receivedAt || todayStr();
  if(t.finishedAt) return ref <= addYears(t.finishedAt,1) ? {k:'in', label:'보증 1년 이내', cls:'info'} : {k:'out', label:'보증 기간 경과', cls:'info'};
  if(t.builtYear){
    const gap = (+ref.slice(0,4)) - (+t.builtYear);
    if(gap>=2) return {k:'out', label:'보증 기간 경과', cls:'info'};
    if(gap<=0) return {k:'in', label:'보증 1년 이내', cls:'info'};
  }
  return {k:'unk', label:'준공일 확인 필요', cls:'info'};
}
/** 퇴사 후 1년 안에 생긴 AS 는 예치금에서 비용을 뺀다 (포털 FAQ '예치금'). */
function deposit(t){
  if(groupOf(t)!=='퇴사') return null;
  if(!t.resignedAt) return {k:'unk', label:'퇴사일 확인 필요', cls:'info'};
  return (t.receivedAt||todayStr()) <= addYears(t.resignedAt,1) ? {k:'yes', label:'예치금 차감 대상', cls:'hot'} : {k:'no', label:'예치금 기간 경과', cls:'info'};
}
function uncontacted(t){
  if((t.stage||'접수')!=='접수' || !t.receivedAt) return 0;
  const n = days(t.receivedAt); return n>=1 ? n : 0;
}
const needsHandler = t => isOpen(t) && t.stage!==HOLD && !handlerLabel(t);
function elapsed(t){ if(!t.receivedAt) return ''; return days(t.receivedAt, (!isOpen(t)||t.stage==='처리 완료') && t.doneAt ? t.doneAt : todayStr()); }
function nextNo(){
  const y = new Date().getFullYear(), re = new RegExp('^AS-'+y+'-(\\d+)$');
  const max = S.tickets.reduce((m,t)=>{ const r=re.exec(t.no||''); return r?Math.max(m,+r[1]):m; },0);
  return `AS-${y}-${String(max+1).padStart(3,'0')}`;
}
function suggestRound(address, selfId){
  const k = siteKey(address); if(!k) return '';
  return S.tickets.filter(t=>t._id!==selfId && siteKey(t.address)===k).length + 1;
}
function stagePill(t){
  const s = t.stage||'접수';
  return `<span class="pill ${s===HOLD?'st-hold':'st-'+STAGES.indexOf(s)}">${esc(s)}</span>`;
}
function flagsHTML(t, opt={}){
  const out = [];
  const w = warranty(t); if(opt.all || w.k!=='in') out.push(`<span class="flag ${w.cls}">${esc(w.label)}</span>`);
  const d = deposit(t); if(d) out.push(`<span class="flag ${d.cls}">${esc(d.label)}</span>`);
  const dl = delayOf(t); if(dl) out.push(`<span class="flag hot">${esc(dl)}</span>`);
  if(needsHandler(t)) out.push(`<span class="flag hot">처리 담당 지정 필요</span>`);
  if(!(t.files||[]).length) out.push(`<span class="flag">마감보고서 없음</span>`);
  if(opt.all && +t.round>1) out.push(`<span class="flag">${esc(t.round)}차 AS</span>`);
  return out.join('');
}

/* ---------- 카톡 알림 ----------
   접수·지연 알림 문구를 만들어 카톡으로 보낸다. 휴대폰에서는 공유 창에서 카카오톡을 고르고,
   PC 에서는 문구를 복사해 단톡방에 붙여 넣는다. (자동 발송은 카카오 알림톡 계약이 있어야 가능) */
const DELAY_DAYS = 7;
/** 손이 가야 하는 지연: 접수 후 하루 넘게 미연락, 또는 접수 후 7일이 지나도록 처리 완료 전. */
function delayOf(t){
  if(!isOpen(t) || t.stage===HOLD || t.stage==='처리 완료') return '';
  const u = uncontacted(t); if(u) return `고객 미연락 ${u}일째`;
  const e = elapsed(t); return e>=DELAY_DAYS ? `접수 ${e}일째 처리 중` : '';
}
const shortAddr = a => String(a||'').split(/\s+/).slice(0,3).join(' ');
function notifyMsg(t){
  const o = ownerOf(t), g = groupOf(t);
  return [
    '[AS 접수 알림]',
    'AS 접수되었습니다. 현장지원포털에서 확인해 주세요.',
    '',
    `- 고객: ${t.customer||''}${t.address?` (${shortAddr(t.address)})`:''}`,
    `- 현장 담당: ${o.name||'미확인'}${g!=='재직'&&g!=='미확인'?` (${groupLabel(g)})`:''}`,
    `- 처리 담당: ${handlerLabel(t)||'지정 필요'}`,
    t.symptom ? `- 내용: ${t.symptom.length>60?t.symptom.slice(0,60)+'…':t.symptom}` : '',
    '',
    '▶ '+link(t)
  ].filter((l,i,a)=>l!=='' || (a[i-1]!=='' && i>0)).join('\n');
}
function delayMsg(list){
  const d = new Date();
  const lines = [`[AS 지연 알림] ${d.getMonth()+1}/${d.getDate()} 기준 ${list.length}건`, '처리가 늦어지고 있는 AS입니다. 오늘 안에 확인하고 진행 기록을 남겨 주세요.', ''];
  list.forEach(t=>lines.push(`- ${t.customer||'(고객명 없음)'} · ${handlerLabel(t)||'담당 미지정'} · ${delayOf(t)}`));
  lines.push('', '▶ '+location.origin+location.pathname);
  return lines.join('\n');
}
/** 휴대폰이면 공유 창(카카오톡 선택), 아니면 복사. 보냈으면 true. */
async function sendKakao(text){
  if(navigator.share && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)){
    try{ await navigator.share({text}); return true; }catch(e){ if(e?.name==='AbortError') return false; }
  }
  await copy(text, '알림 문구를 복사했습니다. 카톡 단톡방에 붙여 넣어 주세요.');
  return true;
}

/* ---------- 여러 개 고르는 항목 · 업체 여러 곳 (클레임 보고서와 같은 방식) ---------- */
// 예전 기록은 문자열 하나, 새 기록은 배열
const toArr = v => Array.isArray(v) ? v.filter(Boolean) : (v ? [v] : []);
// 고객 신청(care)의 '해당 공간' → 공정. 공정이 비어 있을 때만 채운다 (직원이 고른 값은 그대로).
const PLACE_PROCESS = {'욕실':'욕실','주방':'주방','설비·누수':'설비','도배·벽':'도배','바닥':'마루','타일':'타일','문·창호':'창호','전기·조명':'전기·조명','가구':'가구','기타':'기타'};
const withPlaceProcess = t => {
  if(toArr(t.process).length) return t;
  const m = /^문제 위치: (.+)$/m.exec(t.note||'');
  const p = m ? [...new Set(m[1].split(',').map(x=>PLACE_PROCESS[x.trim()]).filter(Boolean))] : [];
  return p.length ? Object.assign(t, {process:p}) : t;
};
const joinV = v => toArr(v).join(', ');
// 처리 업체: 새 기록은 vendors 배열, 예전 기록은 '업체 / 기사 / 전화' 글자 하나
function vendorsOf(t){
  if(Array.isArray(t.vendors) && t.vendors.length) return t.vendors;
  if(!t.vendor) return [];
  return String(t.vendor).split(/\s*;\s*/).filter(Boolean).map(x=>{ const [name='',worker='',phone=''] = x.split(/\s*\/\s*/); return {name,worker,phone}; });
}
const vendorLine = v => [v.name,v.worker,v.phone].map(x=>String(x||'').trim()).filter(Boolean).join(' / ');
function vendorRowHTML(v={}){
  return `<div class="vendor-row">
    <input type="text" data-v="name" value="${esc(v.name||'')}" placeholder="업체명" aria-label="업체명">
    <input type="text" data-v="worker" value="${esc(v.worker||'')}" placeholder="기사" aria-label="기사">
    <input type="text" data-v="phone" value="${esc(v.phone||'')}" placeholder="전화번호" inputmode="tel" aria-label="전화번호">
    <button type="button" class="btn ghost" data-act="vendor-del" aria-label="이 업체 빼기">×</button>
  </div>`;
}

/* ---------- 진행 기록 도우미 ---------- */
/** 기록 하나를 가리키는 열쇠. 새 기록은 id, 예전 기록은 시각+작성자. */
const logKey = l => l.id || `${l.at}|${l.by||''}|${l.kind||''}|${l.text||''}`;
const newLogId = () => Date.now().toString(36) + Math.random().toString(36).slice(2,6);
/** ISO 시각 ↔ 날짜·시간 입력칸 값 (이 컴퓨터 시간대) */
const localDT = iso => { const d = iso ? new Date(iso) : new Date(); return isNaN(d) ? '' : `${dstr(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fromLocalDT = v => { const d = v ? new Date(v) : new Date(); return isNaN(d) ? new Date().toISOString() : d.toISOString(); };

/* ---------- 링크 복사 ---------- */
const link = t => location.origin + location.pathname + '#' + t._id;
async function copy(text, msg){
  try{ await navigator.clipboard.writeText(text); toast(msg); }
  catch(_){
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position='fixed'; ta.style.opacity='0';
    document.body.appendChild(ta); ta.select();
    try{ document.execCommand('copy'); toast(msg); }catch(e){ toast('복사하지 못했습니다.'); }
    ta.remove();
  }
}
const isVideo = f => /^video\//.test(f?.type||'') || /\.(mp4|mov|m4v|webm|3gp)$/i.test(f?.name||'');
const fileExt = n => (String(n||'').split('.').pop()||'').slice(0,4);
const fileSize = b => !b ? '' : b>=1048576 ? (b/1048576).toFixed(1)+'MB' : Math.max(1,Math.round(b/1024))+'KB';

/* ---------- 화면 전환 ---------- */
/* 업무 고르기: AS / 마감 지원은 서로 다른 화면 묶음이다 (2026-11-26 현장팀 회의). 마지막에 본 쪽을 기억한다. */
const SUP_VIEWS = ['support','ssched','smonth','sdoc','sedit'];
const spaceOf = v => SUP_VIEWS.includes(v) ? 'sup' : v==='me' ? (S.space||'sup') : 'as';
const savedSpace = () => { try{ return localStorage.getItem('hl-space'); }catch(_){ return null; } };
function setSpace(sp){ S.space = sp; try{ localStorage.setItem('hl-space', sp); }catch(_){} }
function go(view,id){
  if(view!=='me') setSpace(spaceOf(view));
  if(!(view==='sdoc' && id===S.id)) S.supNotice = S.supNotice && S.supNotice.id===id ? S.supNotice : null;
  if(view!=='support' && view!=='sdoc') S.supKpi = null;
  S.view=view; S.id=id||null; S.confirmDel=false; S.editLog=null; S.adjOpen=false; S.doneOpen=false; S.ngOpen=false;
  const h = view==='doc' && id ? '#'+id : view==='sdoc' && id ? '#s-'+id : '';
  if(location.hash!==h) history.replaceState(null,'',location.pathname+location.search+h);
  render(); window.scrollTo(0,0);
}
document.querySelectorAll('.tab[data-view]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.view)));
// 로고를 누르면 지금 보는 업무(마감 지원 / AS)의 첫 화면으로 (2026-12-03)
document.getElementById('brand-home').addEventListener('click',()=>{ S.supKpi = null; go((S.space||'sup')==='sup' ? 'support' : 'list'); });
document.getElementById('btn-new').addEventListener('click',()=>go(S.space==='sup'?'sedit':'edit'));
document.querySelectorAll('#space [data-space]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.space==='sup'?'support':'list')));
document.querySelectorAll('#mtab [data-mv]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.mv)));

/* 휴대폰 아래 메뉴 줄: 지금 화면 표시 + 내가 처리할 AS 숫자 */
function renderMtab(){
  const nav = document.getElementById('mtab');
  nav.hidden = !S.session || (S.loaded && !S.staff);
  if(nav.hidden) return;
  const sp = S.space||'sup';
  const cur = S.view==='edit' && !S.id ? 'edit' : (S.view==='doc'||S.view==='edit') ? 'list' : S.view==='sedit' && !S.id ? 'sedit' : (S.view==='sdoc'||S.view==='sedit') ? 'support' : S.view;
  nav.querySelectorAll('[data-mv]').forEach(b=>{ b.setAttribute('aria-current', String(b.dataset.mv===cur)); b.hidden = !!b.dataset.sp && b.dataset.sp!==sp; });
  nav.querySelector('[data-mv="smonth"] .lb').textContent = canSeeLimit() ? '월별 · 한도' : '현장 비용';
  if(S.offline){ document.getElementById('mt-new').hidden = true; document.getElementById('mt-snew').hidden = true; }
  document.getElementById('mt-badge').textContent = S.tickets.filter(t=>isOpen(t) && t.stage!==HOLD && isMine(t)).length || '';
  // 마감 지원: 배정하는 사람은 배정 대기, 현장팀은 오늘 내 현장, 요청한 사람은 확인할 것(미마감·작업 불가)
  const sb_ = supBadge();
  document.getElementById('mt-sbadge').textContent = sb_ || '';
}
function supBadge(){
  const me = S.email, today = todayStr();
  return S.supports.filter(s=>{
    const st = supStage(s);
    if((canAssign() || isCrew()) && st==='배정 대기') return true;
    if(st==='배정 완료' && s.assigneeEmail===me && s.workDate<=today) return true;
    if((s.createdBy===me || toArr(s.contactEmails).includes(me)) && ((st===SUP_NG && !s.ngSeen) || openUnf(s).some(x=>x.sentAt))) return true;
    return false;
  }).length;
}
function render(){
  renderMtab();
  document.getElementById('nav').hidden = !S.session;
  document.getElementById('who').hidden = !S.session;
  if(!S.session){ renderLogin(); return; }
  document.getElementById('space').hidden = !S.session || (S.loaded && !S.staff);
  if(S.loaded && !S.staff){ document.getElementById('nav').hidden = true; document.getElementById('btn-new').hidden = true; renderBlocked(); return; }
  const sp = S.space||'sup';
  document.querySelectorAll('#space [data-space]').forEach(b=>b.setAttribute('aria-pressed', String(b.dataset.space===sp)));
  document.getElementById('sp-as').textContent = S.tickets.filter(t=>isOpen(t) && t.stage!==HOLD && isMine(t)).length || '';
  document.getElementById('sp-sup').textContent = supBadge() || '';
  document.querySelectorAll('.tab[data-view]').forEach(b=>{ b.hidden = b.dataset.sp!==sp; b.setAttribute('aria-current', String(b.dataset.view===S.view || (b.dataset.view==='list' && (S.view==='doc'||S.view==='edit')) || (b.dataset.view==='support' && (S.view==='sdoc'||S.view==='sedit')))); });
  document.querySelector('.tab[data-view="smonth"]').textContent = canSeeLimit() ? '월별 · 한도' : '내 현장 비용';
  const bn = document.getElementById('btn-new');
  bn.hidden = !S.session || S.offline || (sp==='sup' && S.supOffline);
  bn.textContent = sp==='sup' ? '+ 지원 요청' : '+ AS 접수';
  if(S.view==='list') renderList();
  else if(S.view==='doc') renderDoc();
  else if(S.view==='edit') renderEdit();
  else if(S.view==='people') renderPeople();
  else if(S.view==='guide') renderGuide();
  else if(S.view==='me') renderMe();
  else if(S.view==='support') renderSupport();
  else if(S.view==='sedit') renderSupEdit();
  else if(S.view==='sdoc') renderSupDoc();
  else if(S.view==='ssched') renderSupSched();
  else if(S.view==='smonth') canSeeLimit() ? renderSupMonth() : renderSupMyCost();
}

/* ---------- 현황판 ---------- */
function filtered(){
  const q = S.f.q.trim().toLowerCase();
  return S.tickets.filter(t=>{
    if(S.f.group!=='전체' && groupOf(t)!==S.f.group) return false;
    const st = t.stage||'접수';
    if(S.f.stage==='진행 중' && !(isOpen(t) && st!==HOLD)) return false;
    if(S.f.stage!=='진행 중' && S.f.stage!=='전체' && st!==S.f.stage) return false;
    if(S.f.mine && !isMine(t)) return false;
    if(S.f.alert==='delayed' && !delayOf(t)) return false;
    if(S.f.alert==='nohandler' && !needsHandler(t)) return false;
    if(S.f.alert==='deposit' && deposit(t)?.k!=='yes') return false;
    if(S.f.owner && ownerKey(t)!==S.f.owner) return false;
    if(q){
      const o = ownerOf(t), h = handlerLabel(t);
      const hay = [t.no,t.customer,t.phone,t.address,t.symptom,t.vendor,o.name,h].join(' ').toLowerCase();
      if(!hay.includes(q)) return false;
    }
    return true;
  }).sort((a,b)=> String(b.receivedAt||'').localeCompare(String(a.receivedAt||'')) || String(b.no||'').localeCompare(String(a.no||'')));
}
function segHTML(name,vals,cur){
  return `<div class="seg" role="group" aria-label="${esc(name)}">`+vals.map(([v,lab])=>`<button type="button" data-seg="${esc(name)}" data-v="${esc(v)}" aria-pressed="${v===cur}">${lab}</button>`).join('')+`</div>`;
}
/* ---------- 저장 공간 (관리자만) ----------
   Supabase 무료 요금제 한도: 파일 1GB (클레임 사진과 같이 씀), 데이터베이스 500MB. */
const FILE_LIMIT = 1024**3, DB_LIMIT = 500*1024**2, USAGE_WARN = 0.8;
const mb = b => !b ? '0MB' : b>=1024**3 ? (b/1024**3).toFixed(2)+'GB' : (b/1024**2).toFixed(b<10*1024**2?1:0)+'MB';
const pctTxt = p => (p>0 && p<0.01 ? (p*100).toFixed(1) : Math.round(p*100)) + '%';
function usageSum(){
  const u = S.usage; if(!u) return null;
  const by = k => u.find(r=>r.bucket===k) || {files:0, bytes:0};
  const as = by('as-files'), ph = by('claim-photos'), db = by('(database)');
  const fileBytes = u.filter(r=>r.bucket!=='(database)').reduce((a,r)=>a+Number(r.bytes||0),0);
  return {as, ph, db, fileBytes, filePct:fileBytes/FILE_LIMIT, dbPct:Number(db.bytes||0)/DB_LIMIT};
}
function usageWarnHTML(){
  const u = S.me.isAdmin && usageSum(); if(!u) return '';
  const msg = [];
  if(u.filePct>=USAGE_WARN) msg.push(`파일 저장 공간 ${Math.round(u.filePct*100)}% 사용 중 (${mb(u.fileBytes)} / 1GB)`);
  if(u.dbPct>=USAGE_WARN) msg.push(`데이터베이스 ${Math.round(u.dbPct*100)}% 사용 중`);
  return msg.length ? `<div class="alerts"><span class="alert" style="cursor:default">⚠ ${esc(msg.join(' · '))} — 오래된 파일을 정리하거나 Supabase 요금제를 올려야 합니다.</span></div>` : '';
}
function usagePanelHTML(){
  if(!S.me.isAdmin) return '';
  const u = usageSum();
  if(!u) return `<section class="usage"><h2>저장 공간 <span>관리자만 보입니다</span></h2><p class="guide" style="margin:0">${S.usage===false?'사용량을 불러오지 못했습니다. Supabase에 as.sql 의 storage_usage 함수가 있어야 합니다.':'불러오는 중…'}</p></section>`;
  const bar = (pct) => `<div class="ubar"><i style="width:${Math.min(100,Math.max(pct*100, pct>0?1:0)).toFixed(1)}%" class="${pct>=USAGE_WARN?'warn':''}"></i></div>`;
  return `<section class="usage"><h2>저장 공간 <span>관리자만 보입니다 · Supabase 무료 요금제 기준</span></h2>
    <div class="urow"><div class="uhead"><b>파일</b><span>${mb(u.fileBytes)} / 1GB · ${pctTxt(u.filePct)}</span></div>${bar(u.filePct)}
      <p class="guide" style="margin:6px 0 0">AS 마감보고서·사진·영상 ${mb(Number(u.as.bytes||0))} (${Number(u.as.files||0)}개) · 클레임 사진 ${mb(Number(u.ph.bytes||0))} (${Number(u.ph.files||0)}개)</p></div>
    <div class="urow"><div class="uhead"><b>데이터베이스</b><span>${mb(Number(u.db.bytes||0))} / 500MB · ${pctTxt(u.dbPct)}</span></div>${bar(u.dbPct)}</div>
  </section>`;
}
/* ---------- 휴대폰 화면 조각 ---------- */
const PHONE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 3.5h3l1.6 4.4-2.1 1.4a11.5 11.5 0 0 0 5.6 5.6l1.4-2.1 4.4 1.6v3a2 2 0 0 1-2.1 2A16.5 16.5 0 0 1 4.6 5.6a2 2 0 0 1 2-2.1z"/></svg>';
const telOf = p => String(p||'').replace(/[^\d+]/g,'');
const todayLabel = () => { const d=new Date(); return `${d.getMonth()+1}월 ${d.getDate()}일 ${'일월화수목금토'[d.getDay()]}요일`; };
/** 먼저 볼 것: 오늘 방문 → 처리 담당 없음 → 지연(내 AS, 관리자는 전체) → 내 AS 중 아직 고객 연락 전 */
function focusList(){
  const out = [], seen = new Set(), add = (t,why) => { if(!seen.has(t._id)){ seen.add(t._id); out.push([t,why]); } };
  const open = S.tickets.filter(t=>isOpen(t) && t.stage!==HOLD);
  open.filter(t=>String(t.visitAt||'').startsWith(todayStr())).sort((a,b)=>String(a.visitAt).localeCompare(String(b.visitAt)))
    .forEach(t=>add(t,'오늘 방문 '+(String(t.visitAt).split('T')[1]||'').slice(0,5)));
  open.filter(needsHandler).forEach(t=>add(t,'담당 지정'));
  open.filter(t=>(isMine(t) || S.me.isAdmin) && delayOf(t)).forEach(t=>add(t,'지연'));
  open.filter(t=>isMine(t) && (t.stage||'접수')==='접수').forEach(t=>add(t,'고객 연락'));
  return out;
}
function mheadHTML(){
  const fl = focusList();
  return `<div class="only-m mhead"><small>${todayLabel()}${S.me.name?' · '+esc(S.me.name)+'님':''}</small>
      <h2>${fl.length?`먼저 볼 것 <span>${fl.length}건</span>`:'먼저 볼 것이 없습니다'}</h2></div>
    ${fl.length?`<div class="only-m mfocus">${fl.slice(0,5).map(([t,why])=>`<button type="button" data-open="${esc(t._id)}"><span class="why">${esc(why)}</span><span class="txt"><b>${esc(t.customer||'(고객명 미입력)')}</b><small>${esc([t.stage||'접수', joinV(t.process), delayOf(t)||(elapsed(t)===''?'':elapsed(t)===0?'오늘 접수':elapsed(t)+'일째')].filter(Boolean).join(' · '))}</small></span><span class="go" aria-hidden="true">›</span></button>`).join('')}${fl.length>5?`<p class="more">외 ${fl.length-5}건은 아래 목록에서</p>`:''}</div>`:''}`;
}
function mcardHTML(t){
  const st = t.stage||'접수', i = STAGES.indexOf(st), el = elapsed(t), h = handlerLabel(t), tel = telOf(t.phone), dl = delayOf(t);
  const bar = !isOpen(t) || st===HOLD ? 'var(--line-2)' : 'var(--brand)';
  const who = h ? esc(h) : (isOpen(t) && st!==HOLD ? '<span class="need">담당 지정 필요</span>' : '');
  return `<div class="mcard" role="button" tabindex="0" data-open="${esc(t._id)}" style="--bar:${bar}">
    <div class="t"><b>${esc(t.customer||'(고객명 미입력)')}${+t.round>1?` <span class="pill src-cust">${esc(t.round)}차</span>`:''}${t.source==='고객 접수'?' <span class="pill src-cust">고객 신청</span>':''}</b>${tel?`<a class="mcall" href="tel:${esc(tel)}" aria-label="${esc(t.customer||'고객')}에게 전화">${PHONE_SVG}</a>`:''}</div>
    <div class="a">${esc([joinV(t.process), t.address].filter(Boolean).join(' · '))}</div>
    <div class="mtrack" title="진행 단계">${STAGES.map((x,k)=>`<i class="${k<=i?'on':''}"></i>`).join('')}</div>
    <div class="m"><span><b>${esc(st)}</b>${dl?` · <span class="over">${esc(dl)}</span>`:(el===''?'':el===0?' · 오늘 접수':` · ${el}일째`)}</span><span>${who}</span></div>
  </div>`;
}
function renderList(){
  const all = S.tickets, open = all.filter(t=>isOpen(t) && t.stage!==HOLD);
  const card = (g,label) => {
    const inG = g==='전체' ? all : all.filter(t=>groupOf(t)===g);
    const o = inG.filter(t=>isOpen(t) && t.stage!==HOLD);
    const nh = o.filter(needsHandler).length, un = o.filter(t=>delayOf(t)).length;
    const dep = g==='퇴사' ? inG.filter(t=>deposit(t)?.k==='yes' && isOpen(t)).length : 0;
    const warn = nh ? `담당 지정 필요 ${nh}건` : un ? `지연 ${un}건` : dep ? `예치금 차감 대상 ${dep}건` : '';
    return `<button type="button" class="gcard g-${esc(g)}" data-group="${esc(g)}" aria-pressed="${S.f.group===g}">
      <small>${esc(label)}<em>총 ${inG.length}건</em></small>
      <strong>${o.length}<em>건 진행 중</em></strong>
      <span class="warn ${warn?'':'ok'}">${warn?esc(warn):'밀린 건 없음'}</span></button>`;
  };
  const unk = all.filter(t=>groupOf(t)==='미확인').length;
  const delayed = open.filter(t=>delayOf(t)), unC = delayed.length, noH = open.filter(needsHandler).length, depN = all.filter(t=>isOpen(t)&&deposit(t)?.k==='yes').length;
  const cnt = s => all.filter(t=>(t.stage||'접수')===s).length;
  const rows = filtered();
  let body;
  if(!S.loaded) body = `<div class="empty"><h3>AS 목록을 불러오는 중입니다</h3><p>잠시만 기다려 주세요.</p></div>`;
  else if(S.offline && !all.length) body = `<div class="empty"><h3>AS 데이터베이스에 연결하지 못했습니다</h3><p>처음 쓰는 거라면 관리자가 Supabase에 <b>as.sql</b>을 한 번 실행해야 합니다. 이미 했다면 새로고침해 보세요.</p></div>`;
  else if(!all.length) body = `<div class="empty"><h3>아직 접수된 AS가 없습니다</h3><p>AS가 들어오면 현장 정보를 넣고 마감보고서를 첨부해 접수하세요. 담당자가 이 화면에서 진행합니다.</p><button class="btn primary" data-act="new">첫 AS 접수</button></div>`;
  else if(!rows.length) body = `<div class="empty"><h3>조건에 맞는 AS가 없습니다</h3><p>구분·단계 필터를 바꾸거나 검색어를 지워 보세요.</p><button class="btn" data-act="reset">필터 초기화</button></div>`;
  else body = `<div class="tbl-wrap hide-m"><table class="ledger"><thead><tr>
      <th>접수번호</th><th>고객 / 현장</th><th>현장 담당 (구분)</th><th>처리 담당</th><th>공정</th><th>단계</th><th>확인할 것</th><th class="num">경과</th>
    </tr></thead><tbody>`+rows.map(t=>{
      const o = ownerOf(t), g = groupOf(t), h = handlerLabel(t), el = elapsed(t);
      return `<tr data-open="${esc(t._id)}" tabindex="0">
        <td class="mono" data-c="hide">${esc(t.no||'—')}${+t.round>1?`<br><span class="flag">${esc(t.round)}차</span>`:''}</td>
        <td class="cust"><b>${esc(t.customer||'(고객명 미입력)')}${t.source==='고객 접수'?' <span class="pill src-cust">고객 신청</span>':''}</b><span>${esc(t.address||'')}</span></td>
        <td class="who-cell g-${esc(g)}" data-c="hide"><b>${esc(o.name||'—')}</b><span class="gtag">${esc(groupLabel(g))}</span></td>
        <td data-c="hide" style="white-space:nowrap">${h?esc(h):'<span class="flag hot">지정 필요</span>'}</td>
        <td data-c="hide">${esc(joinV(t.process))}</td>
        <td>${stagePill(t)}</td>
        <td data-c="hide"><div class="flags">${flagsHTML(t)}</div></td>
        <td class="num ${delayOf(t)?'over':''}">${el===''?'':el+'일'}</td>
      </tr>`;}).join('')+`</tbody></table></div>`
    + `<div class="mcards">`+rows.map(mcardHTML).join('')+`</div>`;
  const ownerChip = S.f.owner ? `<button class="btn" data-act="clear-owner">담당자: ${esc(S.f.owner.split('|')[1]||'')} ✕</button>` : '';
  app.innerHTML = `
    ${S.f.owner?'':mheadHTML()}
    <h1 class="page ${S.f.owner?'':'hide-m'}">${S.f.owner?`<span class="only-m">${esc(S.f.owner.split('|')[1]||'')}님 현장 AS</span><span class="hide-m">AS 현황판</span>`:'AS 현황판'}</h1>
    <p class="sub">접수된 AS는 현장 담당자의 재직 상태로 자동 구분됩니다. 카드를 누르면 그 구분만 보입니다.${S.offline?' · 저장소에 연결되지 않아 저장되지 않습니다.':''}</p>
    <div class="mtiles" ${S.f.owner?'hidden':''}>
      <button type="button" class="mtile" data-act="m-open" aria-pressed="${S.f.stage==='진행 중'&&!S.f.mine&&!S.f.alert}"><strong>${open.length}</strong><span>진행 중</span></button>
      <button type="button" class="mtile" data-act="mine" aria-pressed="${S.f.mine}"><strong>${all.filter(t=>isOpen(t)&&isMine(t)).length}</strong><span>내 담당</span></button>
      <button type="button" class="mtile ${unC?'hot':''}" data-alert="delayed" aria-pressed="${S.f.alert==='delayed'}"><strong>${unC}</strong><span>지연</span></button>
    </div>
    <div class="only-m" style="margin-bottom:10px" ${S.f.owner?'hidden':''}>${segHTML('group',[['전체','전체 '+all.length],...GROUPS.map(([g,l])=>[g,l.replace(' 현장','')+' '+all.filter(t=>groupOf(t)===g).length])],S.f.group)}</div>
    <div class="groups hide-m">${card('전체','전체')}${GROUPS.map(([g,l])=>card(g,l)).join('')}</div>
    ${usageWarnHTML()}
    ${unk?`<p class="guide" style="margin-top:-8px">현장 담당자가 비어 있거나 명단에서 확인되지 않는 AS가 ${unk}건 있습니다. <button class="linkish" data-group="미확인">보기</button></p>`:''}
    ${(unC||noH||depN)?`<div class="alerts">
      ${noH?`<button class="alert" data-alert="nohandler" aria-pressed="${S.f.alert==='nohandler'}">처리 담당 지정 필요 ${noH}건</button>`:''}
      ${unC?`<button class="alert hide-m" data-alert="delayed" aria-pressed="${S.f.alert==='delayed'}">지연 ${unC}건 (미연락·${DELAY_DAYS}일 경과)</button><button class="btn primary" data-act="remind">지연 알림 카톡 보내기</button>`:''}
      ${depN?`<button class="alert" data-alert="deposit" aria-pressed="${S.f.alert==='deposit'}">예치금 차감 대상 ${depN}건</button>`:''}
    </div>`:''}
    <div class="filters">
      <span><span class="flabel">단계</span>${segHTML('stage',[['진행 중',`진행 중 ${open.length}`],...OPT.stage.map(s=>[s,`${s} ${cnt(s)}`]),['전체','전체']],S.f.stage)}</span>
      <button type="button" class="btn hide-m ${S.f.mine?'primary':''}" data-act="mine" aria-pressed="${S.f.mine}">내가 처리할 AS ${all.filter(t=>isOpen(t)&&isMine(t)).length}건</button>
      ${ownerChip}
      <input class="search" id="f-q" type="search" placeholder="고객명, 주소, 연락처, 담당자 검색" value="${esc(S.f.q)}">
      ${all.length?'<button class="btn ghost hide-m" data-act="csv">CSV 내보내기</button>':''}
    </div>
    ${body}
    <div class="hide-m">${usagePanelHTML()}</div>`;
  app.querySelectorAll('[data-seg]').forEach(b=>b.addEventListener('click',()=>{ S.f[b.dataset.seg]=b.dataset.v; renderList(); }));
  app.querySelectorAll('[data-group]').forEach(b=>b.addEventListener('click',()=>{ const g=b.dataset.group; S.f.group = (S.f.group===g && g!=='전체') ? '전체' : g; renderList(); }));
  app.querySelectorAll('[data-alert]').forEach(b=>b.addEventListener('click',()=>{ const a=b.dataset.alert; S.f.alert = S.f.alert===a ? '' : a; if(S.f.alert) S.f.stage='전체'; renderList(); }));
  const q = app.querySelector('#f-q');
  q.addEventListener('input',e=>{ S.f.q=e.target.value; clearTimeout(q._t); q._t=setTimeout(()=>{ renderList(); const n=app.querySelector('#f-q'); n.focus(); n.setSelectionRange(n.value.length,n.value.length); },250); });
  app.querySelectorAll('[data-open]').forEach(tr=>{
    tr.addEventListener('click',()=>go('doc',tr.dataset.open));
    tr.addEventListener('keydown',e=>{ if(e.key==='Enter') go('doc',tr.dataset.open); });
  });
  app.querySelector('[data-act="new"]')?.addEventListener('click',()=>go('edit'));
  app.querySelector('[data-act="reset"]')?.addEventListener('click',()=>{ S.f={group:'전체',stage:'전체',q:'',mine:false,alert:'',owner:''}; renderList(); });
  app.querySelectorAll('[data-act="mine"]').forEach(b=>b.addEventListener('click',()=>{ S.f.mine=!S.f.mine; renderList(); }));
  app.querySelector('[data-act="m-open"]')?.addEventListener('click',()=>{ S.f.stage='진행 중'; S.f.mine=false; S.f.alert=''; renderList(); });
  app.querySelectorAll('.mcall').forEach(a=>a.addEventListener('click',e=>e.stopPropagation()));
  app.querySelector('[data-act="remind"]')?.addEventListener('click',()=>sendKakao(delayMsg(delayed)));
  app.querySelector('[data-act="clear-owner"]')?.addEventListener('click',()=>{ S.f.owner=''; renderList(); });
  app.querySelector('[data-act="csv"]')?.addEventListener('click',()=>exportCSV(rows));
}

function exportCSV(rows){
  const head = ['No','접수번호','접수일','회차','접수 경로','고객명','연락처','현장 주소','준공일','시공 연도','첨부 파일','현장 담당자','구분','퇴사일','처리 담당','공정','문제 내용','비고','비용 사전 안내','진행 단계','첫 연락일','방문 일정','처리 업체','원인','비용 구분','부품비','출장비','공임','기타','비용 합계','비용 부담','고객 청구액','처리 완료일','고객 만족도','처리 결과','고객 피드백','보증','예치금','경과일'];
  const q = v => { const s=String(v??''); return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s; };
  const lines = [head.join(',')].concat(rows.map((t,i)=>{
    const o = ownerOf(t), h = handlerLabel(t);
    return [i+1,t.no,t.receivedAt,t.round,joinV(t.channel),t.customer,t.phone,t.address,t.finishedAt,t.builtYear,(t.files||[]).map(f=>f.name).join(' / '),o.name,groupLabel(groupOf(t)),t.resignedAt,h,joinV(t.process),t.symptom,t.note,t.costNotice?'안내함':'',t.stage||'접수',t.contactedAt,fmtDT(t.visitAt),vendorsOf(t).map(vendorLine).join('; '),joinV(t.cause),t.charge,
      ...COSTS.map(([k])=>t.costs?.[k]?.amt??''),costTotal(t)||'',joinV(t.costBearer),t.customerCharge,t.doneAt,t.satisfaction,t.result,t.feedback,warranty(t).label,deposit(t)?.label||'',elapsed(t)].map(q).join(',');
  }));
  const blob = new Blob(['﻿'+lines.join('\r\n')], {type:'text/csv;charset=utf-8'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `AS_진행관리_${todayStr()}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href), 1000);
}

/* ---------- AS 기록 보기 ---------- */
const dd = v => (v===''||v==null||v===false) ? `<dd class="blank">—</dd>` : `<dd>${esc(v)}</dd>`;
const kv = (label,v,wide) => `<div class="${wide?'wide':''}"><dt>${esc(label)}</dt>${dd(v)}</div>`;
function renderDoc(){
  const t = S.tickets.find(x=>x._id===S.id);
  if(!t){ app.innerHTML = `<div class="empty" style="margin-top:28px"><h3>AS 기록을 찾을 수 없습니다</h3><p>삭제되었거나 아직 불러오는 중입니다.</p><button class="btn" data-act="back">현황판으로</button></div>`; app.querySelector('[data-act="back"]').onclick=()=>go('list'); return; }
  const canW = !S.offline;
  const canDel = canW && (S.me.isAdmin || (t.createdBy && t.createdBy===S.email));
  const o = ownerOf(t), g = groupOf(t), h = handlerLabel(t), w = warranty(t), dep = deposit(t);
  const si = t.stage===HOLD ? -1 : stageIdx(t);
  const photos = t.photos||[], files = t.files||[], media = t.media||[];
  // 날짜·시간 순(최근이 위). 예전에 자동으로 남던 '카톡 접수 알림 보냄'은 숨긴다
  const log = (t.log||[]).filter(l=>!(l.kind==='note' && /^카톡 접수 알림 보냄/.test(l.text||''))).slice().sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  app.innerHTML = `
    <div class="back"><button class="btn ghost" data-act="back">← 현황판</button></div>
    ${canW && isOpen(t) && !t.notifiedAt ? `<div class="notify">
      <div class="notify-txt"><b>담당자에게 접수 알림을 보내 주세요</b><span>처리 담당: ${esc(h||'지정 필요')} · 휴대폰에서는 카카오톡을 골라 보내고, PC에서는 문구가 복사됩니다.</span></div>
      <pre class="notify-msg">${esc(notifyMsg(t))}</pre>
      <div class="notify-act"><button class="btn primary" data-act="notify">카톡으로 접수 알림 보내기</button><button class="btn ghost" data-act="notify-skip">보내지 않음</button></div>
    </div>` : ''}
    <div class="doc" style="margin-top:12px">
      <div class="as-head">
        <div style="min-width:0">
          <div class="doc-meta" style="margin:0 0 6px"><span class="mono">${esc(t.no||'')}</span>${stagePill(t)}${t.source==='고객 접수'?'<span class="pill src-cust">고객 신청 (카카오톡)</span>':''}<span class="gtag g-${esc(g)}">${esc(groupLabel(g))}</span><div class="flags">${flagsHTML(t,{all:true})}</div></div>
          <h1>${esc(t.customer||'(고객명 미입력)')} 고객 AS</h1>
          <div class="cust-line">${esc(t.address||'')}</div>
        </div>
        <div class="as-actions">
          <button class="btn" data-act="notify" title="처리 담당에게 보낼 접수 알림 문구">카톡 알림${t.notifiedAt?' 다시 보내기':''}</button>
          ${canW?'<button class="btn primary" data-act="edit">수정</button>':''}
        </div>
      </div>
      <div class="steps" role="group" aria-label="진행 단계">
        ${STAGES.map((s,i)=>`<button type="button" class="step ${i<si?'done':''} ${i===si?'cur':''}" data-stage="${esc(s)}" ${canW?'':'disabled'} title="${canW?esc(s)+' 단계로 바꾸기':''}"><i></i><span>${i+1}. ${esc(s)}</span></button>`).join('')}
      </div>
      <div class="step-sub">
        <span>${t.stage===HOLD?'<b>보류 중</b> · ':''}접수 ${esc(t.receivedAt||'')}${t.contactedAt?` · 연락 ${esc(t.contactedAt)}`:''}${t.visitAt?` · 방문 ${esc(fmtDT(t.visitAt))}`:''}${t.doneAt?` · 완료 ${esc(t.doneAt)}`:''}</span>
        ${canW?`<button class="linkish" data-stage="${t.stage===HOLD?'접수':HOLD}" style="font-size:12px">${t.stage===HOLD?'보류 풀기':'보류로 돌리기'}</button>`:''}
      </div>
    </div>
    <div class="cols">
      <article class="doc">
        <section class="sec" style="padding-top:0"><h2><i>1.</i>담당</h2>
          <dl class="kv">
            <div><dt>현장 담당자</dt><dd>${o.name?`${esc(o.name)} <span class="gtag g-${esc(g)}">${esc(o.status||'상태 미확인')}</span>`:'<span class="blank">—</span>'}${o.dept?`<br><span class="guide">${esc(o.dept)}</span>`:''}</dd></div>
            <div><dt>처리 담당</dt><dd>${h?esc(h)+(t.handlerEmail&&t.handlerEmail!==o.email&&['휴직','퇴사'].includes(g)?' <span class="guide">(현장팀)</span>':''):'<span class="flag hot">지정 필요</span>'}</dd></div>
            ${g==='퇴사'?`${kv('퇴사일',t.resignedAt)}<div><dt>예치금</dt><dd><span class="flag ${dep.cls}">${esc(dep.label)}</span></dd></div>`:''}
          </dl>
        </section>
        <section class="sec"><h2><i>2.</i>고객 · 현장</h2>
          <dl class="kv">
            ${kv('고객명',t.customer)}
            <div><dt>연락처</dt><dd>${t.phone?`<a href="tel:${esc(String(t.phone).replace(/[^\d+]/g,''))}">${esc(t.phone)}</a>`:'<span class="blank">—</span>'}</dd></div>
            ${kv('현장 주소',t.address,true)}
            ${kv('회차',t.round?t.round+'차':'')}
            ${kv('준공일',t.finishedAt||(t.builtYear?t.builtYear+'년 시공':''))}
            <div><dt>보증</dt><dd><span class="flag ${w.cls}">${esc(w.label)}</span></dd></div>
            ${kv('접수 경로',joinV(t.channel))}
          </dl>
        </section>
        <section class="sec"><h2><i>3.</i>마감보고서 · 첨부 파일</h2><p class="guide">파일 이름을 누르면 내려받습니다.</p>
          ${files.length?`<ul class="files">${files.map((f,i)=>`<li><span class="ext">${esc(fileExt(f.name))}</span><a href="#" data-dl="${i}">${esc(f.name)}</a><span class="size">${esc(fileSize(f.size))}</span>${canW?`<button data-rmfile="${i}">빼기</button>`:''}</li>`).join('')}</ul>`:'<p class="guide" style="margin:0"><span class="flag hot">마감보고서 없음</span> 이 현장의 마감보고서를 첨부해 주세요.</p>'}
          ${canW?`<div class="file-pick"><label class="btn" for="file-in">${S.busy==='file'?'올리는 중…':'+ 파일 첨부'}</label><input id="file-in" type="file" multiple hidden></div>`:''}
        </section>
        <section class="sec"><h2><i>4.</i>문제 내용</h2>
          <dl class="kv">
            ${kv('공정',joinV(t.process),true)}
            ${kv('문제 내용',t.symptom,true)}
            ${kv('비고',t.note,true)}
            ${kv('비용 안내',t.costNotice?'부품비·출장비 발생 가능성 사전 안내함':'',true)}
          </dl>
        </section>
        <section class="sec"><h2><i>5.</i>사진 · 영상</h2><p class="guide">고객이 보낸 참고 사진·영상과 처리 전후 사진을 올려 두세요. 사진을 누르면 원본이 새 탭에서 열립니다. 영상은 한 개에 50MB까지입니다.</p>
          <div class="photos">
            ${photos.map(p=>`<div class="photo"><a href="${esc(S.photoUrls[p]||'#')}" target="_blank" rel="noopener"><img data-photo="${esc(p)}" ${S.photoUrls[p]?`src="${esc(S.photoUrls[p])}"`:''} alt="AS 현장 사진" loading="lazy"></a>${canW?`<button data-rmphoto="${esc(p)}">빼기</button>`:''}</div>`).join('')}
            ${media.map(m=>isVideo(m)
              ? `<div class="photo vid"><video data-media="${esc(m.path)}" ${S.photoUrls[m.path]?`src="${esc(S.photoUrls[m.path])}"`:''} controls playsinline preload="metadata"></video><a class="tag" href="${esc(S.photoUrls[m.path]||'#')}" target="_blank" rel="noopener">영상 원본</a>${canW?`<button data-rmmedia="${esc(m.path)}">빼기</button>`:''}</div>`
              : `<div class="photo"><a href="${esc(S.photoUrls[m.path]||'#')}" target="_blank" rel="noopener"><img data-media="${esc(m.path)}" ${S.photoUrls[m.path]?`src="${esc(S.photoUrls[m.path])}"`:''} alt="${esc(m.name||'사진')}" loading="lazy"></a>${canW?`<button data-rmmedia="${esc(m.path)}">빼기</button>`:''}</div>`).join('')}
            ${canW?`<label class="dropzone" for="photo-in">${S.busy==='media'?'올리는 중…':'+ 사진·영상 추가<br>(여러 개 선택 가능)'}</label><input id="photo-in" type="file" accept="image/*,video/*" multiple hidden>`:''}
            ${!photos.length && !media.length && !canW?'<p class="guide">첨부된 사진·영상이 없습니다.</p>':''}
          </div>
        </section>
        <section class="sec"><h2><i>6.</i>처리 · 비용</h2>
          <dl class="kv">
            ${kv('처리 업체 / 기사',vendorsOf(t).map(vendorLine).join('\n'),true)}
            ${kv('원인',joinV(t.cause))}
            ${kv('비용 구분',t.charge)}
          </dl>
          <table class="cost" style="margin-top:10px"><thead><tr><th>항목</th><th class="num">금액 (원)</th><th>비고</th></tr></thead><tbody>
            ${COSTS.map(([k,l])=>`<tr><td>${l}</td><td class="num">${won(t.costs?.[k]?.amt)||'—'}</td><td>${esc(t.costs?.[k]?.note||'')}</td></tr>`).join('')}
            <tr class="total"><td>합계</td><td class="num">${won(costTotal(t))}</td><td style="font-weight:400">${toArr(t.costBearer).length?esc(joinV(t.costBearer))+' 부담':''}${t.customerCharge?` · 고객 청구 ${won(t.customerCharge)}원`:''}</td></tr>
          </tbody></table>
        </section>
        <section class="sec"><h2><i>7.</i>완료 · 고객 피드백</h2>
          <dl class="kv">
            ${kv('처리 완료일',t.doneAt)}
            ${kv('고객 만족도',t.satisfaction)}
            ${kv('처리 결과',t.result,true)}
            ${kv('고객 피드백',t.feedback,true)}
          </dl>
        </section>
      </article>
      <aside class="side">
        <h2>진행 기록</h2>
        <p class="guide" style="margin:0">고객 통화, 방문, 협의 내용을 그때그때 남겨 주세요. 예전에 파일에 정리하던 내용입니다.</p>
        ${canW?`<form class="note-in" id="note-f"><textarea id="note-t" placeholder="예: 고객 통화, 10/17(금) 오후 2시 방문 약속"></textarea><div class="note-row"><input type="datetime-local" id="note-at" value="${esc(localDT())}" aria-label="기록 날짜·시간"><button class="btn primary" type="submit">기록 남기기</button></div></form>`:''}
        <ul class="tl">${log.length?log.map(l=>{
          const k = logKey(l), mine = canW && (S.me.isAdmin || l.by===S.email);
          if(S.editLog===k) return `<li class="${l.kind==='stage'?'stage':''}"><form class="note-in" data-logform="${esc(k)}" style="margin:0">
              <input type="datetime-local" name="at" value="${esc(localDT(l.at))}" aria-label="날짜·시간">
              ${l.kind==='stage'?`<div class="txt">단계 → ${esc(l.text)}</div>`:`<textarea name="text">${esc(l.text)}</textarea>`}
              <div class="note-row"><button type="button" class="btn ghost" data-logdel="${esc(k)}">삭제</button><span style="flex:1"></span><button type="button" class="btn" data-logcancel>취소</button><button class="btn primary" type="submit">저장</button></div>
            </form></li>`;
          return `<li class="${l.kind==='stage'?'stage':''}"><div class="meta">${esc(shortDT(l.at))} · ${esc(l.by?nameOf(l.by):'')}${l.editedAt?' · 수정됨':''}${mine?` <button class="logedit" data-logedit="${esc(k)}">수정</button>`:''}</div><div class="txt">${l.kind==='stage'?'단계 → '+esc(l.text):esc(l.text)}</div></li>`;
        }).join(''):'<li class="empty-tl">아직 기록이 없습니다.</li>'}</ul>
      </aside>
    </div>
    <div class="doc-actions">
      <span style="flex:1"></span>
      ${canDel?(S.confirmDel?'<span class="confirm">이 AS 기록을 삭제할까요? <button class="btn danger" data-act="del-yes">삭제</button><button class="btn" data-act="del-no">취소</button></span>':'<button class="btn ghost" data-act="del">삭제</button>'):''}
    </div>`;
  loadPhotoUrls(photos, media.map(m=>m.path));
  app.querySelector('[data-act="back"]').onclick=()=>go('list');
  // 휴대폰: 아래 메뉴 위에 붙는 바로 하기 줄 (전화 걸기 · 수정)
  { const tel = telOf(t.phone);
    if(tel || canW) app.insertAdjacentHTML('beforeend', `<div class="mact">${tel?`<a class="btn" href="tel:${esc(tel)}">${PHONE_SVG}전화 걸기</a>`:''}${canW?'<button type="button" class="btn primary" data-act="m-edit">수정</button>':''}</div>`);
    app.querySelector('[data-act="m-edit"]')?.addEventListener('click',()=>go('edit',t._id)); }
  app.querySelector('[data-act="edit"]')?.addEventListener('click',()=>go('edit',t._id));
  app.querySelectorAll('[data-act="notify"]').forEach(b=>b.addEventListener('click',async()=>{
    if(!await sendKakao(notifyMsg(t))) return;
    if(canW && !t.notifiedAt) api.update(t._id, {notifiedAt:new Date().toISOString()}).catch(()=>{});
  }));
  app.querySelector('[data-act="notify-skip"]')?.addEventListener('click',()=>patch(t._id,{notifiedAt:'skip'},'알림 안내를 닫았습니다.'));
  app.querySelector('[data-act="del"]')?.addEventListener('click',()=>{ S.confirmDel=true; renderDoc(); });
  app.querySelector('[data-act="del-no"]')?.addEventListener('click',()=>{ S.confirmDel=false; renderDoc(); });
  app.querySelector('[data-act="del-yes"]')?.addEventListener('click',async()=>{
    try{ await api.remove(t._id); toast('삭제했습니다.'); go('list'); }catch(e){ toast('삭제하지 못했습니다. 등록한 사람이나 관리자만 지울 수 있습니다.'); }
  });
  app.querySelectorAll('[data-stage]').forEach(b=>b.addEventListener('click',async()=>{
    const s = b.dataset.stage; if(s===(t.stage||'접수')) return;
    await setStage(t, s);
  }));
  app.querySelector('#note-f')?.addEventListener('submit',async e=>{
    e.preventDefault();
    const ta = app.querySelector('#note-t'), text = ta.value.trim(); if(!text) return;
    const at = fromLocalDT(app.querySelector('#note-at').value);
    ta.disabled = true;
    try{ await api.appendLog(t._id, [{id:newLogId(), at, by:S.email, kind:'note', text}]); toast('기록을 남겼습니다.'); }
    catch(_){ ta.disabled=false; toast('저장하지 못했습니다. 인터넷 연결을 확인해 주세요.'); }
  });
  app.querySelectorAll('[data-logedit]').forEach(b=>b.addEventListener('click',()=>{ S.editLog = b.dataset.logedit; renderDoc(); }));
  app.querySelector('[data-logcancel]')?.addEventListener('click',()=>{ S.editLog = null; renderDoc(); });
  app.querySelector('[data-logdel]')?.addEventListener('click',async e=>{
    const k = e.currentTarget.dataset.logdel;
    if(!confirm('이 기록을 삭제할까요?')) return;
    try{ await api.editLog(t._id, k, null); S.editLog = null; toast('기록을 삭제했습니다.'); renderDoc(); }
    catch(_){ toast('삭제하지 못했습니다.'); }
  });
  app.querySelector('[data-logform]')?.addEventListener('submit',async e=>{
    e.preventDefault();
    const f = e.currentTarget, k = f.dataset.logform;
    const patch = {at:fromLocalDT(f.at.value), editedAt:new Date().toISOString()};
    if(f.text){ const v = f.text.value.trim(); if(!v){ toast('내용을 적어 주세요.'); return; } patch.text = v; }
    try{ await api.editLog(t._id, k, patch); S.editLog = null; toast('기록을 고쳤습니다.'); renderDoc(); }
    catch(_){ toast('저장하지 못했습니다.'); }
  });
  app.querySelectorAll('[data-dl]').forEach(a=>a.addEventListener('click',async e=>{
    e.preventDefault();
    const f = files[+a.dataset.dl]; if(!f) return;
    try{ const u = await api.fileUrl(f.path, f.name); const x = document.createElement('a'); x.href = u; x.download = f.name; x.rel = 'noopener'; document.body.appendChild(x); x.click(); x.remove(); }
    catch(_){ toast('파일을 열지 못했습니다.'); }
  }));
  app.querySelectorAll('[data-rmfile]').forEach(b=>b.addEventListener('click',async()=>{
    const f = files[+b.dataset.rmfile]; if(!f) return;
    await patch(t._id,{files:files.filter(x=>x.path!==f.path)},`${f.name}을(를) 뺐습니다.`);
    api.removeFiles([f.path]).catch(()=>{});
  }));
  app.querySelector('#file-in')?.addEventListener('change',async e=>{
    const list=[...e.target.files]; if(!list.length) return;
    S.busy='file'; renderDoc();
    const n = await uploadFiles(t._id, list).catch(()=>0);
    S.busy=false; renderDoc();
    if(n) toast(`파일 ${n}개를 첨부했습니다.`);
  });
  app.querySelectorAll('[data-rmphoto]').forEach(b=>b.addEventListener('click',async e=>{
    e.preventDefault();
    const p = b.dataset.rmphoto;
    await patch(t._id,{photos:(t.photos||[]).filter(x=>x!==p)},'사진을 뺐습니다.');
    api.removePhotos([p]).catch(()=>{});
  }));
  app.querySelectorAll('[data-rmmedia]').forEach(b=>b.addEventListener('click',async e=>{
    e.preventDefault();
    const p = b.dataset.rmmedia;
    await patch(t._id,{media:media.filter(x=>x.path!==p)},'뺐습니다.');
    api.removeFiles([p]).catch(()=>{});
  }));
  app.querySelector('#photo-in')?.addEventListener('change',async e=>{
    const list=[...e.target.files]; if(!list.length) return;
    S.busy='media'; renderDoc();
    const n = await uploadFiles(t._id, list, 'media').catch(()=>0);
    S.busy=false; renderDoc();
    if(n) toast(`사진·영상 ${n}개를 올렸습니다.`);
  });
}
/** 단계를 바꾸면서 연락일·완료일을 비어 있으면 오늘로 채우고, 진행 기록에 남긴다. */
function stagePatch(t, s){
  const p = {stage:s}, today = todayStr(), i = STAGES.indexOf(s);
  if(i>=1 && !t.contactedAt) p.contactedAt = today;
  if(i>=3 && !t.doneAt) p.doneAt = today;
  return p;
}
async function setStage(t, s){
  try{ await api.appendLog(t._id, [{at:new Date().toISOString(), by:S.email, kind:'stage', text:s}], stagePatch(t,s)); toast(`'${s}' 단계로 바꿨습니다.`); }
  catch(_){ toast('저장하지 못했습니다. 인터넷 연결을 확인해 주세요.'); }
}
async function patch(id,data,msg){
  try{ await api.update(id, data); toast(msg); }
  catch(e){ toast('저장하지 못했습니다. 인터넷 연결을 확인해 주세요.'); }
}

/* ---------- 접수 / 수정 ---------- */
function fieldHTML(t,[key,label,type,o]){
  const v = t[key] ?? '';
  const id = 'f_'+key, wide = (o?.wide||type==='textarea')?' wide':'';
  const ph = o?.ph ? ` placeholder="${esc(o.ph)}"` : '';
  let input;
  if(type==='select'){
    const opts = OPT[key];
    input = `<div class="chips" role="radiogroup" aria-label="${esc(label)}">`+opts.map((op,i)=>`<label class="chip"><input type="radio" name="${id}" id="${id}_${i}" value="${esc(op)}" ${op===v?'checked':''}><span>${esc(op)}</span></label>`).join('')+`</div>`;
    if(key==='charge') input += `<div class="auto" id="charge-auto"></div>`;
    return `<div class="fld${wide}"><span class="lbl">${esc(label)}</span>${input}</div>`;
  }
  if(type==='multi'){
    const arr = toArr(v);
    input = `<div class="chips">`+OPT[key].map((op,i)=>`<label class="chip"><input type="checkbox" name="${id}" id="${id}_${i}" value="${esc(op)}" ${arr.includes(op)?'checked':''}><span>${esc(op)}</span></label>`).join('')+`</div>`;
    return `<div class="fld${wide}"><span class="lbl">${esc(label)} <span class="guide" style="font-weight:400">· 여러 개 선택 가능</span></span>${input}</div>`;
  }
  if(type==='vendors'){
    const list = vendorsOf(t);
    return `<div class="fld${wide}"><span class="lbl">${esc(label)} <span class="guide" style="font-weight:400">· 여러 곳이면 + 업체 추가</span></span>
      <div class="vendors" id="${id}">${(list.length?list:[{}]).map(vendorRowHTML).join('')}</div>
      <div><button type="button" class="btn ghost" data-act="vendor-add">+ 업체 추가</button></div></div>`;
  }
  if(type==='check') return `<div class="fld${wide}"><span class="lbl">${esc(label)}</span><label class="check"><input type="checkbox" id="${id}" ${v?'checked':''}>${esc(o.text)}</label></div>`;
  if(type==='textarea') input = `<textarea id="${id}"${ph}>${esc(v)}</textarea>`;
  else if(type==='date') input = `<input type="date" id="${id}" value="${esc(v)}">`;
  else if(type==='datetime') input = `<input type="datetime-local" id="${id}" value="${esc(v)}">`;
  else if(type==='money') input = `<input type="text" inputmode="numeric" id="${id}" value="${esc(won(v))}" data-money style="text-align:right">`;
  else if(type==='number') input = `<input type="number" id="${id}" value="${esc(v)}"${ph}>`;
  else if(type==='tel') input = `<input type="text" inputmode="tel" id="${id}" value="${esc(v)}"${ph}>`;
  else input = `<input type="text" id="${id}" value="${esc(v)}"${ph}>`;
  if(key==='round') input += `<span class="hint" id="round-hint"></span>`;
  return `<div class="fld${wide}"><label for="${id}">${esc(label)}</label>${input}</div>`;
}
function memberOptions(cur, onlyActive){
  const by = st => S.members.filter(m=>normStatus(m.status)===st).sort((a,b)=>a.name.localeCompare(b.name,'ko'));
  const opt = m => `<option value="${esc(m.email)}" ${m.email===cur?'selected':''}>${esc(m.name)}${m.dept?' · '+esc(m.dept):''}</option>`;
  if(onlyActive) return by('재직').map(opt).join('');
  return GROUPS.map(([st,l])=>{ const list = by(st); return list.length?`<optgroup label="${esc(st)}">${list.map(opt).join('')}</optgroup>`:''; }).join('');
}
/** 현장 담당자: 재직자는 목록에서 고르면 직원 명단과 연결된다.
    휴직·퇴사자는 목록에 없고, 이름을 직접 적은 뒤 휴직/퇴사를 고른다. */
const activeMembers = () => S.members.filter(m=>normStatus(m.status)==='재직').sort((a,b)=>a.name.localeCompare(b.name,'ko'));
function matchMember(name){
  const hit = activeMembers().filter(m=>m.name===String(name||'').trim());
  return hit.length===1 ? hit[0] : null;
}
function ownerSecHTML(t){
  const o = ownerOf(t);
  const curName = o.name || '';
  const curStatus = o.email ? '' : normStatus(t.ownerStatus);
  return `<div class="grid">
    <div class="fld"><label for="f_ownerName">현장 담당자 (마감보고서 담당)</label>
      <input type="text" id="f_ownerName" list="owner-list" autocomplete="off" value="${esc(curName)}" placeholder="이름을 적거나 목록에서 고르세요">
      <datalist id="owner-list">${activeMembers().map(m=>`<option value="${esc(m.name)}">${esc(m.dept||'')}</option>`).join('')}</datalist>
      <span class="hint">재직자는 목록에서 고르고, 휴직·퇴사자는 이름을 직접 적어 주세요.</span></div>
    <div class="fld"><label for="f_handlerEmail">처리 담당</label>
      <select id="f_handlerEmail"><option value="">자동 (재직자 현장은 현장 담당자 본인)</option><optgroup label="현장팀">${FIELD_TEAM.map(n=>{ const v = fieldValue(n); const cur = t.handlerEmail===v || t.handlerEmail==='name:'+n; return `<option value="${esc(v)}" ${cur?'selected':''}>${esc(n)}</option>`; }).join('')}${t.handlerEmail===TEAM?`<option value="${TEAM}" selected>현장팀 공동 (예전 기록)</option>`:''}</optgroup><optgroup label="다른 사람 지정">${memberOptions(t.handlerEmail||'',true)}</optgroup></select></div>
    <div class="fld" data-show="none"><span class="lbl">담당자 상태</span><div class="chips">${['휴직','퇴사'].map((s,i)=>`<label class="chip"><input type="radio" name="f_ownerStatus" id="f_ownerStatus_${i}" value="${s}" ${curStatus===s?'checked':''}><span>${s}</span></label>`).join('')}</div><span class="hint">재직자 목록에 없는 이름입니다. 휴직인지 퇴사인지 골라 주세요.</span></div>
    <div class="fld" data-show="out"><label for="f_resignedAt">퇴사일</label><input type="date" id="f_resignedAt" value="${esc(t.resignedAt||'')}"><span class="hint">퇴사 후 1년 안의 AS는 예치금 차감 대상입니다.</span></div>
    <div class="fld wide"><div class="auto" id="owner-auto"></div></div>
  </div>`;
}
function readForm(frm){
  const data = {};
  SECTIONS.forEach(sec=>sec.fields.forEach(([key,,type])=>{
    if(type==='select') data[key] = frm.querySelector(`[name="f_${key}"]:checked`)?.value || '';
    else if(type==='multi') data[key] = [...frm.querySelectorAll(`[name="f_${key}"]:checked`)].map(x=>x.value);
    else if(type==='vendors'){
      data.vendors = [...frm.querySelectorAll('#f_'+key+' .vendor-row')].map(r=>({
        name:r.querySelector('[data-v="name"]').value.trim(),
        worker:r.querySelector('[data-v="worker"]').value.trim(),
        phone:r.querySelector('[data-v="phone"]').value.trim()
      })).filter(x=>x.name||x.worker||x.phone);
      data[key] = data.vendors.map(vendorLine).join('; ');   // 검색·CSV·예전 화면용 글자
    }
    else if(type==='check') data[key] = frm.querySelector('#f_'+key).checked;
    else if(type==='money') data[key] = parseNum(frm.querySelector('#f_'+key).value);
    else if(type==='number') data[key] = parseNum(frm.querySelector('#f_'+key).value);
    else data[key] = frm.querySelector('#f_'+key).value.trim();
  }));
  const oname = frm.querySelector('#f_ownerName').value.trim(), om = matchMember(oname);
  data.ownerEmail = om ? om.email : '';
  data.ownerName = om ? om.name : oname;
  data.ownerStatus = om || !oname ? '' : (frm.querySelector('[name="f_ownerStatus"]:checked')?.value || '');
  data.handlerEmail = frm.querySelector('#f_handlerEmail').value || '';
  data.resignedAt = frm.querySelector('#f_resignedAt').value;
  data.costs = {};
  COSTS.forEach(([ck])=>{ data.costs[ck] = {amt:parseNum(frm.querySelector('#c_'+ck+'_amt').value), note:frm.querySelector('#c_'+ck+'_note').value.trim()}; });
  data.costTotal = COSTS.reduce((a,[ck])=>a+(Number(data.costs[ck].amt)||0),0);
  return data;
}
function mediaPickHTML(t){
  const n = (t.media||[]).length;
  return `<div class="fld" style="margin-top:14px"><span class="lbl">고객 참고 사진 · 영상</span>
    <div class="file-pick" style="margin-top:0"><label class="btn" for="f_media">+ 사진·영상 선택</label><input id="f_media" type="file" accept="image/*,video/*" multiple hidden><span class="pending" id="pending-m">${n?`이미 올린 사진·영상 ${n}개`:''}</span></div>
    <span class="hint">고객이 보내 준 사진·영상을 올려 주세요. 영상은 한 개에 50MB까지(휴대폰 영상 30초 안팎)입니다.</span></div>`;
}
function attachHTML(t){
  const files = t.files||[];
  return `${files.length?`<ul class="files" style="margin-top:12px">${files.map(f=>`<li><span class="ext">${esc(fileExt(f.name))}</span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.name)}</span><span class="size">${esc(fileSize(f.size))}</span></li>`).join('')}</ul>`:''}
    <div class="file-pick"><label class="btn" for="f_files">+ 파일 선택</label><input id="f_files" type="file" multiple hidden><span class="pending" id="pending"></span></div>`;
}
/** 고른 파일을 올리고 AS 기록의 목록(files: 마감보고서 등, media: 사진·영상) 뒤에 붙인다. 하나가 실패해도 나머지는 올린다. */
async function uploadFiles(id, list, key='files'){
  if(!list.length) return 0;
  const added = [];
  for(const f of list){
    try{ added.push(await api.uploadFile(id, f)); }
    catch(err){ toast(err?.tooLarge ? `${f.name}: 50MB보다 큰 파일은 올릴 수 없습니다.${isVideo(f)?' 영상은 짧게(30초 안팎) 잘라 올려 주세요.':''}` : `${f.name}을(를) 올리지 못했습니다.`); }
  }
  if(added.length){
    const cur = S.tickets.find(x=>x._id===id);
    await api.update(id, {[key]:[...(cur?.[key]||[]), ...added]});
    refreshUsage();
  }
  return added.length;
}
function renderEdit(){
  const editing = S.id ? S.tickets.find(x=>x._id===S.id) : null;
  const t = editing || {receivedAt:todayStr(), stage:'접수', cause:'확인 중', charge:'확인 중'};
  app.innerHTML = `
    <div class="back"><button class="btn ghost" data-act="cancel">← ${editing?'AS 기록으로':'현황판으로'}</button></div>
    <h1 class="page">${editing?'AS 기록 수정':'AS 접수'}</h1>
    <p class="sub">${editing?esc(t.no||''):'현장 정보를 넣고 마감보고서를 첨부하면, 현장 담당자(또는 처리 담당)가 이 기록을 보고 진행합니다. 필요한 칸만 채워도 저장할 수 있습니다.'}</p>
    <form id="frm" novalidate>
      ${SECTIONS.map(sec=>`<section class="form-sec"><h2><i>${sec.no}.</i>${esc(sec.title)}</h2>${sec.guide?`<p class="guide">${esc(sec.guide)}</p>`:''}
        ${sec.owner?ownerSecHTML(t):''}
        ${sec.attach?attachHTML(t):''}
        ${sec.costs?`<table class="cost-in"><thead><tr><th style="width:34%">항목</th><th style="width:28%">금액 (원)</th><th>비고</th></tr></thead><tbody>`+
          COSTS.map(([ck,cl])=>`<tr><td>${cl}</td><td><input class="money" inputmode="numeric" id="c_${ck}_amt" data-money value="${esc(won(t.costs?.[ck]?.amt))}" aria-label="${cl} 금액"></td><td><input id="c_${ck}_note" value="${esc(t.costs?.[ck]?.note||'')}" aria-label="${cl} 비고"></td></tr>`).join('')+
          `<tr class="total"><td>합계</td><td class="num" id="cost-total">0</td><td></td></tr></tbody></table>`:''}
        ${sec.fields.length?`<div class="grid">${sec.fields.map(f=>fieldHTML(t,f)).join('')}</div>`:''}
        ${sec.media?mediaPickHTML(t):''}</section>`).join('')}
      <div class="save-bar">
        <button type="button" class="btn" data-act="cancel">취소</button>
        <button type="submit" class="btn primary" id="btn-save">${editing?'변경 내용 저장':'AS 접수 저장'}</button>
      </div>
    </form>`;
  const frm = app.querySelector('#frm');
  app.querySelectorAll('[data-act="cancel"]').forEach(b=>b.onclick=()=>editing?go('doc',editing._id):go('list'));
  frm.querySelectorAll('[data-money]').forEach(inp=>inp.addEventListener('input',()=>{
    const n = parseNum(inp.value); const pos = inp.value.length - inp.selectionStart;
    inp.value = n===''?'':won(n); const p = Math.max(0,inp.value.length-pos); inp.setSelectionRange(p,p); updateAuto();
  }));
  frm.addEventListener('change',updateAuto);
  frm.addEventListener('click',e=>{
    const add = e.target.closest('[data-act="vendor-add"]');
    if(add){ const box = frm.querySelector('#f_vendor'); box.insertAdjacentHTML('beforeend', vendorRowHTML()); box.lastElementChild.querySelector('input').focus(); return; }
    const del = e.target.closest('[data-act="vendor-del"]');
    if(del){ const box = frm.querySelector('#f_vendor'), row = del.closest('.vendor-row');
      if(box.children.length>1) row.remove(); else row.querySelectorAll('input').forEach(i=>i.value=''); }
  });
  frm.querySelector('#f_address').addEventListener('input',updateAuto);
  frm.querySelector('#f_ownerName').addEventListener('input',updateAuto);
  function updateAuto(){
    const d = readForm(frm);
    frm.querySelector('#cost-total').textContent = won(d.costTotal);
    const pend = [...frm.querySelector('#f_files').files];
    frm.querySelector('#pending').textContent = pend.length ? `저장할 때 함께 올립니다: ${pend.map(f=>f.name).join(', ')}` : '';
    const pm = [...frm.querySelector('#f_media').files], big = pm.filter(f=>f.size>50*1024*1024);
    if(pm.length) frm.querySelector('#pending-m').textContent = `저장할 때 함께 올립니다: 사진·영상 ${pm.length}개` + (big.length?` (50MB 넘는 ${big.length}개는 올라가지 않습니다)`:'');
    const oe = d.ownerName;
    frm.querySelectorAll('[data-show="none"]').forEach(el=>el.hidden = !oe || !!d.ownerEmail);
    // 포털 명단에 휴직·퇴사로 있는 이름이면 상태를 미리 골라 둔다
    if(oe && !d.ownerEmail && !d.ownerStatus){
      const past = S.members.filter(m=>m.name===oe && ['휴직','퇴사'].includes(normStatus(m.status)));
      if(past.length===1){ const r = frm.querySelector(`[name="f_ownerStatus"][value="${normStatus(past[0].status)}"]`); if(r){ r.checked = true; d.ownerStatus = r.value; } }
    }
    const probe = Object.assign({}, t, d);
    const g = groupOf(probe);
    frm.querySelectorAll('[data-show="out"]').forEach(el=>el.hidden = g!=='퇴사');
    if(g==='퇴사' && !frm.querySelector('#f_resignedAt').value){ const r = resignedFromOthers(probe); if(r){ frm.querySelector('#f_resignedAt').value = r; probe.resignedAt = r; } }
    // 휴직·퇴사자 현장인데 처리 담당이 비어 있으면 현장팀 중 진행 중 건수가 적은 사람을 고른다
    const hs = frm.querySelector('#f_handlerEmail');
    if(['휴직','퇴사'].includes(g) && !hs.value){ const [n] = lighterField(editing?._id); hs.value = fieldValue(n); probe.handlerEmail = hs.value; hs.dataset.auto = '1'; }
    else if(g==='재직' && hs.dataset.auto==='1'){ hs.value = ''; probe.handlerEmail = ''; delete hs.dataset.auto; }
    const h = handlerLabel(probe), dep = deposit(probe);
    const box = frm.querySelector('#owner-auto');
    if(!oe) box.innerHTML = '현장 담당자를 적으면 재직·휴직·퇴사 구분과 처리 담당이 자동으로 정해집니다.';
    else if(!d.ownerEmail && !d.ownerStatus) box.innerHTML = `<span class="flag hot">상태 선택 필요</span> ${esc(oe)} 님이 휴직인지 퇴사인지 골라 주세요.`;
    else box.innerHTML = `구분: <b class="gtag g-${esc(g)}">${esc(groupLabel(g))}</b> · 처리 담당: ${h?`<b>${esc(h)}</b>`:'<span class="flag hot">지정 필요</span> 현장 담당자 상태를 확인하거나 처리할 사람을 골라 주세요'}${dep?` · <span class="flag ${dep.cls}">${esc(dep.label)}</span>`:''}`;
    const w = warranty(probe), ca = frm.querySelector('#charge-auto');
    const careless = toArr(d.cause).includes('고객 사용 부주의');
    ca.innerHTML = `<span class="flag ${w.cls}">${esc(w.label)}</span> ` + (careless ? '고객 부주의로 생긴 AS는 비용이 발생할 수 있습니다.' : w.k==='in' ? '준공 후 1년 안이라 원칙적으로 무상입니다.' : w.k==='out' ? '보증 기간이 지나 부품비·출장비가 발생할 수 있습니다. 고객에게 미리 안내해 주세요.' : '준공일이나 시공 연도를 넣으면 보증 기간을 계산합니다.');
    const sr = suggestRound(d.address, editing?._id);
    frm.querySelector('#round-hint').textContent = sr>1 ? `같은 주소로 이전 AS ${sr-1}건이 있습니다 → ${sr}차` : (sr===1 ? '이 주소의 첫 AS입니다' : '');
  }
  updateAuto();
  frm.addEventListener('submit',async e=>{
    e.preventDefault();
    if(S.offline){ toast('데이터베이스에 연결되지 않아 저장할 수 없습니다.'); return; }
    const data = readForm(frm);
    if(!data.stage) data.stage = '접수';
    if(!data.round) data.round = suggestRound(data.address, editing?._id) || 1;
    if(!data.no) data.no = editing?.no || nextNo();
    Object.assign(data, stagePatch(Object.assign({}, editing||{}, data), data.stage));
    const btn = frm.querySelector('#btn-save'); btn.disabled = true; btn.textContent='저장 중…';
    const now = new Date().toISOString();
    try{
      if(editing){
        const logs = (editing.stage||'접수')!==data.stage ? [{at:now, by:S.email, kind:'stage', text:data.stage}] : [];
        await api.appendLog(editing._id, logs, data);
        await uploadFiles(editing._id, [...frm.querySelector('#f_files').files]);
        await uploadFiles(editing._id, [...frm.querySelector('#f_media').files], 'media');
        toast('저장했습니다.'); go('doc',editing._id);
      } else {
        data.photos=[]; data.files=[]; data.media=[]; data.createdBy=S.email||null;
        data.log=[{at:now, by:S.email, kind:'stage', text:'접수'}];
        if(data.stage!=='접수') data.log.push({at:now, by:S.email, kind:'stage', text:data.stage});
        const pend = [...frm.querySelector('#f_files').files], pendM = [...frm.querySelector('#f_media').files];
        if(pend.length || pendM.length) btn.textContent = '파일 올리는 중…';
        const newId = await api.insert(data);
        await uploadFiles(newId, pend);
        await uploadFiles(newId, pendM, 'media');
        toast(`${data.no} AS를 접수했습니다.`); go('doc',newId);
      }
    }catch(err){
      btn.disabled=false; btn.textContent= editing?'변경 내용 저장':'AS 접수 저장';
      toast('저장하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.');
    }
  });
}
function resignedFromOthers(d){
  const key = ownerKey(d); if(!key) return '';
  const hit = S.tickets.filter(x=>x.resignedAt && ownerKey(x)===key).sort((a,b)=>String(b.receivedAt).localeCompare(String(a.receivedAt)))[0];
  return hit?.resignedAt || '';
}
/** 담당자별로 묶는 열쇠. 명단에 있으면 이메일, 없으면 이름. 뒤에 표시용 이름을 붙인다. */
function ownerKey(t){ const o = ownerOf(t); return o.email ? o.email+'|'+o.name : (o.name ? '@'+o.name+'|'+o.name : ''); }

/* ---------- 담당자별 ---------- */
function renderPeople(){
  const map = new Map();
  S.tickets.forEach(t=>{
    const k = ownerKey(t) || '|담당자 미입력';
    if(!map.has(k)) map.set(k, {key:k, o:ownerOf(t), g:groupOf(t), list:[]});
    map.get(k).list.push(t);
  });
  const rank = {'퇴사':0,'휴직':1,'재직':2,'미확인':3};
  const rows = [...map.values()].map(r=>{
    const open = r.list.filter(isOpen).length;
    const cost = r.list.reduce((a,t)=>a+costTotal(t),0);
    const depCost = r.list.filter(t=>deposit(t)?.k==='yes').reduce((a,t)=>a+costTotal(t),0);
    const depN = r.list.filter(t=>deposit(t)?.k==='yes').length;
    const resigned = r.list.map(t=>t.resignedAt).filter(Boolean).sort().pop()||'';
    return Object.assign(r,{open,cost,depCost,depN,resigned});
  }).sort((a,b)=>rank[a.g]-rank[b.g] || b.open-a.open || b.list.length-a.list.length);
  const tot = g => rows.filter(r=>r.g===g).reduce((a,r)=>a+r.list.length,0);
  app.innerHTML = `
    <h1 class="page">담당자별 AS</h1>
    <p class="guide only-m" style="margin:-6px 0 14px">누르면 그 사람의 AS만 현황판에 보입니다.</p>
    <p class="sub">현장 담당자(마감보고서 담당) 기준으로 묶었습니다. 퇴사자는 퇴사 후 1년 안에 생긴 AS 비용을 예치금 정산에 씁니다. 행을 누르면 그 사람의 AS만 현황판에 보입니다.</p>
    <div class="kpis">
      ${GROUPS.map(([g,l])=>`<div class="kpi"><small>${esc(l)}</small><strong>${tot(g)}<em>건</em></strong></div>`).join('')}
      <div class="kpi"><small>예치금 차감 대상 비용</small><strong>${won(rows.reduce((a,r)=>a+r.depCost,0))}<em>원</em></strong></div>
    </div>
    ${rows.length?`<div class="tbl-wrap hide-m"><table class="ledger"><thead><tr><th>현장 담당자</th><th>상태</th><th class="num">전체</th><th class="num">진행 중</th><th class="num">비용 합계(원)</th><th>퇴사일</th><th class="num">예치금 차감(원)</th></tr></thead><tbody>
      ${rows.map(r=>`<tr data-owner="${esc(r.key)}" tabindex="0">
        <td class="cust"><b>${esc(r.o.name||'담당자 미입력')}</b><span>${esc(r.o.dept||'')}</span></td>
        <td class="g-${esc(r.g)}"><span class="gtag">${esc(r.g==='미확인'?'미확인':r.g)}</span></td>
        <td class="num" data-c="hide">${r.list.length}</td>
        <td class="num">${r.open||''}</td>
        <td class="num" data-c="hide">${won(r.cost)||''}</td>
        <td data-c="hide">${esc(r.resigned)}</td>
        <td class="num" data-c="hide">${r.depN?`<b>${won(r.depCost)||'0'}</b> <span class="guide">(${r.depN}건)</span>`:''}</td>
      </tr>`).join('')}
    </tbody></table></div>
    <div class="mcards">${rows.map(r=>`<div class="mcard" role="button" tabindex="0" data-owner="${esc(r.key)}" style="--bar:${r.open?'var(--brand)':'var(--line-2)'}">
      <div class="t"><b>${esc(r.o.name||'담당자 미입력')}</b><span class="gtag">${esc(r.g==='미확인'?'미확인':groupLabel(r.g).replace(' 현장',''))}</span></div>
      <div class="a">${esc([r.o.dept, r.resigned?'퇴사 '+r.resigned:''].filter(Boolean).join(' · ')||' ')}</div>
      <div class="m" style="margin-top:8px"><span>진행 중 <b>${r.open}</b> · 전체 ${r.list.length}건</span><span>${r.depN?`예치금 차감 <b>${won(r.depCost)||'0'}원</b>`:''}</span></div>
    </div>`).join('')}</div>`:`<div class="empty"><h3>아직 AS가 없습니다</h3></div>`}`;
  app.querySelectorAll('[data-owner]').forEach(tr=>{
    const open = ()=>{ S.f = {group:'전체', stage:'전체', q:'', mine:false, alert:'', owner:tr.dataset.owner.startsWith('|')?'':tr.dataset.owner}; go('list'); };
    tr.addEventListener('click',open); tr.addEventListener('keydown',e=>{ if(e.key==='Enter') open(); });
  });
}

/* ---------- 처리 기준 ---------- */
/* ---------- 내 정보 (휴대폰 아래 메뉴) — 알림 켜기·로그아웃은 위 머리줄의 버튼을 대신 누른다 ---------- */
function renderMe(){
  const push = document.getElementById('btn-push');
  const m = S.members.find(x=>x.email===S.email);
  app.innerHTML = `
    <h1 class="page">내 정보</h1>
    <div class="me-card"><b>${esc(S.me.name||S.email||'')}</b><span>${esc([m?.dept, m?.title, S.me.isAdmin?'관리자':''].filter(Boolean).join(' · ')||'직원')}</span><span>${esc(S.email||'')}</span></div>
    ${push && !push.hidden ? `<button type="button" class="btn mbig ${push.getAttribute('aria-pressed')==='true'?'':'primary'}" data-act="push">${esc(push.textContent)}</button>` : ''}
    <button type="button" class="btn mbig" data-act="logout">로그아웃</button>
    <p class="me-note">새 AS가 접수되면 휴대폰으로 알림이 옵니다. 내가 접수한 건은 오지 않습니다.<br>아이폰은 홈 화면에 추가한 아이콘으로 열어야 알림을 받을 수 있습니다.<br>CSV 내보내기·저장 공간 같은 전체 기능은 컴퓨터에서 열면 보입니다.</p>`;
  app.querySelector('[data-act="push"]')?.addEventListener('click',()=>push.click());
  app.querySelector('[data-act="logout"]').addEventListener('click',()=>document.getElementById('btn-logout').click());
}
new MutationObserver(()=>{ if(S.view==='me' && S.session) renderMe(); }).observe(document.getElementById('btn-push'), {childList:true, attributes:true});

function renderGuide(){
  app.innerHTML = `
    <h1 class="page">AS 처리 기준</h1>
    <p class="sub">업무지원포털의 A/S·예치금 안내를 정리했습니다. 바뀌면 관리자에게 알려 주세요.</p>
    <section class="form-sec">
      <h2>흐름</h2>
      <div class="flow"><span class="key">AS 접수 · 현장 정보 입력</span><i>+</i><span class="key">마감보고서 첨부</span><i>→</i><span>재직·휴직·퇴사 구분</span><i>→</i>${STAGES.slice(1).map(s=>`<span>${esc(s)}</span>`).join('<i>→</i>')}</div>
      <p class="guide" style="margin-top:12px">예전에는 카톡 단톡방으로 접수 내용을 보냈지만, 이제는 이 앱에서 접수합니다. 접수할 때 현장 정보를 넣고 그 현장의 <b>마감보고서</b>를 첨부하면, 현장 담당자(휴직·퇴사자 현장은 처리 담당)가 '내가 처리할 AS'에서 보고 진행합니다.</p>
      <p class="guide" style="margin-top:12px">접수 안내를 받으면 하루 안에 고객에게 연락하고 '고객 연락' 단계로 바꿔 주세요. 하루가 지나도 '접수'에 머물면 현황판에 <b>미연락</b>으로 표시됩니다. 통화·방문·협의 내용은 AS 기록의 <b>진행 기록</b>에 남깁니다.</p>
    </section>
    <section class="form-sec">
      <h2>현장 담당자 구분</h2>
      <p class="guide">현장 담당자의 상태는 업무지원포털 '직원' 시트에서 10분마다 가져옵니다.</p>
      <div class="rules">
        <div class="rule"><h3>재직자 현장</h3><ul><li>현장 담당자 본인이 처리합니다.</li><li>처리 담당을 '자동'으로 두면 본인으로 잡힙니다.</li></ul></div>
        <div class="rule"><h3>휴직자 현장</h3><ul><li>현장팀 ${esc(FIELD_TEAM.join('·'))} 프로 중 한 명이 맡습니다.</li><li>접수할 때 진행 중인 건이 적은 쪽이 자동으로 골라지고, 바꿀 수 있습니다.</li></ul></div>
        <div class="rule"><h3>퇴사자 현장</h3><ul><li>현장팀 ${esc(FIELD_TEAM.join('·'))} 프로 중 한 명이 맡습니다. (휴직자 현장과 같은 방식)</li><li>퇴사 후 1년 안에 생긴 AS 비용은 그 사람의 예치금에서 뺍니다.</li><li>1년이 지나면 남은 예치금을 돌려줍니다.</li></ul></div>
      </div>
    </section>
    <section class="form-sec">
      <h2>비용</h2>
      <table class="std"><tbody>
        <tr><th>준공 후 1년 이내</th><td>A/S를 무상으로 제공합니다. (준공일 기준, 접수일로 판단)</td></tr>
        <tr><th>고객 부주의</th><td>기간과 관계없이 별도 비용이 발생할 수 있습니다.</td></tr>
        <tr><th>보증 기간 경과</th><td>부품비·출장비 등 비용 발생 가능성을 고객에게 <b>미리</b> 안내하고, '비용 안내'에 체크합니다.</td></tr>
        <tr><th>예치금</th><td>정산 때마다 20만 원씩 24회, 480만 원까지 적립. 퇴사 후 1년 동안 담당 현장 AS 비용을 차감합니다.</td></tr>
      </tbody></table>
    </section>`;
}

function renderBlocked(){
  app.innerHTML = `<div class="login"><h1 class="page">접속할 수 없는 계정입니다</h1>
    <p class="sub">${esc(S.email||'')} 은(는) 업무지원포털 직원 명단에 없거나 재직 중이 아닙니다. 포털에 등록된 이메일로 다시 로그인하거나 관리자에게 문의하세요.</p>
    <button class="btn" id="blk-out">다른 이메일로 로그인</button></div>`;
  app.querySelector('#blk-out').onclick = ()=>sb.auth.signOut();
}

/* ---------- 로그인 (클레임 보고서와 같은 계정·세션) ---------- */
function renderLogin(){
  if(!S.authReady){ app.innerHTML = `<div class="empty" style="margin-top:28px"><h3>불러오는 중입니다</h3></div>`; return; }
  app.innerHTML = `
    <div class="login">
      <h1 class="page">로그인</h1>
      <p class="sub">업무지원포털에 등록된 이메일로 6자리 로그인 코드를 받아 접속합니다. 비밀번호는 없습니다.</p>
      <form id="lf" class="form-sec" novalidate>
        <div class="fld"><label for="login-email">이메일 (업무지원포털과 같은 주소)</label><input type="text" id="login-email" inputmode="email" autocomplete="email" placeholder="name@homeludens.co.kr"></div>
        <button type="submit" class="btn primary" id="login-send" style="margin-top:12px">로그인 코드 받기</button>
      </form>
      <form id="cf" class="form-sec" novalidate hidden>
        <p class="guide" id="code-msg"></p>
        <div class="fld"><label for="login-code">메일로 받은 6자리 코드</label><input type="text" id="login-code" inputmode="numeric" autocomplete="one-time-code" maxlength="10"></div>
        <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button type="submit" class="btn primary">확인</button><button type="button" class="btn ghost" id="code-back">이메일 다시 입력</button></div>
      </form>
    </div>`;
  const lf = app.querySelector('#lf'), cf = app.querySelector('#cf');
  let email = '';
  lf.addEventListener('submit', async e=>{
    e.preventDefault();
    email = app.querySelector('#login-email').value.trim().toLowerCase();
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){ toast('이메일 주소를 확인해 주세요.'); return; }
    const btn = app.querySelector('#login-send'); btn.disabled = true; btn.textContent = '보내는 중…';
    const {error} = await sb.auth.signInWithOtp({email, options:{shouldCreateUser:true}});
    btn.disabled = false; btn.textContent = '로그인 코드 받기';
    if(error){ toast(error.status===429 ? '잠시 후 다시 시도해 주세요. 코드는 1분에 한 번 보낼 수 있습니다.' : '코드를 보내지 못했습니다. 이메일 주소를 확인해 주세요.'); return; }
    lf.hidden = true; cf.hidden = false;
    app.querySelector('#code-msg').textContent = `${email}로 6자리 코드를 보냈습니다. 메일에 적힌 코드를 입력하세요. (몇 분 안에 안 오면 스팸함도 확인해 주세요)`;
    app.querySelector('#login-code').focus();
  });
  app.querySelector('#code-back').addEventListener('click', ()=>{ cf.hidden = true; lf.hidden = false; });
  cf.addEventListener('submit', async e=>{
    e.preventDefault();
    const token = app.querySelector('#login-code').value.replace(/\D/g,'');
    const {error} = await sb.auth.verifyOtp({email, token, type:'email'});
    if(error) toast('코드가 맞지 않거나 만료되었습니다. 새 코드를 받아 주세요.');
  });
}

/* ---------- 마감 지원 (현장팀) ----------
   디자이너가 현장 마감 작업(철물·커버·수평 맞추기 등)을 현장팀에 요청하고, 본부장이 배정한다.
   예전에는 단톡방에 양식을 올리고 본부장이 답장으로 배정했다 (2026-11-24 앱으로 옮김).
   금액: 4시간 이내 15만 원, 종일 30만 원. 요청한 현장의 비용으로 잡는다.
   하루는 오전·오후 두 칸. 4시간 = 한 칸, 종일 = 두 칸, AS 방문 = 방문 시각의 칸.
   일정 조정: 요청자·현장팀 중 한쪽이 요청하면 다른 쪽이 수락. 배정하는 사람이 바꾸면 바로 적용.
   휴대폰 알림은 DB 트리거(support.sql)가 받을 사람을 골라 쌓는다 — 화면에서는 updatedBy 만 남긴다. */
/* ---------- 마감 지원 (현장팀) ----------
   2026-11-26 현장팀 회의 반영: AS와 화면 분리 · 고객 거주 · 시간 비고 · 작업 내용 직접 작성 ·
   한 달 한도(종일 기준 5일) · 진입/퇴거 체크와 현장 담당 알림 · 미마감 기록·전달 · 작업 불가 */
const SUP_TIERS = [['half','4시간 이내',150000],['full','종일',300000]];
const SUP_STAGES = ['배정 대기','배정 완료','작업 중','작업 완료'];   // '작업 중' = 진입 체크 뒤 (저장 값은 '배정 완료' 그대로)
const SUP_CANCEL = '취소', SUP_NG = '작업 불가';
/** 현장팀 한 사람의 한 달 마감 지원 한도: 종일 기준 5일 (4시간 = 0.5일). support.sql 의 sup_limit() 과 같은 값. */
const SUP_LIMIT = 5;
const NG_REASONS = ['고객 부재 · 출입 불가','선행 공정 미완료','자재 · 부품 없음','현장팀 작업 범위 아님','기타'];
const OCCUPIED = [['yes','고객 거주 중'],['no','빈 집 (미거주)']];
const SLOT = {am:'오전', pm:'오후', full:'종일'};
const PREF_SLOT = [['any','상관없음'],['am','오전'],['pm','오후']];
const tierOf = s => SUP_TIERS.find(x=>x[0]===s.tier) || SUP_TIERS[0];
const supStage = s => s.stage || '배정 대기';
/** 일정·비용에 잡히는 요청 (취소·작업 불가는 빠진다) */
const supLive = s => supStage(s)!==SUP_CANCEL && supStage(s)!==SUP_NG;
const supAmt = s => supLive(s) ? tierOf(s)[2] : 0;
const supWorking = s => supStage(s)==='배정 완료' && !!s.arriveAt && !s.leaveAt;
const supStep = s => supStage(s)==='작업 완료' ? 3 : supStage(s)==='배정 완료' ? (s.arriveAt ? 2 : 1) : 0;
const manwon = n => (n/10000).toLocaleString('ko-KR')+'만 원';
const WD = '일월화수목금토';
const dayLbl = s => { const d = new Date(String(s)+'T00:00:00'); return isNaN(d) ? '' : `${d.getMonth()+1}/${d.getDate()}(${WD[d.getDay()]})`; };
const whenLbl = (date, slot) => [dayLbl(date), SLOT[slot]||''].filter(Boolean).join(' ');
const addDays = (s,n) => { const d = new Date(s+'T00:00:00'); d.setDate(d.getDate()+n); return dstr(d); };
const thisMonth = () => todayStr().slice(0,7);
const myMember = () => S.members.find(x=>x.email===S.email);
/** 배정은 본부장·부대표·대표와 관리자 */
const canAssign = () => S.me.isAdmin || /^(본부장|부대표|대표)/.test(myMember()?.title||'');
/** 현장팀 = 직원 명단에서 부서 이름에 '현장'이 들어간 재직자 */
/** 현장팀 = settings 'support_crew' 명단(관리자가 정함, 2026-11-27) + 부서에 '현장'이 들어간 사람. 현장팀 분들은 디자인팀 소속이라 명단을 따로 둔다. */
const crew = () => S.members.filter(m=>(S.crewEmails.has(m.email) || String(m.dept||'').includes('현장')) && normStatus(m.status)==='재직').sort((a,b)=>a.name.localeCompare(b.name,'ko'));
const isCrew = () => crew().some(m=>m.email===S.email);
/** 월별 비용·현장팀 한도는 배정하는 사람(본부장·부대표·대표·관리자)과 현장팀만 본다 (2026-11-26). 요청하는 디자이너에게는 숨긴다. */
const canSeeLimit = () => canAssign() || isCrew();
const proName = email => { const n = email ? nameOf(email) : ''; return n ? (n.endsWith('프로') ? n : n+' 프로') : ''; };
const supTitle = s => String(s.address||'(주소 미입력)').replace(/^(서울특별시|서울시|서울|경기도)\s*/,'');
const workSlotOf = s => s.workSlot || (s.tier==='full' ? 'full' : 'am');
const hm = iso => { const d = iso ? new Date(iso) : null; return !d || isNaN(d) ? '' : pad(d.getHours())+':'+pad(d.getMinutes()); };
const durTxt = (a,b) => { const m = Math.round((new Date(b)-new Date(a))/60000); if(!(m>0)) return ''; return [m>=60?Math.floor(m/60)+'시간':'', m%60?m%60+'분':''].filter(Boolean).join(' '); };
const durMin = (a,b) => Math.round((new Date(b)-new Date(a))/60000);
/** 시각 입력(HH:MM)을 그 날짜의 ISO 로 */
const atTime = (date, t) => { const d = new Date(`${date}T${t||'00:00'}:00`); return isNaN(d) ? new Date().toISOString() : d.toISOString(); };
const nowHM = () => hm(new Date().toISOString());
const occLbl = s => s.occupied==='yes' ? '고객 거주 중' : s.occupied==='no' ? '빈 집' : '';
const occHTML = s => s.occupied ? `<span class="occ ${s.occupied==='yes'?'yes':''}">${esc(occLbl(s))}</span>` : '';
/** 작업 내용: 새 요청은 직접 쓴 글(work), 예전 요청은 고른 항목 + 그 밖의 작업 */
const workText = s => String(s.work||'').trim() || [...toArr(s.items), ...String(s.itemsEtc||'').split('\n').map(x=>x.trim()).filter(Boolean)].join('\n');
const itemLines = s => workText(s).split('\n').map(x=>x.replace(/^[-•·\s]+/,'').trim()).filter(Boolean);
const workShort = s => itemLines(s).join(' · ');

/* 한 달 한도 */
const tierUnits = t => t==='full' ? 1 : 0.5;
const dayTxt = n => (Number.isInteger(n) ? n : n.toFixed(1)) + '일';
/** 그 사람이 그달에 배정·완료된 지원 (종일 = 1일, 4시간 = 0.5일) */
function monthUnits(email, ym, selfId){
  return S.supports.filter(s=>s._id!==selfId && supLive(s) && supStage(s)!=='배정 대기' && s.assigneeEmail===email && String(s.workDate||'').startsWith(ym)).reduce((a,s)=>a+tierUnits(s.tier),0);
}
const overLimit = (email, date, tier, selfId) => monthUnits(email, String(date||todayStr()).slice(0,7), selfId) + tierUnits(tier) > SUP_LIMIT;
function meterHTML(email, ym){
  const u = monthUnits(email, ym||thisMonth()), full = u>=SUP_LIMIT;
  return `<div class="meter ${full?'full':''}"><div class="mh"><span>${full?'이번 달 한도 다 참':'이번 달 한도'}</span><b>${dayTxt(u)} / ${SUP_LIMIT}일</b></div>
    <div class="mbar" aria-hidden="true">${Array.from({length:SUP_LIMIT*2},(_,i)=>`<i class="${i<u*2?'on':''}"></i>`).join('')}</div></div>`;
}
/** 현장 담당자 이름 → 직원 이메일 (알림 받을 사람) */
const nameOnly = c => String(c||'').replace(/01[\d\-\s]{8,}.*/,'').replace(/\s*(프로|디자이너|팀장|실장|님)\s*$/,'').trim();
const contactEmailsOf = d => [...new Set([d.contact, d.contact2].map(nameOnly).filter(Boolean).map(n=>activeMembers().find(m=>m.name===n)?.email).filter(Boolean))];
const phonesOf = s => [s.contact, s.contact2].map(c=>{ const m = String(c||'').match(/01[\d\-\s]{8,}/); return m ? {name:nameOnly(c)||'현장 담당', tel:telOf(m[0])} : null; }).filter(Boolean);
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
const smsHref = (tel, text) => `sms:${tel}${isIOS?'&':'?'}body=${encodeURIComponent(text)}`;
/* 미마감 */
const unfOf = s => Array.isArray(s.unfinished) ? s.unfinished : [];
const openUnf = s => unfOf(s).filter(x=>!x.resolvedAt);
const unsentUnf = s => unfOf(s).filter(x=>!x.sentAt);

function nextSupNo(){
  const pre = `FS-${new Date().getFullYear()}-`;
  const max = S.supports.map(s=>String(s.no||'')).filter(n=>n.startsWith(pre)).map(n=>+n.slice(pre.length)||0).reduce((a,b)=>Math.max(a,b),0);
  return pre + String(max+1).padStart(3,'0');
}
/** 그날 그 사람이 이미 쓴 칸 (am·pm). 종일 지원은 두 칸, AS 방문은 방문 시각의 칸. */
function usedSlots(email, date, selfId){
  const u = new Set();
  S.supports.forEach(s=>{ if(s._id!==selfId && supLive(s) && supStage(s)!=='배정 대기' && s.assigneeEmail===email && s.workDate===date){ const w = workSlotOf(s); if(w==='full'){ u.add('am'); u.add('pm'); } else u.add(w); } });
  S.tickets.forEach(t=>{ if(isOpen(t) && handlersOf(t).includes(email) && String(t.visitAt||'').startsWith(date)){ const h = +(String(t.visitAt).split('T')[1]||'09').slice(0,2); u.add(h<12?'am':'pm'); } });
  return u;
}
/** 그날 넣을 수 있는 칸. 종일은 하루가 통째로 비어야 한다. 한 달 한도를 넘으면 빈 칸이 없다. */
function freeSlots(email, date, tier, selfId){
  if(overLimit(email, date, tier, selfId)) return [];
  const u = usedSlots(email, date, selfId);
  return tier==='full' ? (u.size ? [] : ['full']) : ['am','pm'].filter(x=>!u.has(x));
}
/** 배정할 날짜 후보: 희망 날짜(오늘 이후), 없으면 앞으로 5일 (일요일 포함, 2026-11-28) */
function supDates(s){
  const p = toArr(s.prefDates).filter(d=>d>=todayStr()).sort();
  if(p.length) return p;
  const out = []; let d = todayStr();
  while(out.length<5){ d = addDays(d,1); out.push(d); }
  return out;
}
/** 추천 순서: 희망 날짜·시간대에 비어 있는 사람 → 이번 달 지원이 적은 사람. 한도가 찬 사람은 맨 뒤. */
function recommend(s){
  const dates = supDates(s), pref = s.tier==='full' ? 'any' : (s.prefSlot||'any');
  return crew().map(m=>{
    const opts = dates.flatMap(d=>freeSlots(m.email, d, s.tier, s._id).filter(x=>pref==='any'||x===pref).map(slot=>({d, slot})));
    const limitHit = dates.every(d=>overLimit(m.email, d, s.tier, s._id));
    return {m, opts, limitHit, month:monthUnits(m.email, thisMonth(), s._id)};
  }).sort((a,b)=>(b.opts.length>0)-(a.opts.length>0) || a.limitHit-b.limitHit || a.month-b.month || b.opts.length-a.opts.length);
}
const supLink = s => 'https://field.homeludens.co.kr/#s-'+s._id;
const prefLbl = s => (toArr(s.prefDates).map(dayLbl).join(', ')||'날짜 무관') + (s.tier!=='full' && s.prefSlot && s.prefSlot!=='any' ? ' '+SLOT[s.prefSlot] : '');
const siteLine = s => `${s.address||''}${s.pyeong?' '+s.pyeong+'평':''}`;
function supMsg(s){
  return ['✅ 현장팀 마감 지원 요청', `요청 : ${nameOf(s.createdBy)}`, '',
    `(1) 현장주소: ${siteLine(s)}${s.occupied?' · '+occLbl(s):''}`,
    `(2) 공동현관 비밀번호 : ${s.gateCode||'-'}`,
    `(3) 세대현관 비밀번호 : ${s.doorCode||'-'}`,
    `(4) 담당자 : ${[s.contact, s.contact2].filter(Boolean).join(' / ')||'-'}`,
    `(5) 일정 : ${prefLbl(s)} · ${tierOf(s)[1]}${s.timeNote?' · '+s.timeNote:''}`,
    '(6) 내용 :', ...itemLines(s).map(x=>'• '+x), '', '먼저 잡기 (현장팀): '+supLink(s)].join('\n');
}
function assignMsg(s){
  return [`✅ 마감 지원 배정`, `${proName(s.assigneeEmail)}님 · ${whenLbl(s.workDate, workSlotOf(s))} · ${tierOf(s)[1]}${s.timeNote?' · '+s.timeNote:''}`,
    `${siteLine(s)}${s.occupied?' · '+occLbl(s):''}`, `공동현관 ${s.gateCode||'-'} · 세대현관 ${s.doorCode||'-'}`,
    `현장 담당 ${[s.contact, s.contact2].filter(Boolean).join(' / ')||'-'}`, '', supLink(s)].join('\n');
}
/* 현장 담당자에게 보내는 문구 (카톡·문자) */
const arriveMsg = s => ['[홈루덴스 현장팀] 현장 도착했습니다', supTitle(s), `${proName(s.assigneeEmail)} · 진입 ${hm(s.arriveAt)}`, '', supLink(s)].join('\n');
function leaveMsg(s){
  const u = openUnf(s);
  return ['[홈루덴스 현장팀] 작업 마치고 퇴거했습니다', supTitle(s),
    `${proName(s.assigneeEmail)} · ${s.arriveAt?'진입 '+hm(s.arriveAt)+' → ':''}퇴거 ${hm(s.leaveAt)}${s.arriveAt?' ('+durTxt(s.arriveAt, s.leaveAt)+')':''}`,
    '', ...(u.length ? [`미마감 ${u.length}건`, ...u.map(x=>'• '+x.text)] : ['미마감 없음']), '', supLink(s)].join('\n');
}
const unfMsg = (s, list) => ['[홈루덴스 현장팀] 미마감 내용 전달', supTitle(s), `${proName(s.assigneeEmail)} · ${list.length}건`, '',
  ...list.map(x=>'• '+x.text+(toArr(x.photos).length?` (사진 ${toArr(x.photos).length}장)`:'')), '', '사진·자세한 내용: '+supLink(s)].join('\n');
const ngMsg = s => ['[홈루덴스 현장팀] 작업 불가 현장', supTitle(s), `${proName(s.ngBy||s.assigneeEmail)} · ${s.ngReason||''}`, s.ngNote||'', '', supLink(s)].filter((x,i)=>i!==3||x).join('\n');
/** 요청 뒤 지난 시간: 방금 · 40분째 · 3시간째 · 2일째 */
function agoLbl(iso){
  const m = Math.floor((Date.now() - new Date(iso)) / 60000);
  if(!iso || isNaN(m)) return '';
  return m<5 ? '방금' : m<60 ? m+'분째' : m<1440 ? Math.floor(m/60)+'시간째' : Math.floor(m/1440)+'일째';
}
/** 현장팀 단톡방에 붙일 확인 요청 문구 (앱 알림을 못 봤을 때 본부장이 보낸다) */
function teamMsg(list){
  const head = list.length===1 ? '🔔 [현장팀] 새 마감 지원 요청 확인 부탁드립니다' : `🔔 [현장팀] 마감 지원 배정 대기 ${list.length}건 확인 부탁드립니다`;
  return [head, '', ...list.flatMap((s,i)=>[
    `${list.length>1?(i+1)+') ':''}${s.address||''}${s.pyeong?' · '+s.pyeong+'평':''}${s.occupied?' · '+occLbl(s):''}`,
    `   ${tierOf(s)[1]} · 희망 ${prefLbl(s)}${s.timeNote?' · '+s.timeNote:''} · 요청 ${nameOf(s.createdBy)}${s.createdAt?' ('+agoLbl(s.createdAt)+')':''}`,
    `   작업: ${workShort(s)||'-'}`,
    `   ${supLink(s)}`, '']), '가능한 분은 앱에서 \'제가 갈게요\'로 먼저 잡아 주세요. 먼저 누른 분이 맡습니다.'].join('\n');
}
/** 단톡방 문구를 보내고(휴대폰은 카톡 공유, PC는 복사) 각 요청에 보낸 기록을 남긴다 */
async function sendTeamKakao(list){
  if(!list.length || !await sendKakao(teamMsg(list))) return;
  const at = new Date().toISOString();
  try{ for(const s of list) await api.supUpdate(s._id, [{at, by:S.email, kind:'note', text:'현장팀 단톡방 알림 보냄'}], {teamNotifiedAt:at, teamNotifiedBy:S.email}); }catch(_){}
  render();
}
const teamSentLbl = s => s.teamNotifiedAt ? `단톡방 알림 ${shortDT(s.teamNotifiedAt)}` : '';
function supPill(s){
  const st = supStage(s);
  if(st===SUP_NG) return '<span class="ng-flag">작업 불가</span>';
  if(supWorking(s)) return `<span class="pill st-0">작업 중 · ${esc(hm(s.arriveAt))} 진입</span>`;
  return `<span class="pill ${st==='배정 대기'?'st-0':st==='배정 완료'?'st-1':'st-4'}">${esc(st)}</span>`;
}
const supErr = e => /한도/.test(e?.message||'') ? `이번 달 한도(종일 기준 ${SUP_LIMIT}일)를 넘어 배정할 수 없습니다.` : '저장하지 못했습니다. 인터넷 연결을 확인해 주세요.';

/** 배정 (추천 버튼 한 번, 또는 기록 화면 표에서 사람·날짜·칸 골라서). 다시 배정하면 걸려 있던 조정 요청은 닫는다. */
async function assignSupport(id, email, date, slot){
  if(!email || !date){ toast('사람과 날짜를 골라 주세요.'); return; }
  const s = S.supports.find(x=>x._id===id);
  if(overLimit(email, date, s.tier, id)){ toast(`${proName(email)}님은 ${+date.slice(5,7)}월 한도(종일 기준 ${SUP_LIMIT}일)가 찼습니다.`); render(); return; }
  const again = supStage(s)==='배정 완료';
  const text = again ? `다시 배정 → ${proName(email)} ${whenLbl(date,slot)} (전: ${proName(s.assigneeEmail)} ${whenLbl(s.workDate, workSlotOf(s))})` : `배정 → ${proName(email)} ${whenLbl(date,slot)}`;
  try{
    await api.supUpdate(id, [{at:new Date().toISOString(), by:S.email, kind:'stage', text}],
      {stage:'배정 완료', assigneeEmail:email, workDate:date, workSlot:slot, assignedBy:S.email, assignedAt:new Date().toISOString(), assignNotified:false, change:null});
    toast(`${proName(email)}님 ${whenLbl(date,slot)}로 배정했습니다.`);
    go('sdoc', id);
  }catch(e){ toast(supErr(e)); render(); }
}
/** 확인 창 (2026-12-03): 한 번 눌러 바로 저장되던 것(잡기·진입 체크)을 한 번 더 묻는다.
 *  화면 가운데에 띄우고, '예' 버튼은 잠깐 뒤에 눌리게 한다 (같은 자리를 두 번 눌러 넘어가는 것 막기). */
function askConfirm({title, body, ok, cancel}){
  return new Promise(res=>{
    document.querySelector('.ask')?.remove();
    const w = document.createElement('div'); w.className = 'ask'; w.setAttribute('role','dialog'); w.setAttribute('aria-modal','true'); w.setAttribute('aria-label', title);
    w.innerHTML = `<div class="ask-box"><h3>${esc(title)}</h3>${body||''}<div class="ask-act"><button type="button" class="btn" data-no>${esc(cancel||'아니요')}</button><button type="button" class="btn primary" data-yes disabled>${esc(ok||'확인')}</button></div></div>`;
    const key = e => { if(e.key==='Escape') done(false); };
    const done = v => { w.remove(); document.removeEventListener('keydown', key); res(v); };
    w.addEventListener('click', e=>{ if(e.target===w || e.target.closest('[data-no]')) done(false); else if(e.target.closest('[data-yes]:not([disabled])')) done(true); });
    document.addEventListener('keydown', key);
    document.body.appendChild(w);
    w.querySelector('[data-no]').focus();
    setTimeout(()=>{ const y = w.querySelector('[data-yes]'); if(y) y.disabled = false; }, 500);
  });
}
const askRows = rows => `<dl class="ask-kv">${rows.filter(r=>r[1]).map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
let supBusy = false;   // 저장 중 두 번 눌림 막기

/** 현장팀이 직접 잡기 (2026-11-27): 요청 알림을 보고 먼저 누른 사람이 맡는다. 아무도 안 잡으면 본부장이 배정.
 *  두 사람이 거의 같이 누르면 DB(support.sql check_support_claim)가 뒤에 누른 쪽을 막는다. */
function myClaimOpts(s){
  const me = S.email, pref = s.tier==='full' ? 'any' : (s.prefSlot||'any');
  return supDates(s).flatMap(d=>overLimit(me, d, s.tier, s._id) ? [] : freeSlots(me, d, s.tier, s._id).filter(x=>pref==='any'||x===pref).map(slot=>({d, slot})));
}
async function claimSupport(id, date, slot){
  const s = S.supports.find(x=>x._id===id), me = S.email;
  if(!s || supStage(s)!=='배정 대기'){ toast('이미 다른 분이 잡은 요청입니다.'); render(); return; }
  if(overLimit(me, date, s.tier, id)){ toast(`이번 달 한도(종일 기준 ${SUP_LIMIT}일)가 찼습니다.`); render(); return; }
  if(supBusy) return;
  const yes = await askConfirm({title:'이 현장을 맡을까요?', ok:'네, 제가 갈게요', cancel:'아니요',
    body: askRows([['현장', supTitle(s)], ['날짜', whenLbl(date, slot)], ['작업 시간', tierOf(s)[1]], ['요청', nameOf(s.createdBy)]])
      + '<p class="ask-note">맡으면 요청한 분께 바로 알림이 갑니다. 잘못 맡았으면 진입 전까지 \'맡은 것 내려놓기\'로 되돌릴 수 있습니다.</p>'});
  if(!yes) return;
  const at = new Date().toISOString();
  supBusy = true;
  try{
    await api.supUpdate(id, [{at, by:me, kind:'stage', text:`직접 잡음 → ${proName(me)} ${whenLbl(date,slot)}`}],
      {stage:'배정 완료', assigneeEmail:me, workDate:date, workSlot:slot, assignedBy:me, assignedAt:at, claimedAt:at, assignNotified:true, change:null});
    toast(`${whenLbl(date,slot)} 현장을 맡았습니다. 요청한 분에게 앱 알림이 갑니다.`);
    go('sdoc', id);
  }catch(e){
    if(/이미/.test(e?.message||'')){ toast('다른 분이 먼저 잡았습니다.'); await api.supLoad?.(); render(); }
    else { toast(supErr(e)); render(); }
  }finally{ supBusy = false; }
}
/** 맡은 것 내려놓기 (2026-12-03): 직접 잡은 사람이 진입 전까지. 배정 대기로 돌아가 다른 분이 다시 잡을 수 있다.
 *  요청한 분·배정하는 분·현장팀에게 알림 (support.sql). 본부장이 배정한 건은 일정 조정이나 본부장께 요청. */
const canRelease = s => !S.offline && supStage(s)==='배정 완료' && !s.arriveAt && s.assigneeEmail===S.email && !!s.claimedAt && s.assignedBy===S.email;
async function releaseSupport(s){
  if(supBusy || !canRelease(s)) return;
  const yes = await askConfirm({title:'맡은 것을 내려놓을까요?', ok:'내려놓기', cancel:'아니요',
    body: askRows([['현장', supTitle(s)], ['날짜', whenLbl(s.workDate, workSlotOf(s))]])
      + '<p class="ask-note">다시 \'잡을 수 있는 요청\'으로 돌아가고, 요청한 분과 현장팀에 알림이 갑니다.</p>'});
  if(!yes) return;
  supBusy = true;
  try{
    await api.supUpdate(s._id, [{at:new Date().toISOString(), by:S.email, kind:'stage', text:`맡은 것 내려놓음 (${proName(S.email)} ${whenLbl(s.workDate, workSlotOf(s))}) → 배정 대기`}],
      {stage:'배정 대기', assigneeEmail:null, workDate:null, workSlot:null, assignedBy:null, assignedAt:null, claimedAt:null, assignNotified:false, change:null, releasedAt:new Date().toISOString(), releasedBy:S.email});
    S.supNotice = null;
    toast('내려놓았습니다. 다시 잡을 수 있는 요청으로 돌아갔습니다.');
    go('support');
  }catch(e){ toast(supErr(e)); render(); }
  finally{ supBusy = false; }
}
/** 진입 체크: 시각을 남기고, 현장 담당자에게 앱 알림(자동) + 카톡·문자 안내 */
async function checkArrive(s, t){
  if(supBusy) return;
  const at = atTime(todayStr(), t||nowHM());
  const who = [nameOnly(s.contact), nameOnly(s.contact2)].filter(Boolean).join(' · ') || nameOf(s.createdBy);
  const yes = await askConfirm({title:'현장에 도착하셨나요?', ok:`${hm(at)} 진입 체크`, cancel:'아직이에요',
    body: askRows([['현장', supTitle(s)], ['진입 시각', hm(at)], ['알림 받는 분', who]])
      + '<p class="ask-note">체크하면 현장 담당자에게 바로 알림이 갑니다.</p>'});
  if(!yes) return;
  supBusy = true;
  try{
    await api.supUpdate(s._id, [{at:new Date().toISOString(), by:S.email, kind:'stage', text:`현장 진입 ${hm(at)}`}], {arriveAt:at, arriveBy:S.email});
    S.supNotice = {id:s._id, kind:'arrive'};
    toast(`진입 ${hm(at)} 체크했습니다. 현장 담당자에게 앱 알림이 갑니다.`);
    go('sdoc', s._id);
  }catch(e){ toast(supErr(e)); }
  finally{ supBusy = false; }
}
/** 진입 체크 취소 (2026-12-03): 잘못 눌렀을 때. 퇴거 전까지, 맡은 사람이나 배정하는 사람이. 현장 담당자에게 취소 알림 (support.sql). */
const canUnarrive = s => !S.offline && supStage(s)==='배정 완료' && !!s.arriveAt && !s.leaveAt && (s.assigneeEmail===S.email || canAssign());
async function undoArrive(s){
  if(supBusy || !canUnarrive(s)) return;
  const yes = await askConfirm({title:'진입 체크를 취소할까요?', ok:'진입 체크 취소', cancel:'아니요',
    body: askRows([['현장', supTitle(s)], ['체크한 시각', hm(s.arriveAt)]])
      + '<p class="ask-note">진입 전 상태로 돌아가고, 현장 담당자에게 잘못 눌렀다는 알림이 갑니다. 도착하면 다시 체크해 주세요.</p>'});
  if(!yes) return;
  supBusy = true;
  try{
    await api.supUpdate(s._id, [{at:new Date().toISOString(), by:S.email, kind:'stage', text:`진입 체크 취소 (${hm(s.arriveAt)} · 잘못 누름)`}], {arriveAt:null, arriveBy:null, arriveUndoAt:new Date().toISOString()});
    S.supNotice = null; S.doneOpen = false;
    toast('진입 체크를 취소했습니다.');
    render();
  }catch(e){ toast(supErr(e)); }
  finally{ supBusy = false; }
}

/* ---------- 마감 지원 화면 공통 조각 ---------- */
const scodesHTML = s => (s.gateCode||s.doorCode) ? `<div class="codes"><div><small>공동현관</small><span>${esc(s.gateCode||'—')}</span></div><div><small>세대현관</small><span>${esc(s.doorCode||'—')}</span></div></div>` : '';
/** 오늘 내 현장 카드 (현장팀). 진입 → 작업 중 → 퇴거 순서로 버튼이 바뀐다. */
function todayCardHTML(s){
  const tel = phonesOf(s)[0]?.tel, working = supWorking(s), un = openUnf(s).length;
  return `<div class="tcard ${working?'on':''}">
    <button type="button" class="tcard-top" data-sopen="${esc(s._id)}">
      <span class="when">${esc(s.workDate===todayStr()?'오늘 ':'')}${esc(whenLbl(s.workDate, workSlotOf(s)))} · ${esc(tierOf(s)[1])}</span>
      <b>${esc(supTitle(s))}${s.pyeong?` · ${esc(s.pyeong)}평`:''}</b>
      <span class="meta">${occHTML(s)}${working?`<span class="pill st-0">작업 중</span>`:''}${un?`<span class="flag hot">미마감 ${un}건</span>`:''}</span>
      ${s.timeNote?`<p class="tnote">${esc(s.timeNote)}</p>`:''}
    </button>
    ${scodesHTML(s)}
    ${s.arriveAt?`<div class="tline" style="margin-top:12px"><div class="on"><small>진입</small><b>${esc(hm(s.arriveAt))}</b></div><div><small>작업</small><b>${esc(durTxt(s.arriveAt, new Date().toISOString())||'방금')}</b></div><div><small>퇴거</small><b>—</b></div></div>`:''}
    <div class="tcard-act">
      ${tel?`<a class="btn icon" href="tel:${esc(tel)}" aria-label="현장 담당에게 전화">${PHONE_SVG}</a>`:''}
      ${working
        ? `<button type="button" class="btn" data-unf-go="${esc(s._id)}">미마감 기록</button><button type="button" class="btn primary" data-leave-go="${esc(s._id)}">퇴거 체크</button>`
        : `<button type="button" class="btn primary" data-arrive="${esc(s._id)}">현장 진입 체크</button>`}
    </div>
  </div>`;
}
function waitCardHTML(s, assign){
  const crewMe = isCrew() && !S.offline;
  const recs = assign && !crewMe ? recommend(s).slice(0,3) : [];
  const mine = crewMe ? myClaimOpts(s) : [];
  return `<div class="scard">
    <button type="button" class="scard-main" data-sopen="${esc(s._id)}">
      <span class="t"><b>${esc(supTitle(s))}${s.pyeong?` · ${esc(s.pyeong)}평`:''}</b><span class="pill st-0">${esc(tierOf(s)[1])} · ${esc(manwon(tierOf(s)[2]))}</span></span>
      <span class="a">요청 ${esc(nameOf(s.createdBy))} · 희망 ${esc(prefLbl(s))}${s.occupied?' · '+esc(occLbl(s)):''}</span>
      ${s.timeNote?`<span class="a">시간 비고 · <b>${esc(s.timeNote)}</b></span>`:''}
      <span class="a">${esc(workShort(s)||'작업 내용 미입력')}</span>
      <span class="a wait-age">${s.createdAt?`<b>${esc(agoLbl(s.createdAt))}</b> 배정 대기`:''}${s.teamNotifiedAt?` · ${esc(teamSentLbl(s))}`:''}</span>
    </button>
    ${S.offline?'':`<div class="team-kakao"><button type="button" class="btn ghost" data-team="${esc(s._id)}">현장팀 단톡방에 카톡 알림${s.teamNotifiedAt?' 다시':''}</button></div>`}
    ${crewMe?`<div class="rec claim"><span class="rec-l">제가 갈게요</span>${mine.length
        ? mine.slice(0,3).map((o,i)=>`<button type="button" class="btn ${i===0?'primary':''}" data-claim="${esc(s._id)}" data-date="${esc(o.d)}" data-slot="${esc(o.slot)}">${esc(whenLbl(o.d, o.slot))}</button>`).join('')
        : `<span class="guide">${monthUnits(S.email, thisMonth(), s._id)>=SUP_LIMIT?`이번 달 한도(종일 기준 ${SUP_LIMIT}일)가 찼습니다.`:'희망 날짜에 제 일정이 비어 있지 않습니다.'}</span>`}
      <button type="button" class="linkish" data-sopen="${esc(s._id)}">다른 날짜</button></div>`:''}
    ${recs.length||(assign&&!crewMe)?`<div class="rec"><span class="rec-l">아무도 안 잡으면 배정</span>${recs.length?recs.map((r,i)=>r.opts.length
        ?`<button type="button" class="btn" data-assign="${esc(s._id)}" data-who="${esc(r.m.email)}" data-date="${esc(r.opts[0].d)}" data-slot="${esc(r.opts[0].slot)}" title="이번 달 ${dayTxt(r.month)} / ${SUP_LIMIT}일">${esc(proName(r.m.email))} · ${esc(whenLbl(r.opts[0].d, r.opts[0].slot))}</button>`
        :`<button type="button" class="btn" disabled title="${r.limitHit?'이번 달 한도가 찼습니다':'희망 날짜에 일정이 꽉 찼습니다'}">${esc(proName(r.m.email))} · ${r.limitHit?`한도 ${SUP_LIMIT}일 참`:'일정 꽉 참'}</button>`).join('')
      :'<span class="guide">직원 명단에 현장팀(부서에 \'현장\')이 없습니다.</span>'}
      <button type="button" class="linkish" data-sopen="${esc(s._id)}">다른 사람·날짜</button></div>`:''}
  </div>`;
}
/** 일정 한 줄 (날짜별 묶음 안) */
function srowHTML(s, opt={}){
  const un = openUnf(s).length;
  return `<button type="button" class="srow" data-sopen="${esc(s._id)}">
    <span class="sl">${esc(!s.workDate ? '배정 전' : opt.date ? dayLbl(s.workDate) : SLOT[workSlotOf(s)])}</span>
    <span class="sm"><b>${esc(supTitle(s))}${s.pyeong?` · ${esc(s.pyeong)}평`:''}</b><small>${esc([proName(s.assigneeEmail)||'배정 전', '요청 '+nameOf(s.createdBy), tierOf(s)[1], s.timeNote].filter(Boolean).join(' · '))}</small></span>
    <span class="sr">${occHTML(s)}${s.change?'<span class="flag hot">조정 요청</span>':''}${un?`<span class="flag hot">미마감 ${un}</span>`:''}${supPill(s)}${opt.amt?`<b class="amt">${supAmt(s)?won(supAmt(s))+'원':'0원'}</b>`:''}</span>
  </button>`;
}
function supHeadHTML(title, sub){
  return `<div class="page-row"><h1 class="page">${title}</h1></div>
    ${sub?`<p class="sub">${sub}</p>`:''}`;
}
function supBodyGuard(){
  if(!S.loaded) return `<div class="empty"><h3>불러오는 중입니다</h3></div>`;
  if(S.supOffline) return `<div class="empty"><h3>마감 지원 데이터베이스가 아직 없습니다</h3><p>관리자가 Supabase SQL Editor 에 <b>support.sql</b>을 한 번 실행해야 합니다.</p></div>`;
  return '';
}
function bindSupCommon(){
  app.querySelectorAll('[data-act="snew"]').forEach(b=>b.addEventListener('click',()=>go('sedit')));
  app.querySelectorAll('[data-sopen]').forEach(el=>{
    el.addEventListener('click',()=>go('sdoc',el.dataset.sopen));
    el.addEventListener('keydown',e=>{ if(e.key==='Enter') go('sdoc',el.dataset.sopen); });
  });
  app.querySelectorAll('[data-assign]').forEach(b=>b.addEventListener('click',e=>{ e.stopPropagation(); b.disabled = true; assignSupport(b.dataset.assign, b.dataset.who, b.dataset.date, b.dataset.slot); }));
  app.querySelectorAll('[data-claim]').forEach(b=>b.addEventListener('click',e=>{ e.stopPropagation(); claimSupport(b.dataset.claim, b.dataset.date, b.dataset.slot); }));
  app.querySelectorAll('[data-team]').forEach(b=>b.addEventListener('click',()=>sendTeamKakao([S.supports.find(x=>x._id===b.dataset.team)].filter(Boolean))));
  app.querySelectorAll('[data-arrive]').forEach(b=>b.addEventListener('click',()=>{ const s = S.supports.find(x=>x._id===b.dataset.arrive); if(s) checkArrive(s); }));
  app.querySelectorAll('[data-leave-go]').forEach(b=>b.addEventListener('click',()=>{ S.doneOpen = true; go('sdoc', b.dataset.leaveGo); S.doneOpen = true; render(); app.querySelector('#done-f')?.scrollIntoView({block:'center'}); }));
  app.querySelectorAll('[data-unf-go]').forEach(b=>b.addEventListener('click',()=>{ go('sdoc', b.dataset.unfGo); const t = app.querySelector('#unf-t'); t?.scrollIntoView({block:'center'}); t?.focus(); }));
}

/* 마감 지원 · 오늘 (첫 화면): 보는 사람에 따라 먼저 볼 것이 다르다 */
function renderSupport(){
  const all = S.supports, live = all.filter(supLive), assign = canAssign(), me = S.email;
  const byNew = (a,b) => String(b.createdAt||'').localeCompare(String(a.createdAt||''));
  const wait = live.filter(s=>supStage(s)==='배정 대기').sort(byNew).reverse();
  const sched = live.filter(s=>supStage(s)==='배정 완료').sort((a,b)=>String(a.workDate).localeCompare(String(b.workDate)) || workSlotOf(a).localeCompare(workSlotOf(b)));
  // 현장팀: 오늘(또는 지난 날인데 아직 퇴거 안 한) 내 현장
  const mineToday = sched.filter(s=>s.assigneeEmail===me && (s.workDate===todayStr() || (s.workDate<todayStr()) || supWorking(s)));
  const mineNext = sched.filter(s=>s.assigneeEmail===me && !mineToday.includes(s));
  const changes = sched.filter(s=>s.change && s.change.by!==me && (assign || s.createdBy===me || s.assigneeEmail===me));
  // 요청한 사람: 내 요청 중 손이 가야 하는 것 (미마감 받음 · 작업 불가)
  const myReq = all.filter(s=>s.createdBy===me || contactEmailsOf(s).includes(me) || toArr(s.contactEmails).includes(me));
  const myUnf = myReq.filter(s=>openUnf(s).some(x=>x.sentAt));
  const myNg = myReq.filter(s=>supStage(s)===SUP_NG && !s.ngSeen);
  const myOpen = myReq.filter(s=>supLive(s) && supStage(s)!=='작업 완료');
  const ngAll = assign ? all.filter(s=>supStage(s)===SUP_NG && !s.ngSeen) : [];
  const guard = supBodyGuard();
  const crewMe = isCrew();
  const week = sched.filter(s=>s.workDate>=todayStr() && s.workDate<addDays(todayStr(),7));
  // 숫자 칸을 누르면 그 현장들을 바로 아래에 보여 준다 (2026-12-03). 줄을 누르면 그 현장이 열린다.
  const byDate = (x,y) => String(x.workDate||'9').localeCompare(String(y.workDate||'9'));
  const KPI = [['wait','배정 대기',wait], ['week','앞으로 7일 예정',week], ['work','지금 작업 중',sched.filter(supWorking)], ['mine','내 요청 진행 중',[...myOpen].sort(byDate)]];
  const kpiSel = KPI.find(x=>x[0]===S.supKpi);
  app.innerHTML = `
    <div class="only-m mhead"><small>${todayLabel()}${S.me.name?' · '+esc(S.me.name)+'님':''}</small><h2>현장팀 마감 지원</h2></div>
    ${supHeadHTML('<span class="hide-m">현장팀 마감 지원</span>', `현장 마감 작업을 현장팀에 요청하는 곳입니다. 4시간 이내 ${manwon(SUP_TIERS[0][2])}, 종일 ${manwon(SUP_TIERS[1][2])}이며 요청한 현장의 비용으로 잡힙니다. 요청이 올라오면 현장팀이 알림을 보고 먼저 잡고, 아무도 안 잡으면 본부장이 배정합니다.${canSeeLimit()?` 현장팀 한 사람은 한 달에 종일 기준 ${SUP_LIMIT}일까지 지원합니다.`:''}`)}
    ${guard || `
    ${crewMe?`<section class="ssec"><div class="ssec-head"><h2>오늘 내 현장 <span>${mineToday.length}건</span></h2><div style="min-width:200px">${meterHTML(me)}</div></div>
      ${mineToday.length?`<div class="today">${mineToday.map(todayCardHTML).join('')}</div>`:'<p class="guide">오늘 배정된 현장이 없습니다.</p>'}
      ${mineNext.length?`<h2 style="font-size:14px;margin:4px 0 8px">다음 일정 <span>${mineNext.length}건</span></h2>${mineNext.slice(0,6).map(s=>srowHTML(s,{date:true})).join('')}`:''}</section>`:''}
    ${changes.length?`<section class="ssec"><h2>일정 조정 요청 <span>${changes.length}건 · 답해 주세요</span></h2><div class="scards">${changes.map(s=>`<button type="button" class="scard scard-main" data-sopen="${esc(s._id)}">
      <span class="t"><b>${esc(supTitle(s))}</b><span class="flag hot">조정 요청</span></span>
      <span class="a">${esc(nameOf(s.change.by))} · ${esc(whenLbl(s.workDate, workSlotOf(s)))} → <b>${esc(whenLbl(s.change.date, s.change.slot))}</b></span>
      <span class="a">${esc(s.change.reason||'')}</span></button>`).join('')}</div></section>`:''}
    ${(myUnf.length||myNg.length||ngAll.length)?`<section class="ssec"><h2>확인해 주세요</h2>${[...new Set([...myNg, ...ngAll, ...myUnf])].map(s=>srowHTML(s,{date:true})).join('')}</section>`:''}
    ${!crewMe?`<div class="kpis">
      ${KPI.map(([k,l,list])=>`<button type="button" class="kpi" data-kpi="${k}" aria-pressed="${S.supKpi===k}"><small>${l}</small><strong>${list.length}<em>건</em></strong></button>`).join('')}
    </div>
    ${kpiSel?`<section class="ssec kpi-list" id="kpi-list"><div class="ssec-head"><h2>${kpiSel[1]} <span>${kpiSel[2].length}건</span></h2><button type="button" class="linkish" data-kpi-close>닫기</button></div>
      ${kpiSel[2].length?kpiSel[2].map(s=>srowHTML(s,{date:true})).join(''):'<p class="guide">해당하는 현장이 없습니다.</p>'}</section>`:''}`:''}
    <section class="ssec"><div class="ssec-head"><h2>${crewMe?'잡을 수 있는 요청':'배정 대기'} <span>${wait.length}건${crewMe&&wait.length?' · 먼저 누른 분이 맡습니다':''}</span></h2>${wait.length>1 && !S.offline && assign?`<button type="button" class="btn" data-act="team-all">배정 대기 ${wait.length}건 한 번에 단톡방 알림</button>`:''}</div>
      ${wait.length?`<div class="scards">${wait.map(s=>waitCardHTML(s, assign)).join('')}</div>`:`<p class="guide">${crewMe?'지금 잡을 수 있는 요청이 없습니다.':'배정을 기다리는 요청이 없습니다.'}</p>`}</section>
    ${sched.filter(supWorking).length?`<section class="ssec"><h2>지금 작업 중 <span>${sched.filter(supWorking).length}건</span></h2>${sched.filter(supWorking).map(s=>srowHTML(s,{date:true})).join('')}</section>`:''}
    ${!crewMe && myOpen.length?`<section class="ssec"><h2>내 요청 <span>${myOpen.length}건</span></h2>${myOpen.sort((a,b)=>String(a.workDate||'9').localeCompare(String(b.workDate||'9'))).map(s=>srowHTML(s,{date:true})).join('')}</section>`:''}
    <p class="guide"><button type="button" class="linkish" data-goto="ssched">전체 일정 보기</button> · <button type="button" class="linkish" data-goto="smonth">${canSeeLimit()?'월별 비용 · 현장팀 한도':'내 현장 비용'}</button></p>`}`;
  bindSupCommon();
  app.querySelector('[data-act="team-all"]')?.addEventListener('click',()=>sendTeamKakao(wait));
  app.querySelectorAll('[data-kpi]').forEach(b=>b.addEventListener('click',()=>{ S.supKpi = S.supKpi===b.dataset.kpi ? null : b.dataset.kpi; render(); app.querySelector('#kpi-list')?.scrollIntoView({behavior:'smooth', block:'nearest'}); }));
  app.querySelector('[data-kpi-close]')?.addEventListener('click',()=>{ S.supKpi = null; render(); });
  app.querySelectorAll('[data-goto]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.goto)));
}

/* 마감 지원 · 일정 (날짜별) */
function renderSupSched(){
  const live = S.supports.filter(supLive).filter(s=>supStage(s)!=='배정 대기');
  const from = addDays(todayStr(), -7);
  const list = live.filter(s=>s.workDate>=from && (supStage(s)!=='작업 완료' || s.workDate>=todayStr()))
    .sort((a,b)=>String(a.workDate).localeCompare(String(b.workDate)) || workSlotOf(a).localeCompare(workSlotOf(b)));
  const days_ = [...new Set(list.map(s=>s.workDate))];
  const guard = supBodyGuard();
  app.innerHTML = `${supHeadHTML('마감 지원 일정', '배정된 현장을 날짜별로 봅니다. 지난 날짜는 아직 작업 완료가 안 된 것만 남습니다.')}
    ${guard || (days_.length ? days_.map(d=>{ const t = d===todayStr();
      return `<div class="dgroup"><h3 class="${t?'is-today':''}">${t?'오늘 · ':''}${esc(dayLbl(d))}<em>${list.filter(s=>s.workDate===d).length}건</em></h3>${list.filter(s=>s.workDate===d).map(s=>srowHTML(s)).join('')}</div>`; }).join('')
      : '<div class="empty"><h3>예정된 지원이 없습니다</h3><p>배정되면 여기에 날짜별로 보입니다.</p></div>')}`;
  bindSupCommon();
}

/* 마감 지원 · 월별 (비용 · 현장팀 한도 · 지난 지원) */
function renderSupMonth(){
  const all = S.supports, live = all.filter(supLive);
  const m = S.supMonth || thisMonth(), mLabel = `${+m.slice(5)}월`;
  const months = [...new Set([thisMonth(), ...all.map(s=>String(s.workDate||'').slice(0,7)).filter(Boolean)])].sort().reverse().slice(0,12);
  const monthL = live.filter(s=>supStage(s)!=='배정 대기' && String(s.workDate||'').startsWith(m));
  const crewRows = crew().map(c=>{ const l = monthL.filter(s=>s.assigneeEmail===c.email);
    return {c, half:l.filter(s=>s.tier!=='full').length, full:l.filter(s=>s.tier==='full').length, amt:l.reduce((a,s)=>a+supAmt(s),0)}; });
  const reqMap = new Map(); monthL.forEach(s=>{ const k = s.createdBy||''; const r = reqMap.get(k)||{k, n:0, amt:0}; r.n++; r.amt+=supAmt(s); reqMap.set(k,r); });
  const reqRows = [...reqMap.values()].sort((a,b)=>b.amt-a.amt);
  const past = all.filter(s=>(supStage(s)==='작업 완료' || !supLive(s)) && String(s.workDate||s.createdAt||'').startsWith(m))
    .sort((a,b)=>String(b.workDate||b.createdAt).localeCompare(String(a.workDate||a.createdAt)));
  const guard = supBodyGuard();
  app.innerHTML = `${supHeadHTML('월별 · 현장팀 한도', `현장팀 한 사람은 한 달에 종일 기준 ${SUP_LIMIT}일(4시간은 0.5일)까지 지원합니다. 한도가 차면 그달에는 더 배정되지 않습니다.`)}
    ${guard || `
    <div style="margin-bottom:14px">${segHTML('smonth', months.map(x=>[x, `${+x.slice(5)}월`]), m)}</div>
    <section class="ssec"><h2>${mLabel} 현장팀 한도</h2>
      <div class="crewlim">${crew().length?crew().map(c=>`<div><div class="nm"><b>${esc(proName(c.email))}</b>${monthUnits(c.email, m)>=SUP_LIMIT?'<span class="limit">마감</span>':''}</div>${meterHTML(c.email, m)}</div>`).join(''):'<p class="guide">직원 명단에 현장팀이 없습니다.</p>'}</div></section>
    <div class="kpis k3">
      <div class="kpi"><small>${mLabel} 지원</small><strong>${monthL.length}<em>건</em></strong></div>
      <div class="kpi"><small>${mLabel} 지원 비용</small><strong>${won(monthL.reduce((a,s)=>a+supAmt(s),0))}<em>원</em></strong></div>
      <div class="kpi"><small>작업 불가</small><strong>${all.filter(s=>supStage(s)===SUP_NG && String(s.workDate||s.createdAt||'').startsWith(m)).length}<em>건</em></strong></div>
    </div>
    <div class="scols">
      <section class="ssec"><h2>${mLabel} 현장팀별</h2>
        <div class="tbl-wrap"><table class="ledger"><thead><tr><th>현장팀</th><th class="num">4시간</th><th class="num">종일</th><th class="num">금액(원)</th></tr></thead><tbody>
        ${crewRows.length?crewRows.map(r=>`<tr><td><b>${esc(proName(r.c.email))}</b></td><td class="num" data-c="hide">${r.half||''}</td><td class="num" data-c="hide">${r.full||''}</td><td class="num">${r.amt?won(r.amt):''}</td></tr>`).join(''):'<tr><td colspan="4" class="guide">현장팀이 없습니다.</td></tr>'}
        </tbody></table></div></section>
      <section class="ssec"><h2>${mLabel} 요청한 사람별</h2>
        <div class="tbl-wrap"><table class="ledger"><thead><tr><th>요청</th><th class="num">건수</th><th class="num">금액(원)</th></tr></thead><tbody>
        ${reqRows.length?reqRows.map(r=>`<tr><td><b>${esc(nameOf(r.k))}</b></td><td class="num" data-c="hide">${r.n}</td><td class="num">${won(r.amt)}</td></tr>`).join(''):'<tr><td colspan="3" class="guide">이 달 지원이 없습니다.</td></tr>'}
        </tbody></table></div></section>
    </div>
    <section class="ssec"><h2>${mLabel} 지난 지원 <span>${past.length}건</span></h2>${past.length?past.map(s=>srowHTML(s,{date:true})).join(''):'<p class="guide">아직 끝난 지원이 없습니다.</p>'}</section>`}`;
  bindSupCommon();
  app.querySelectorAll('[data-seg="smonth"]').forEach(b=>b.addEventListener('click',()=>{ S.supMonth = b.dataset.v; renderSupMonth(); }));
}

/* 마감 지원 · 내 현장 비용 (요청하는 디자이너용). 한도·다른 사람 금액은 보이지 않고, 내가 요청한 현장만 모아 본다 (2026-11-26). */
function renderSupMyCost(){
  const me = S.email, mineAll = S.supports.filter(s=>s.createdBy===me);
  const monthOf = s => String(s.workDate||s.createdAt||'').slice(0,7);
  const m = S.supMonth || thisMonth(), mLabel = `${+m.slice(5)}월`;
  const months = [...new Set([thisMonth(), ...mineAll.map(monthOf).filter(Boolean)])].sort().reverse().slice(0,12);
  const inM = mineAll.filter(s=>supStage(s)!=='배정 대기' && monthOf(s)===m);
  const billed = inM.filter(s=>supAmt(s)>0);
  const done = billed.filter(s=>supStage(s)==='작업 완료'), planned = billed.filter(s=>supStage(s)!=='작업 완료');
  const sum = l => l.reduce((a,s)=>a+supAmt(s),0);
  const zero = inM.filter(s=>!supAmt(s));
  const byDate = (a,b)=>String(a.workDate||'').localeCompare(String(b.workDate||''));
  const guard = supBodyGuard();
  app.innerHTML = `${supHeadHTML('내 현장 비용', `내가 요청한 마감 지원이 내 현장 비용으로 잡힙니다. 4시간 이내 ${manwon(SUP_TIERS[0][2])}, 종일 ${manwon(SUP_TIERS[1][2])}이며, 취소·작업 불가는 0원입니다.`)}
    ${guard || `
    <div style="margin-bottom:14px">${segHTML('smonth', months.map(x=>[x, `${+x.slice(5)}월`]), m)}</div>
    <div class="kpis k3">
      <div class="kpi"><small>${mLabel} 내 현장 비용</small><strong>${won(sum(billed))}<em>원</em></strong></div>
      <div class="kpi"><small>작업 완료</small><strong>${done.length}<em>건 · ${won(sum(done))}원</em></strong></div>
      <div class="kpi"><small>예정</small><strong>${planned.length}<em>건 · ${won(sum(planned))}원</em></strong></div>
    </div>
    <section class="ssec"><h2>${mLabel} 비용 잡힌 현장 <span>${billed.length}건</span></h2>${billed.length?billed.sort(byDate).map(s=>srowHTML(s,{date:true, amt:true})).join(''):'<p class="guide">이 달에 비용이 잡힌 현장이 없습니다.</p>'}</section>
    ${zero.length?`<section class="ssec"><h2>0원 처리 <span>취소 · 작업 불가 ${zero.length}건</span></h2>${zero.sort(byDate).map(s=>srowHTML(s,{date:true, amt:true})).join('')}</section>`:''}
    <p class="guide">배정 대기 중인 요청은 날짜가 정해지면 여기에 들어옵니다. 작업 시간이 달라지면 현장팀이 완료할 때 실제 시간으로 고치고, 금액도 따라 바뀝니다.</p>`}`;
  bindSupCommon();
  app.querySelectorAll('[data-seg="smonth"]').forEach(b=>b.addEventListener('click',()=>{ S.supMonth = b.dataset.v; renderSupMyCost(); }));
}

/* 마감 지원 요청 / 수정 */
function supDateChoices(cur){
  const out = []; let d = todayStr();
  while(out.length<14){ d = addDays(d,1); out.push(d); }  // 앞으로 2주, 일요일 포함
  toArr(cur).forEach(x=>{ if(!out.includes(x)) out.unshift(x); });
  return out.sort();
}
const chipsHTML = (name, vals, cur, type, cls='') => `<div class="chips ${cls}">${vals.map(([v,l])=>`<label class="chip"><input type="${type}" name="${name}" value="${esc(v)}" ${(type==='radio'?cur===v:toArr(cur).includes(v))?'checked':''}><span>${l}</span></label>`).join('')}</div>`;
function renderSupEdit(){
  const editing = S.id ? S.supports.find(x=>x._id===S.id) : null;
  const me = myMember();
  const reopen = editing && supStage(editing)===SUP_NG;
  const s = reopen ? {...editing, prefDates:[]} : editing || {tier:'half', prefSlot:'any', contact:[me?.name||S.me.name, me?.phone].filter(Boolean).join(' '), prefDates:[]};
  const crewFull = crew().length && crew().every(c=>monthUnits(c.email, thisMonth())>=SUP_LIMIT);
  app.innerHTML = `
    <div class="back"><button class="btn ghost" data-act="cancel">← ${editing?'요청 기록으로':'마감 지원으로'}</button></div>
    <h1 class="page">${reopen?'다시 요청':editing?'마감 지원 요청 수정':'현장팀 마감 지원 요청'}</h1>
    ${reopen?`<div class="ng-note" style="margin-bottom:4px"><b>작업 불가였던 현장 · ${esc(editing.ngReason||'')}</b><span>${esc(editing.ngNote||'')} 날짜를 다시 고르고 저장하면 배정 대기로 올라갑니다.</span></div>`:''}
    <p class="sub">${editing?esc(s.no||''):'단톡방에 올리던 양식을 여기서 씁니다. 저장하면 본부장 화면 배정 대기에 올라가고 휴대폰 알림이 갑니다.'}</p>
    ${crewFull?`<div class="ng-note"><b>${canSeeLimit()?'이번 달 현장팀 한도가 모두 찼습니다':'이번 달 현장팀 일정이 모두 찼습니다'}</b><span>요청은 남길 수 있지만 다음 달 날짜로 배정됩니다. 급하면 본부장님께 먼저 말씀해 주세요.</span></div>`:''}
    <form id="sfrm" novalidate>
      <section class="form-sec"><h2><i>1.</i>현장</h2><div class="grid">
        <div class="fld wide"><span class="lbl">고객 거주 <span class="guide" style="font-weight:400">· 꼭 골라 주세요. 현장팀이 소음·출입·보양을 미리 준비합니다</span></span>${chipsHTML('s_occ', OCCUPIED, s.occupied||'', 'radio', 'big')}</div>
        <div class="fld wide"><label for="s_address">현장 주소</label><input type="text" id="s_address" value="${esc(s.address||'')}" placeholder="예: 서울시 강서구 화곡로13길 107, 110동 101호" autocomplete="off"></div>
        <div class="fld"><label for="s_pyeong">평수</label><input type="number" id="s_pyeong" inputmode="numeric" value="${esc(s.pyeong||'')}" placeholder="49"></div>
        <div class="fld hide-m"><span class="lbl">&nbsp;</span></div>
        <div class="fld"><label for="s_gate">공동현관 비밀번호</label><input type="text" id="s_gate" value="${esc(s.gateCode||'')}" placeholder="예: 101열쇠 8940열쇠" autocomplete="off"></div>
        <div class="fld"><label for="s_door">세대현관 비밀번호</label><input type="text" id="s_door" value="${esc(s.doorCode||'')}" placeholder="임시 비밀번호" autocomplete="off"></div>
        <div class="fld"><label for="s_contact">현장 담당자 · 연락처</label><input type="text" id="s_contact" value="${esc(s.contact||'')}" placeholder="이름 010-0000-0000"><span class="hint">현장팀 진입·퇴거, 미마감 알림이 이 분께 갑니다.</span></div>
        <div class="fld"><label for="s_contact2">함께 받을 사람 (선택)</label><input type="text" id="s_contact2" value="${esc(s.contact2||'')}" placeholder="이름 010-0000-0000"></div>
      </div></section>
      <section class="form-sec"><h2><i>2.</i>일정 · 시간</h2>
        <div class="grid">
          <div class="fld wide"><span class="lbl">작업 시간</span>${chipsHTML('s_tier', SUP_TIERS.map(([v,l,a])=>[v,`${l} · ${manwon(a)}`]), s.tier, 'radio', 'big')}<span class="hint">요청한 현장의 비용으로 잡힙니다. 하다가 길어지면 완료할 때 실제 시간으로 고칩니다.</span></div>
          <div class="fld wide"><span class="lbl">가능한 날짜 <span class="guide" style="font-weight:400">· 여러 개 고르면 그중 비는 날로 배정합니다</span></span>${chipsHTML('s_dates', supDateChoices(s.prefDates).map(d=>[d,dayLbl(d)]), s.prefDates, 'checkbox')}</div>
          <div class="fld wide" id="s_slotbox"><span class="lbl">시간대 (4시간 작업)</span>${chipsHTML('s_slot', PREF_SLOT, s.prefSlot||'any', 'radio')}<span class="hint">오전은 9시~13시, 오후는 13시~18시 사이에 4시간 안팎입니다.</span></div>
          <div class="fld wide"><label for="s_tnote">시간 비고 <span class="guide" style="font-weight:400">· 정해진 시간이 있으면</span></label><input type="text" id="s_tnote" value="${esc(s.timeNote||'')}" placeholder="예: 오후 2시 이후 출입 가능"><span class="hint">고객 재택 시간, 엘리베이터 예약, 소음 가능 시간처럼 꼭 지켜야 하는 시간을 적어 주세요.</span></div>
        </div></section>
      <section class="form-sec"><h2><i>3.</i>작업 내용</h2>
        <div class="grid">
          <div class="fld wide"><label for="s_work">작업 내용 <span class="guide" style="font-weight:400">· 위치 · 수량 · 자재 있는 곳까지 자세히</span></label><textarea id="s_work" class="work" placeholder="한 줄에 하나씩 쓰면 현장팀이 하나씩 확인하기 좋습니다.&#10;&#10;예)&#10;거실 분전함 커버 고정 (커버는 신발장 안에 있음)&#10;주방 발코니 장내부 노출 콘센트 2구 시공&#10;안방 욕실 우수관 커버 2개 · 자재 현장 보관&#10;현관 스위치 수평 맞추기">${esc(workText(s))}</textarea></div>
          <div class="fld wide"><label for="s_note">전달할 말 (선택)</label><textarea id="s_note" placeholder="예: 고객님이 오후에 잠깐 들르실 수 있음, 주차는 지하 2층 방문 차량 자리">${esc(s.note||'')}</textarea></div>
        </div></section>
      <div class="save-bar">
        <button type="button" class="btn" data-act="cancel">취소</button>
        <button type="submit" class="btn primary" id="s-save">${reopen?'다시 요청 보내기':editing?'변경 내용 저장':'요청 보내기'}</button>
      </div>
    </form>`;
  const frm = app.querySelector('#sfrm');
  const slotVis = () => { frm.querySelector('#s_slotbox').hidden = frm.querySelector('[name="s_tier"]:checked')?.value==='full'; };
  frm.addEventListener('change', slotVis); slotVis();
  app.querySelectorAll('[data-act="cancel"]').forEach(b=>b.onclick=()=>editing?go('sdoc',editing._id):go('support'));
  frm.addEventListener('submit', async e=>{
    e.preventDefault();
    if(S.offline || S.supOffline){ toast('데이터베이스에 연결되지 않아 저장할 수 없습니다.'); return; }
    const v = id => frm.querySelector('#'+id).value.trim();
    const d = {address:v('s_address'), pyeong:parseNum(v('s_pyeong')), gateCode:v('s_gate'), doorCode:v('s_door'), contact:v('s_contact'), contact2:v('s_contact2'),
      occupied:frm.querySelector('[name="s_occ"]:checked')?.value||'',
      prefDates:[...frm.querySelectorAll('[name="s_dates"]:checked')].map(x=>x.value).sort(),
      tier:frm.querySelector('[name="s_tier"]:checked')?.value||'half',
      prefSlot:frm.querySelector('[name="s_slot"]:checked')?.value||'any',
      timeNote:v('s_tnote'), work:frm.querySelector('#s_work').value.replace(/\s+$/,''), items:[], itemsEtc:'', note:v('s_note')};
    if(d.tier==='full') d.prefSlot = 'any';
    d.contactEmails = contactEmailsOf(d);
    if(!d.occupied){ toast('고객 거주 여부를 골라 주세요.'); frm.querySelector('[name="s_occ"]').closest('.fld').scrollIntoView({block:'center'}); return; }
    if(!d.address){ toast('현장 주소를 적어 주세요.'); frm.querySelector('#s_address').focus(); return; }
    if(!d.work.trim()){ toast('작업 내용을 적어 주세요.'); frm.querySelector('#s_work').focus(); return; }
    const btn = frm.querySelector('#s-save'); btn.disabled = true; btn.textContent = '저장 중…';
    try{
      if(reopen){
        Object.assign(d, {stage:'배정 대기', assigneeEmail:null, workDate:null, workSlot:null, arriveAt:null, leaveAt:null, ngSeen:true, change:null,
          ngLast:{reason:editing.ngReason, note:editing.ngNote, by:editing.ngBy, at:editing.ngAt}, reopenedAt:new Date().toISOString(), teamNotifiedAt:null});
        await api.supUpdate(editing._id, [{at:new Date().toISOString(), by:S.email, kind:'stage', text:'다시 요청 (작업 불가 뒤) · 희망 '+(d.prefDates.map(dayLbl).join(', ')||'날짜 무관')}], d);
        toast('다시 요청했습니다. 배정 대기에 올라갑니다.'); go('sdoc', editing._id);
      }
      else if(editing){ await api.supUpdate(editing._id, [{at:new Date().toISOString(), by:S.email, kind:'note', text:'요청 내용 수정'}], d); toast('저장했습니다.'); go('sdoc', editing._id); }
      else{
        Object.assign(d, {no:nextSupNo(), stage:'배정 대기', createdBy:S.email, createdAt:new Date().toISOString(), log:[{at:new Date().toISOString(), by:S.email, kind:'stage', text:'요청'}]});
        const id = await api.supInsert(d);
        toast(`${d.no} 마감 지원을 요청했습니다.`); go('sdoc', id);
      }
    }catch(_){ btn.disabled = false; btn.textContent = editing?'변경 내용 저장':'요청 보내기'; toast('저장하지 못했습니다. 인터넷 연결을 확인해 주세요.'); }
  });
}

/* 마감 지원 기록 */
function adjFormHTML(s, direct){
  const slots = [['am','오전'],['pm','오후'],['full','종일']];
  return `<form class="form-sec adj" id="adj-f"><h2>일정 조정</h2>
    <p class="guide">${direct?'배정하는 사람이 바꾸면 바로 적용되고, 현장팀과 요청자에게 알림이 갑니다.':`${s.createdBy===S.email?'현장팀':'요청한 담당자'}에게 알림이 가고, 수락하면 바뀝니다. 그날 일정이 꽉 차 있으면 본부장님이 다시 배정합니다.`}</p>
    <div class="grid">
      <div class="fld"><label for="adj-d">바꿀 날짜</label><input type="date" id="adj-d" min="${todayStr()}" value="${esc(s.workDate||'')}"></div>
      <div class="fld"><span class="lbl">시간대</span>${chipsHTML('adj-s', slots, workSlotOf(s), 'radio')}<span class="hint" id="adj-hint"></span></div>
      <div class="fld wide"><label for="adj-r">이유</label><textarea id="adj-r" placeholder="예: 고객 입주 청소가 목요일 오전이라 오후로 부탁드립니다"></textarea></div>
    </div>
    <div class="note-row" style="margin-top:10px"><button type="button" class="btn" data-act="adj-close">닫기</button><button type="submit" class="btn primary">${direct?'바로 바꾸기':'조정 요청 보내기'}</button></div>
  </form>`;
}
/** 퇴거 · 작업 완료: 진입·퇴거 시각, 실제 작업 시간, 미마감 확인 */
function doneFormHTML(s){
  const crewSide = s.assigneeEmail===S.email;
  const un = openUnf(s);
  return `<form class="form-sec adj" id="done-f"><h2>${crewSide?'퇴거 체크 · 작업 완료':'작업 완료'}</h2>
    <p class="guide">${crewSide?'퇴거 시각을 남기면 작업 완료로 저장되고, 현장 담당자에게 알림이 갑니다.':'현장팀이 체크하지 못했을 때 대신 남깁니다.'}</p>
    <div class="tpick" style="margin-top:10px">
      <div class="fld"><label for="done-a">진입 시각</label><input type="time" id="done-a" value="${esc(hm(s.arriveAt))}"></div>
      <div class="fld"><label for="done-l">퇴거 시각</label><input type="time" id="done-l" value="${esc(nowHM())}"></div>
    </div>
    <div class="grid" style="margin-top:12px">
      <div class="fld wide"><span class="lbl">실제 작업 시간</span>${chipsHTML('done-t', SUP_TIERS.map(([v,l,a])=>[v,`${l} · ${manwon(a)}`]), s.tier, 'radio', 'big')}<span class="hint" id="done-hint">요청한 시간(${esc(tierOf(s)[1])})과 다르면 금액이 바뀌고, 요청한 담당자에게 알림이 갑니다.</span></div>
      <div class="fld wide"><span class="lbl">미마감</span><span class="hint" style="font-size:13px;color:var(--ink)">${un.length?`미마감 ${un.length}건이 함께 전달됩니다: ${esc(un.map(x=>x.text).join(' · '))}`:'남은 미마감이 없습니다. 남은 게 있으면 닫고 아래 미마감에 먼저 적어 주세요.'}</span></div>
      <div class="fld wide"><label for="done-n">남길 말 (선택)</label><textarea id="done-n" placeholder="예: 우수관 커버 자재가 1개뿐이라 1개만 시공"></textarea></div>
    </div>
    <div class="note-row" style="margin-top:10px"><button type="button" class="btn" data-act="done-close">닫기</button><button type="submit" class="btn primary">${crewSide?'퇴거 · 작업 완료 저장':'작업 완료 저장'}</button></div>
  </form>`;
}
function ngFormHTML(s){
  return `<form class="form-sec ng-box" id="ng-f"><h2>작업 불가 현장으로 체크</h2>
    <p class="guide">요청한 담당자와 배정하는 분께 알림이 갑니다. 비용에 잡히지 않고, 한 달 한도에서도 빠집니다. 요청한 분이 날짜를 다시 잡아 '다시 요청'할 수 있습니다.</p>
    <div class="grid" style="margin-top:10px">
      <div class="fld wide"><span class="lbl">이유</span>${chipsHTML('ng-r', NG_REASONS.map(x=>[x,esc(x)]), '', 'radio', 'big')}</div>
      <div class="fld wide"><label for="ng-n">자세히</label><textarea id="ng-n" placeholder="예: 도착했는데 도배가 아직 안 끝나 콘센트 작업 불가. 도배 끝나면 다시 요청 부탁드립니다"></textarea></div>
    </div>
    <div class="note-row" style="margin-top:10px"><button type="button" class="btn" data-act="ng-close">닫기</button><button type="submit" class="btn primary">작업 불가로 저장</button></div>
  </form>`;
}
/** 현장 담당자에게 카톡·문자로도 알리기 (앱 알림은 트리거가 자동으로 보낸다) */
function supNoticeHTML(s){
  const n = S.supNotice; if(!n || n.id!==s._id) return '';
  const text = n.kind==='arrive' ? arriveMsg(s) : n.kind==='leave' ? leaveMsg(s) : n.kind==='ng' ? ngMsg(s) : unfMsg(s, unfOf(s).filter(x=>n.ids?.includes(x.id)));
  const head = {arrive:`진입 ${hm(s.arriveAt)} 체크했습니다`, leave:`퇴거 ${hm(s.leaveAt)} · 작업 완료`, unf:'미마감 내용을 보냈습니다', ng:'작업 불가로 저장했습니다'}[n.kind];
  const phones = phonesOf(s);
  return `<div class="notify"><div class="notify-txt"><b>${esc(head)}</b><span>현장 담당자 앱에 알림이 갔습니다. 카톡이나 문자로도 바로 알리려면 아래 버튼을 누르세요.</span></div>
    <pre class="notify-msg">${esc(text)}</pre>
    <div class="notify-act">
      <button class="btn primary" data-act="nt-kakao">카톡으로 보내기</button>
      ${phones.map(p=>`<a class="btn" href="${esc(smsHref(p.tel, text))}">문자 · ${esc(p.name)}</a>`).join('')}
      <button class="btn ghost" data-act="nt-close">닫기</button>
    </div></div>`;
}
function unfSecHTML(s, canWrite){
  const list = unfOf(s), unsent = unsentUnf(s), isReqSide = s.createdBy===S.email || toArr(s.contactEmails).includes(S.email) || canAssign();
  if(!list.length && !canWrite) return '';
  return `<section class="sec" id="unf-sec"><h2><i>3.</i>미마감 <span class="guide" style="font-weight:400;font-size:12px">${list.length?`${openUnf(s).length}건 남음 · 전체 ${list.length}건`:'작업하다 못 끝낸 것을 남겨 주세요'}</span></h2>
    ${list.length?`<ul class="unf">${list.map(x=>`<li class="${x.resolvedAt?'ok':''}">
        <div class="ut">${esc(x.text)}</div>
        ${toArr(x.photos).length?`<div class="uph">${toArr(x.photos).map(p=>`<a href="${esc(S.photoUrls[p]||'#')}" target="_blank" rel="noopener"><img data-photo="${esc(p)}" ${S.photoUrls[p]?`src="${esc(S.photoUrls[p])}"`:''} alt="미마감 사진" loading="lazy"></a>`).join('')}</div>`:''}
        <div class="um"><span>${esc(shortDT(x.at))} · ${esc(nameOf(x.by))}${x.sentAt?` · 보냄 ${esc(shortDT(x.sentAt))}`:' · 아직 안 보냄'}${x.resolvedAt?` · 처리 ${esc(nameOf(x.resolvedBy))}`:''}</span>
          <span>${!S.offline && isReqSide && x.sentAt?`<button type="button" data-unf-ok="${esc(x.id)}">${x.resolvedAt?'처리 취소':'처리함'}</button>`:''}${!S.offline && !x.sentAt && x.by===S.email?` <button type="button" data-unf-del="${esc(x.id)}">빼기</button>`:''}</span></div>
      </li>`).join('')}</ul>`:''}
    ${canWrite?`<form class="unf-in" id="unf-f">
      <textarea id="unf-t" placeholder="예: 안방 욕실 우수관 커버 1개 자재 부족으로 미시공 · 자재 오면 다시 방문 필요"></textarea>
      <div class="row"><label class="pick btn ghost"><input type="file" id="unf-p" accept="image/*" multiple><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>사진 붙이기 <span id="unf-pn"></span></label><button type="submit" class="btn">미마감 추가</button></div>
    </form>`:''}
    ${canWrite && unsent.length?`<div class="sendbar"><span>안 보낸 미마감 ${unsent.length}건</span><button type="button" class="btn primary" data-act="unf-send">현장 담당자에게 보내기</button></div>`:''}
  </section>`;
}
function renderSupDoc(){
  const s = S.supports.find(x=>x._id===S.id);
  if(!s){ app.innerHTML = `<div class="empty" style="margin-top:28px"><h3>요청을 찾을 수 없습니다</h3><p>삭제되었거나 아직 불러오는 중입니다.</p><button class="btn" data-act="back">마감 지원으로</button></div>`; app.querySelector('[data-act="back"]').onclick=()=>go('support'); return; }
  const st = supStage(s), si = supStep(s), assign = canAssign() && !S.offline;
  const isAssignee = s.assigneeEmail===S.email, isReq = s.createdBy===S.email, party = isAssignee || isReq;
  const ng = st===SUP_NG;
  const canDone = !S.offline && st==='배정 완료' && (isAssignee || assign || isReq);
  const canArrive = !S.offline && st==='배정 완료' && !s.arriveAt && (isAssignee || assign);
  const canAdj = !S.offline && st==='배정 완료' && !s.change && !s.arriveAt && (party || assign);
  const canNg = !S.offline && (st==='배정 대기' || st==='배정 완료') && (isAssignee || assign || (isCrew() && st==='배정 대기'));
  const canReopen = !S.offline && ng && (isReq || assign);
  const unfWrite = !S.offline && (st==='배정 완료' || st==='작업 완료') && (isAssignee || assign);
  const ch = s.change;
  const canAnswer = ch && !S.offline && ch.by!==S.email && (assign || (ch.by===s.createdBy ? isAssignee : isReq));
  const log = [...(s.log||[])].reverse();
  const claimable = !S.offline && isCrew() && st==='배정 대기';
  const myOpts = claimable ? myClaimOpts(s) : [];
  const recs = assign && supLive(s) && st!=='작업 완료' && !s.arriveAt ? recommend(s) : [];
  const dates = supDates(s);
  const tel = phonesOf(s)[0]?.tel;
  const showNotify = !S.offline && st==='배정 대기' && isReq && !s.reqNotified;
  const showAssignNotify = !S.offline && st==='배정 완료' && s.assignedBy===S.email && !s.assignNotified;
  const stepsHTML = SUP_STAGES.map((x,i)=>`<div class="step ${i<si?'done':''} ${i===si?'cur':''}" role="listitem"><i></i><span>${i+1}. ${esc(x)}</span></div>`).join('');
  const subLine = s.workDate
    ? `작업일 <b>${esc(whenLbl(s.workDate, workSlotOf(s)))}</b> · ${esc(proName(s.assigneeEmail))}${s.arriveAt?` · 진입 <b>${esc(hm(s.arriveAt))}</b>`:''}${s.leaveAt?` → 퇴거 <b>${esc(hm(s.leaveAt))}</b> (${esc(durTxt(s.arriveAt||s.leaveAt, s.leaveAt)||'-')})`:''}`
    : `희망 ${esc(prefLbl(s))}${s.createdAt?` · <b>${esc(agoLbl(s.createdAt))}</b> 배정 대기`:''}${s.teamNotifiedAt?` · ${esc(teamSentLbl(s))}`:''}`;
  app.innerHTML = `
    <div class="back"><button class="btn ghost" data-act="back">← 마감 지원으로</button></div>
    ${supNoticeHTML(s)}
    ${showNotify?`<div class="notify"><div class="notify-txt"><b>단톡방에도 올릴까요?</b><span>본부장님과 현장팀 휴대폰에 앱 알림이 갔습니다. 단톡방에도 남기려면 문구를 보내세요.</span></div>
      <pre class="notify-msg">${esc(supMsg(s))}</pre><div class="notify-act"><button class="btn primary" data-act="sreq-kakao">카톡으로 보내기</button><button class="btn ghost" data-act="sreq-skip">보내지 않음</button></div></div>`:''}
    ${showAssignNotify?`<div class="notify"><div class="notify-txt"><b>배정했습니다</b><span>${esc(proName(s.assigneeEmail))}님과 요청한 ${esc(nameOf(s.createdBy))}님 휴대폰에 앱 알림이 갑니다. 단톡방에도 남기려면 문구를 보내세요.</span></div>
      <pre class="notify-msg">${esc(assignMsg(s))}</pre><div class="notify-act"><button class="btn primary" data-act="sasg-kakao">카톡으로 보내기</button><button class="btn ghost" data-act="sasg-skip">보내지 않음</button></div></div>`:''}
    ${ch?`<div class="notify adj-req"><div class="notify-txt"><b>일정 조정 요청 · ${esc(nameOf(ch.by))}</b>
        <span>${esc(whenLbl(s.workDate, workSlotOf(s)))} → <em class="to">${esc(whenLbl(ch.date, ch.slot))}</em>${ch.slot==='full' && s.tier!=='full'?' · 종일로 바뀌어 30만 원':''}${ch.slot!=='full' && s.tier==='full'?' · 4시간으로 바뀌어 15만 원':''}</span>
        <span>${esc(ch.reason||'')}</span></div>
      <div class="notify-act">${canAnswer?'<button class="btn primary" data-act="adj-ok">수락</button><button class="btn" data-act="adj-no">어렵습니다</button>':''}${ch.by===S.email?'<button class="btn ghost" data-act="adj-withdraw">요청 거두기</button>':''}${!canAnswer && ch.by!==S.email?'<span class="guide">상대방 답을 기다리는 중입니다.</span>':''}</div></div>`:''}
    ${ng?`<div class="ng-note"><b>작업 불가 현장 · ${esc(s.ngReason||'')}</b><span>${esc(proName(s.ngBy))}${s.ngAt?' · '+esc(shortDT(s.ngAt)):''}${s.ngNote?' — '+esc(s.ngNote):''}</span>
      ${canReopen||(!s.ngSeen && (isReq||assign))?`<div class="note-row" style="justify-content:flex-start;margin-top:10px">${canReopen?'<button class="btn primary" data-act="reopen">날짜 다시 잡아 다시 요청</button>':''}${!s.ngSeen && (isReq||assign)?'<button class="btn" data-act="ng-seen">확인함</button>':''}</div>`:''}</div>`:''}
    <div class="doc" style="margin-top:12px">
      <div class="as-head">
        <div style="min-width:0">
          <div class="doc-meta" style="margin:0 0 6px"><span class="mono">${esc(s.no||'')}</span>${supPill(s)}<span class="pill">${esc(tierOf(s)[1])} · ${esc(manwon(tierOf(s)[2]))}</span>${occHTML(s)}${s.tierPlanned && s.tierPlanned!==s.tier?'<span class="flag">요청 때와 시간 다름</span>':''}</div>
          <h1>${esc(supTitle(s))}${s.pyeong?` · ${esc(s.pyeong)}평`:''}</h1>
          <div class="cust-line">요청 ${esc(nameOf(s.createdBy))}${s.createdAt?' · '+esc(shortDT(s.createdAt)):''}</div>
        </div>
        <div class="as-actions">
          ${!S.offline && st==='배정 대기' && assign ? `<button class="btn" data-act="team-one">현장팀 단톡방에 카톡 알림${s.teamNotifiedAt?' 다시':''}</button>`:''}
          ${!S.offline && supLive(s) && st!=='작업 완료' && !s.arriveAt && (isReq||assign) ? '<button class="btn" data-act="sedit">수정</button>':''}
          ${canAdj?'<button class="btn" data-act="adj">일정 조정</button>':''}
          ${canNg?'<button class="btn" data-act="ng">작업 불가</button>':''}
          ${canArrive?'<button class="btn primary" data-act="arrive">현장 진입 체크</button>':''}
          ${canDone && s.arriveAt?`<button class="btn primary" data-act="sdone">${isAssignee?'퇴거 체크':'작업 완료'}</button>`:''}
          ${canDone && !s.arriveAt && !isAssignee?'<button class="btn" data-act="sdone">작업 완료</button>':''}
        </div>
      </div>
      ${supLive(s)?`<div class="steps sup-steps" role="list">${stepsHTML}</div><div class="step-sub"><span>${subLine}${s.doneAt?` · 완료 ${esc(s.doneAt)}`:''}</span></div>`
      : ng ? '' : `<p class="guide" style="margin-top:12px"><b>취소된 요청입니다.</b> 비용에 잡히지 않습니다.</p>`}
      ${canRelease(s)?`<p class="undo-line">직접 맡은 현장입니다. 잘못 맡았다면 <button type="button" class="linkish" data-act="release">맡은 것 내려놓기</button></p>`:''}
      ${canUnarrive(s)?`<p class="undo-line">${esc(hm(s.arriveAt))} 진입으로 체크돼 있습니다. 잘못 눌렀다면 <button type="button" class="linkish" data-act="unarrive">진입 체크 취소</button></p>`:''}
    </div>
    ${canArrive && isAssignee ? `<form class="form-sec adj" id="arr-f"><h2>현장 도착하면 진입 체크</h2>
      <p class="guide">체크하면 현장 담당자(${esc([nameOnly(s.contact), nameOnly(s.contact2)].filter(Boolean).join(' · ')||nameOf(s.createdBy))})에게 바로 알림이 갑니다. 늦게 누르면 시각을 고쳐 주세요.</p>
      <div class="tpick" style="margin-top:10px"><div class="fld"><label for="arr-t">진입 시각</label><input type="time" id="arr-t" value="${esc(nowHM())}"></div><button type="submit" class="btn primary" style="padding:12px 22px">진입 체크</button></div></form>`:''}
    ${S.adjOpen && canAdj ? adjFormHTML(s, assign && !party) : ''}
    ${S.doneOpen && canDone ? doneFormHTML(s) : ''}
    ${S.ngOpen && canNg ? ngFormHTML(s) : ''}
    ${claimable?`<section class="form-sec assign-box claim-box"><h2>제가 갈게요</h2>
      <p class="guide">먼저 누른 분이 맡습니다. 내 일정이 빈 칸만 보입니다.${s.tier!=='full' && s.prefSlot && s.prefSlot!=='any'?` 요청한 시간대: <b>${esc(SLOT[s.prefSlot])}</b>`:''}${s.timeNote?` · 시간 비고: <b>${esc(s.timeNote)}</b>`:''}</p>
      ${myOpts.length?`<div class="rec">${myOpts.map((o,i)=>`<button type="button" class="btn ${i===0?'primary':''}" data-claim="${esc(s._id)}" data-date="${esc(o.d)}" data-slot="${esc(o.slot)}">${esc(whenLbl(o.d, o.slot))}</button>`).join('')}</div>`
        :`<p class="guide"><b>${monthUnits(S.email, thisMonth(), s._id)>=SUP_LIMIT?`이번 달 한도(종일 기준 ${SUP_LIMIT}일)가 찼습니다.`:'희망 날짜에 내 일정이 비어 있지 않습니다.'}</b> 다른 날짜가 되면 일정 조정 요청으로 이야기해 주세요.</p>`}</section>`:''}
    ${recs.length?`<section class="form-sec assign-box"><h2>${st==='배정 대기'?(claimable?'배정':'아무도 안 잡았을 때 배정'):'다시 배정'}</h2>
      <p class="guide">하루는 오전·오후 두 칸입니다. 4시간은 한 칸, 종일은 두 칸, AS 방문은 방문 시각의 칸을 씁니다. 한 달 한도(종일 기준 ${SUP_LIMIT}일)가 찬 사람은 고를 수 없습니다. 빈 칸을 누르면 배정됩니다.${s.tier!=='full' && s.prefSlot && s.prefSlot!=='any'?` 요청한 시간대: <b>${esc(SLOT[s.prefSlot])}</b>`:''}${s.timeNote?` · 시간 비고: <b>${esc(s.timeNote)}</b>`:''}</p>
      <div class="tbl-wrap"><table class="ledger assign-t"><thead><tr><th>현장팀</th><th class="num">${+thisMonth().slice(5)}월 한도</th>${dates.map(d=>`<th>${esc(dayLbl(d))}</th>`).join('')}</tr></thead><tbody>
      ${recs.map(r=>`<tr><td><b>${esc(proName(r.m.email))}</b></td><td class="num">${dayTxt(r.month)} / ${SUP_LIMIT}일${r.month>=SUP_LIMIT?' <span class="limit">마감</span>':''}</td>${dates.map(d=>{
          const free = freeSlots(r.m.email, d, s.tier, s._id), curHere = s.assigneeEmail===r.m.email && s.workDate===d, lim = overLimit(r.m.email, d, s.tier, s._id);
          const cells = (s.tier==='full'?['full']:['am','pm']).map(x=>{ const cur = curHere && workSlotOf(s)===x, ok = free.includes(x);
            return `<button type="button" class="slot ${cur?'cur':''}" data-who="${esc(r.m.email)}" data-date="${esc(d)}" data-slot="${x}" ${ok&&!cur?'':'disabled'} title="${esc(proName(r.m.email))} ${esc(whenLbl(d,x))}${lim?' · 한도 참':''}">${cur?'배정됨':lim?'한도':esc(SLOT[x])}</button>`; }).join('');
          return `<td><div class="slots">${cells}</div></td>`; }).join('')}</tr>`).join('')}
      </tbody></table></div></section>`:''}
    <div class="cols">
      <article class="doc">
        <section class="sec" style="padding-top:0"><h2><i>1.</i>현장</h2><dl class="kv">
          ${kv('현장 주소', [s.address, s.pyeong?s.pyeong+'평':''].filter(Boolean).join(' · '), true)}
          ${kv('고객 거주', occLbl(s))}${kv('시간 비고', s.timeNote)}
          ${kv('공동현관 비밀번호', s.gateCode)}${kv('세대현관 비밀번호', s.doorCode)}
          ${kv('현장 담당자', s.contact)}${kv('함께 받을 사람', s.contact2)}
        </dl></section>
        <section class="sec"><h2><i>2.</i>작업 내용</h2>
          ${workText(s)?`<p class="work-text">${esc(workText(s))}</p>`:'<p class="guide">작업 내용이 없습니다.</p>'}
          ${s.note?`<p class="guide" style="margin-top:10px">전달할 말: ${esc(s.note)}</p>`:''}
          ${s.doneNote?`<p class="guide" style="margin-top:10px">완료 메모: ${esc(s.doneNote)}</p>`:''}</section>
        ${unfSecHTML(s, unfWrite)}
        <section class="sec"><h2><i>4.</i>비용</h2><dl class="kv">
          ${kv('작업 시간', tierOf(s)[1] + (s.tierPlanned && s.tierPlanned!==s.tier ? ` (요청 때 ${(SUP_TIERS.find(x=>x[0]===s.tierPlanned)||[])[1]||''})` : ''))}${kv('금액', supLive(s)?won(supAmt(s))+'원':(ng?'작업 불가 (0원)':'취소 (0원)'))}
          ${kv('비용 잡는 곳', '요청한 현장 ('+nameOf(s.createdBy)+')', true)}
        </dl></section>
      </article>
      <aside class="side">
        <h2>진행 기록</h2>
        ${!S.offline?`<form class="note-in" id="snote-f"><textarea id="snote-t" placeholder="예: 스위치 3개 수평 맞춤 완료"></textarea><div class="note-row"><button class="btn primary" type="submit">기록 남기기</button></div></form>`:''}
        <ul class="tl">${log.length?log.map(l=>`<li class="${l.kind==='stage'?'stage':''}"><div class="meta">${esc(shortDT(l.at))} · ${esc(l.by?nameOf(l.by):'')}</div><div class="txt">${esc(l.text)}</div></li>`).join(''):'<li class="empty-tl">아직 기록이 없습니다.</li>'}</ul>
      </aside>
    </div>
    <div class="doc-actions"><span style="flex:1"></span>
      ${!S.offline && supLive(s) && st!=='작업 완료' && !s.arriveAt && (isReq||assign) ? (S.confirmDel?'<span class="confirm">이 요청을 취소할까요? <button class="btn danger" data-act="scancel-yes">요청 취소</button><button class="btn" data-act="scancel-no">돌아가기</button></span>':'<button class="btn ghost" data-act="scancel">요청 취소</button>'):''}
    </div>`;
  // 휴대폰 아래 고정 버튼: 지금 단계에서 할 일 하나를 크게
  const mact = [];
  if(tel) mact.push(`<a class="btn" href="tel:${esc(tel)}" style="flex:none;width:52px" aria-label="현장 담당에게 전화">${PHONE_SVG}</a>`);
  if(canArrive) mact.push('<button type="button" class="btn primary" data-act="arrive">현장 진입 체크</button>');
  else if(canDone && s.arriveAt && isAssignee) mact.push('<button type="button" class="btn" data-act="unf-focus">미마감 기록</button><button type="button" class="btn primary" data-act="sdone">퇴거 체크</button>');
  else if(canDone && !isAssignee) mact.push('<button type="button" class="btn primary" data-act="sdone">작업 완료</button>');
  else if(canAdj) mact.push('<button type="button" class="btn" data-act="adj">일정 조정</button>');
  if(mact.length) app.insertAdjacentHTML('beforeend', `<div class="mact">${mact.join('')}</div>`);

  const now = () => new Date().toISOString();
  const save = async (entries, p, msg, after) => { try{ await api.supUpdate(s._id, entries, p); S.adjOpen = S.doneOpen = S.ngOpen = false; if(after) after(); toast(msg); render(); }catch(e){ toast(supErr(e)); } };
  const open = (k) => { S.adjOpen = k==='adj'; S.doneOpen = k==='done'; S.ngOpen = k==='ng'; render(); app.querySelector({adj:'#adj-f', done:'#done-f', ng:'#ng-f'}[k])?.scrollIntoView({behavior:'smooth', block:'center'}); };
  app.querySelector('[data-act="back"]').onclick = ()=>{ S.adjOpen = S.doneOpen = S.ngOpen = false; S.supNotice = null; go('support'); };
  app.querySelector('[data-act="sedit"]')?.addEventListener('click',()=>go('sedit', s._id));
  app.querySelector('[data-act="team-one"]')?.addEventListener('click',()=>sendTeamKakao([s]));
  app.querySelectorAll('[data-act="sdone"]').forEach(b=>b.addEventListener('click',()=>open('done')));
  app.querySelectorAll('[data-act="adj"]').forEach(b=>b.addEventListener('click',()=>open('adj')));
  app.querySelectorAll('[data-act="ng"]').forEach(b=>b.addEventListener('click',()=>open('ng')));
  app.querySelector('[data-act="adj-close"]')?.addEventListener('click',()=>{ S.adjOpen = false; render(); });
  app.querySelector('[data-act="done-close"]')?.addEventListener('click',()=>{ S.doneOpen = false; render(); });
  app.querySelector('[data-act="ng-close"]')?.addEventListener('click',()=>{ S.ngOpen = false; render(); });
  app.querySelectorAll('[data-act="unf-focus"]').forEach(b=>b.addEventListener('click',()=>{ const t = app.querySelector('#unf-t'); t?.scrollIntoView({behavior:'smooth', block:'center'}); t?.focus(); }));
  // 진입 체크: 아래 고정 버튼은 지금 시각으로 바로, 위 칸은 고친 시각으로
  app.querySelectorAll('[data-act="arrive"]').forEach(b=>b.addEventListener('click',()=>checkArrive(s, app.querySelector('#arr-t')?.value)));
  app.querySelector('#arr-f')?.addEventListener('submit',e=>{ e.preventDefault(); checkArrive(s, app.querySelector('#arr-t').value); });
  // 카톡·문자 안내
  app.querySelector('[data-act="nt-kakao"]')?.addEventListener('click',()=>sendKakao(app.querySelector('.notify-msg')?.textContent||''));
  app.querySelector('[data-act="nt-close"]')?.addEventListener('click',()=>{ S.supNotice = null; render(); });
  // 일정 조정: 바꿀 날짜·칸이 현장팀 일정에 들어가는지 미리 보여 준다
  const af = app.querySelector('#adj-f');
  if(af){
    const hint = () => { const d = af.querySelector('#adj-d').value, x = af.querySelector('[name="adj-s"]:checked')?.value;
      const ok = d && x && freeSlots(s.assigneeEmail, d, x==='full'?'full':'half', s._id).includes(x);
      const lim = d && x && overLimit(s.assigneeEmail, d, x==='full'?'full':'half', s._id);
      af.querySelector('#adj-hint').textContent = !d||!x ? '' : ok ? `${proName(s.assigneeEmail)}님 그 칸은 비어 있습니다.` : lim ? (canSeeLimit() ? `${proName(s.assigneeEmail)}님은 그달 한도(${SUP_LIMIT}일)가 찹니다.` : `${proName(s.assigneeEmail)}님은 그달 일정이 꽉 찼습니다. 수락돼도 본부장님이 다시 배정해야 합니다.`) : `${proName(s.assigneeEmail)}님 그 칸은 이미 일정이 있습니다. 수락돼도 본부장님이 다시 배정해야 합니다.`;
      af.querySelector('#adj-hint').classList.toggle('over', !!(d && x && !ok)); };
    af.addEventListener('change', hint); af.addEventListener('input', hint); hint();
    af.addEventListener('submit', e=>{
      e.preventDefault();
      const date = af.querySelector('#adj-d').value, slot = af.querySelector('[name="adj-s"]:checked')?.value, reason = af.querySelector('#adj-r').value.trim();
      if(!date || !slot){ toast('날짜와 시간대를 골라 주세요.'); return; }
      if(date===s.workDate && slot===workSlotOf(s)){ toast('지금 일정과 같습니다.'); return; }
      if(!reason){ toast('이유를 적어 주세요. 상대방이 판단할 수 있게요.'); af.querySelector('#adj-r').focus(); return; }
      if(assign && !party){ applyChange(s, {date, slot, reason, by:S.email}, true); return; }
      save([{at:now(), by:S.email, kind:'note', text:`일정 조정 요청: ${whenLbl(s.workDate, workSlotOf(s))} → ${whenLbl(date, slot)} · ${reason}`}], {change:{by:S.email, date, slot, reason, at:now()}}, '조정 요청을 보냈습니다.');
    });
  }
  /** 조정 적용: 종일↔4시간이 바뀌면 작업 시간·금액도 바뀐다. 현장팀 그 칸이 차 있거나 한도를 넘으면 적용하지 않는다. */
  function applyChange(s, c, direct){
    const t = c.slot==='full'?'full':'half';
    if(overLimit(s.assigneeEmail, c.date, t, s._id)){ toast(canSeeLimit() ? `${proName(s.assigneeEmail)}님은 그달 한도(종일 기준 ${SUP_LIMIT}일)가 찹니다. 아래 표에서 다른 사람으로 다시 배정해 주세요.` : `${proName(s.assigneeEmail)}님은 그달 일정이 꽉 찼습니다. 본부장님께 다시 배정을 부탁해 주세요.`); return; }
    if(!freeSlots(s.assigneeEmail, c.date, t, s._id).includes(c.slot)){ toast(`${proName(s.assigneeEmail)}님 ${whenLbl(c.date,c.slot)}에 이미 일정이 있습니다. 아래 표에서 다른 사람이나 날짜로 다시 배정해 주세요.`); return; }
    const tier = c.slot==='full' ? 'full' : (s.tier==='full' ? 'half' : s.tier);
    const p = {workDate:c.date, workSlot:c.slot, tier, change:null, changeLast:{...c, result:'ok', answeredBy:S.email, answeredAt:now()}};
    if(tier!==s.tier && !s.tierPlanned) p.tierPlanned = s.tier;
    save([{at:now(), by:S.email, kind:'stage', text:`일정 변경 ${whenLbl(s.workDate, workSlotOf(s))} → ${whenLbl(c.date, c.slot)}${direct?' · '+c.reason:' (수락)'}`}], p, '일정을 바꿨습니다.');
  }
  app.querySelector('[data-act="adj-ok"]')?.addEventListener('click',()=>applyChange(s, s.change, false));
  app.querySelector('[data-act="adj-no"]')?.addEventListener('click',()=>save([{at:now(), by:S.email, kind:'note', text:`일정 조정 어려움 (${whenLbl(ch.date, ch.slot)})`}], {change:null, changeLast:{...ch, result:'no', answeredBy:S.email, answeredAt:now()}}, '어렵다고 답했습니다. 요청한 분께 알림이 갑니다.'));
  app.querySelector('[data-act="adj-withdraw"]')?.addEventListener('click',()=>save([{at:now(), by:S.email, kind:'note', text:'일정 조정 요청 거둠'}], {change:null, changeLast:{...ch, result:'withdrawn'}}, '조정 요청을 거뒀습니다.'));
  // 퇴거 · 작업 완료: 실제 작업 시간은 요청한 시간이 골라져 있고, 현장팀이 직접 바꾼다.
  // (걸린 시간으로 종일을 자동으로 고르는 것은 2026-11-28 끔. 한 달 써 본 뒤 회의로 정함)
  const df = app.querySelector('#done-f');
  if(df){
    const sync = () => { const t = df.querySelector('[name="done-t"]:checked')?.value; df.querySelector('#done-hint').classList.toggle('over', t!==s.tier); };
    df.addEventListener('change', e=>{ if(e.target.name==='done-t') sync(); }); sync();
    df.addEventListener('submit', e=>{
      e.preventDefault();
      const t = df.querySelector('[name="done-t"]:checked')?.value || s.tier, note = df.querySelector('#done-n').value.trim();
      const day = s.arriveAt ? dstr(new Date(s.arriveAt)) : todayStr();
      const a = df.querySelector('#done-a').value, l = df.querySelector('#done-l').value;
      const arriveAt = a ? atTime(day, a) : (s.arriveAt||null), leaveAt = l ? atTime(day, l) : now();
      if(arriveAt && durMin(arriveAt, leaveAt)<=0){ toast('퇴거 시각이 진입 시각보다 늦어야 합니다.'); return; }
      const p = {stage:'작업 완료', doneAt:todayStr(), doneBy:S.email, doneNote:note, tier:t, change:null, arriveAt, leaveAt, leaveBy:S.email};
      if(t!==s.tier && !s.tierPlanned) p.tierPlanned = s.tier;
      const changed = t!==s.tier ? ` · 실제 ${(SUP_TIERS.find(x=>x[0]===t)||[])[1]} (요청 ${tierOf(s)[1]})` : '';
      const un = openUnf(s).length;
      save([{at:now(), by:S.email, kind:'stage', text:`퇴거 ${hm(leaveAt)} · 작업 완료${arriveAt?' ('+durTxt(arriveAt, leaveAt)+')':''}${changed}${un?' · 미마감 '+un+'건':''}${note?' · '+note:''}`}], p,
        '작업 완료로 저장했습니다. 현장 담당자에게 알림이 갑니다.', ()=>{ S.supNotice = {id:s._id, kind:'leave'}; window.scrollTo(0,0); });
    });
  }
  // 작업 불가
  const nf = app.querySelector('#ng-f');
  nf?.addEventListener('submit', e=>{
    e.preventDefault();
    const r = nf.querySelector('[name="ng-r"]:checked')?.value, n = nf.querySelector('#ng-n').value.trim();
    if(!r){ toast('이유를 골라 주세요.'); return; }
    save([{at:now(), by:S.email, kind:'stage', text:`작업 불가 · ${r}${n?' · '+n:''}`}], {stage:SUP_NG, ngReason:r, ngNote:n, ngBy:S.email, ngAt:now(), ngSeen:false, change:null, stageBeforeNg:st},
      '작업 불가로 저장했습니다. 요청한 분께 알림이 갑니다.', ()=>{ S.supNotice = {id:s._id, kind:'ng'}; window.scrollTo(0,0); });
  });
  app.querySelector('[data-act="ng-seen"]')?.addEventListener('click',()=>save([{at:now(), by:S.email, kind:'note', text:'작업 불가 확인'}], {ngSeen:true}, '확인했습니다.'));
  // 다시 요청: 요청서를 열어 날짜를 다시 고르고 저장하면 배정 대기로 돌아간다 (renderSupEdit)
  app.querySelector('[data-act="reopen"]')?.addEventListener('click',()=>go('sedit', s._id));
  // 미마감: 기록 · 사진 · 보내기 · 처리함
  const uf = app.querySelector('#unf-f');
  if(uf){
    const pi = uf.querySelector('#unf-p');
    pi.addEventListener('change',()=>{ uf.querySelector('#unf-pn').textContent = pi.files.length ? `${pi.files.length}장` : ''; });
    uf.addEventListener('submit', async e=>{
      e.preventDefault();
      const text = uf.querySelector('#unf-t').value.trim();
      if(!text){ toast('미마감 내용을 적어 주세요.'); uf.querySelector('#unf-t').focus(); return; }
      const btn = uf.querySelector('[type="submit"]'); btn.disabled = true; btn.textContent = pi.files.length ? '사진 올리는 중…' : '저장 중…';
      try{
        const photos = [];
        for(const f of pi.files){ try{ photos.push(await api.uploadPhoto('sup-'+s._id, f)); }catch(err){ toast(err?.tooLarge ? '20MB 넘는 사진은 빼고 올렸습니다.' : '사진 하나를 올리지 못했습니다.'); } }
        const item = {id:newLogId(), text, photos, at:now(), by:S.email};
        await api.supUpdate(s._id, [{at:now(), by:S.email, kind:'note', text:'미마감 기록: '+text+(photos.length?` (사진 ${photos.length})`:'')}], {unfinished:[...unfOf(s), item]});
        toast('미마감을 남겼습니다. 다 적으면 \'현장 담당자에게 보내기\'를 눌러 주세요.'); render();
        app.querySelector('#unf-sec')?.scrollIntoView({block:'start'});
      }catch(_){ btn.disabled = false; btn.textContent = '미마감 추가'; toast('저장하지 못했습니다. 인터넷 연결을 확인해 주세요.'); }
    });
  }
  app.querySelector('[data-act="unf-send"]')?.addEventListener('click',()=>{
    const list = unsentUnf(s), at = now(), ids = list.map(x=>x.id);
    save([{at, by:S.email, kind:'stage', text:`미마감 ${list.length}건 현장 담당자에게 보냄`}], {unfinished:unfOf(s).map(x=>ids.includes(x.id) ? {...x, sentAt:at} : x), unfinishedSentAt:at, unfinishedSentN:list.length},
      '미마감을 보냈습니다. 현장 담당자 앱에 알림이 갑니다.', ()=>{ S.supNotice = {id:s._id, kind:'unf', ids}; window.scrollTo(0,0); });
  });
  app.querySelectorAll('[data-unf-ok]').forEach(b=>b.addEventListener('click',()=>{
    const x = unfOf(s).find(y=>y.id===b.dataset.unfOk); if(!x) return;
    const ok = !x.resolvedAt;
    save([{at:now(), by:S.email, kind:'note', text:(ok?'미마감 처리함: ':'미마감 처리 취소: ')+x.text}], {unfinished:unfOf(s).map(y=>y.id===x.id ? {...y, resolvedAt:ok?now():null, resolvedBy:ok?S.email:null} : y)}, ok?'처리한 것으로 표시했습니다.':'처리 표시를 취소했습니다.');
  }));
  app.querySelectorAll('[data-unf-del]').forEach(b=>b.addEventListener('click',()=>save([], {unfinished:unfOf(s).filter(y=>y.id!==b.dataset.unfDel)}, '뺐습니다.')));
  const unfPhotos = unfOf(s).flatMap(x=>toArr(x.photos));
  if(unfPhotos.length) loadPhotoUrls(unfPhotos);

  app.querySelectorAll('[data-act="sreq-kakao"]').forEach(b=>b.addEventListener('click',async()=>{ if(await sendKakao(supMsg(s))) save([{at:now(), by:S.email, kind:'note', text:'카톡 요청 문구 보냄'}], {reqNotified:true}, '보낸 것으로 기록했습니다.'); }));
  app.querySelector('[data-act="sreq-skip"]')?.addEventListener('click',()=>save([], {reqNotified:'skip'}, '안내를 닫았습니다.'));
  app.querySelector('[data-act="sasg-kakao"]')?.addEventListener('click',async()=>{ if(await sendKakao(assignMsg(s))) save([{at:now(), by:S.email, kind:'note', text:'카톡 배정 문구 보냄'}], {assignNotified:true}, '보낸 것으로 기록했습니다.'); });
  app.querySelector('[data-act="sasg-skip"]')?.addEventListener('click',()=>save([], {assignNotified:'skip'}, '안내를 닫았습니다.'));
  app.querySelectorAll('.slot:not([disabled])').forEach(b=>b.addEventListener('click',()=>{ b.disabled = true; assignSupport(s._id, b.dataset.who, b.dataset.date, b.dataset.slot); }));
  app.querySelectorAll('[data-claim]').forEach(b=>b.addEventListener('click',()=>claimSupport(s._id, b.dataset.date, b.dataset.slot)));
  app.querySelectorAll('[data-act="release"]').forEach(b=>b.addEventListener('click',()=>releaseSupport(s)));
  app.querySelectorAll('[data-act="unarrive"]').forEach(b=>b.addEventListener('click',()=>undoArrive(s)));
  app.querySelector('[data-act="scancel"]')?.addEventListener('click',()=>{ S.confirmDel = true; render(); });
  app.querySelector('[data-act="scancel-no"]')?.addEventListener('click',()=>{ S.confirmDel = false; render(); });
  app.querySelector('[data-act="scancel-yes"]')?.addEventListener('click',()=>{ S.confirmDel = false; save([{at:now(), by:S.email, kind:'stage', text:'요청 취소'}], {stage:SUP_CANCEL, change:null}, '요청을 취소했습니다.'); });
  app.querySelector('#snote-f')?.addEventListener('submit',e=>{ e.preventDefault(); const t = app.querySelector('#snote-t').value.trim(); if(t) save([{at:now(), by:S.email, kind:'note', text:t}], {}, '기록을 남겼습니다.'); });
}

/* ---------- Supabase 연결 ---------- */
const CFG = window.CLAIM_APP_CONFIG || {};
const BUCKET = 'claim-photos', FILES = 'as-files', TABLE = 'as_tickets', SUP_TABLE = 'field_support';
const configured = window.supabase && CFG.supabaseUrl && CFG.supabaseAnonKey && !/YOUR-/.test(CFG.supabaseUrl+CFG.supabaseAnonKey);
const sb = configured ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey) : null;

let api = {
  async loadAll(){
    const {data, error} = await sb.from(TABLE).select('id,data').order('created_at', {ascending:true});
    if(error) throw error;
    S.tickets = data.map(r=>withPlaceProcess(Object.assign({}, r.data, {_id:r.id})));
    S.loaded = true;
  },
  async insert(d){
    const {data, error} = await sb.from(TABLE).insert({data:d}).select('id').single();
    if(error) throw error;
    await api.loadAll();
    return data.id;
  },
  /** 다른 사람이 방금 기록을 남겼을 수 있으니 최신 내용 위에 합치고, 진행 기록은 뒤에 붙인다. */
  async appendLog(id, entries, patch){
    const {data:fresh, error:readErr} = await sb.from(TABLE).select('data').eq('id', id).single();
    if(readErr) throw readErr;
    const next = Object.assign({}, fresh.data, patch||{}, {updatedAt:new Date().toISOString()});
    next.log = [...(fresh.data.log||[]), ...(entries||[]).map(e=>e.id ? e : Object.assign({id:newLogId()}, e))];
    const {error} = await sb.from(TABLE).update({data:next}).eq('id', id);
    if(error) throw error;
    await api.loadAll();
    if(S.view==='doc' && S.id===id) render();
  },
  async update(id, patch){ return api.appendLog(id, [], patch); },
  /** 진행 기록 하나를 고치거나(patch) 지운다(null). 최신 내용 위에서 바꾼다. */
  async editLog(id, key, patch){
    const {data:fresh, error:readErr} = await sb.from(TABLE).select('data').eq('id', id).single();
    if(readErr) throw readErr;
    const log = (fresh.data.log||[]).flatMap(l => logKey(l)!==key ? [l] : patch ? [Object.assign({}, l, patch)] : []);
    const {error} = await sb.from(TABLE).update({data:Object.assign({}, fresh.data, {log, updatedAt:new Date().toISOString()})}).eq('id', id);
    if(error) throw error;
    await api.loadAll();
  },
  async remove(id){
    const cur = S.tickets.find(x=>x._id===id);
    const {data, error} = await sb.from(TABLE).delete().eq('id', id).select('id');
    if(error) throw error;
    if(!data?.length) throw new Error('not allowed');
    if(cur?.photos?.length) await api.removePhotos(cur.photos).catch(()=>{});
    await api.loadAll();
  },
  /** 마감 지원: 테이블이 아직 없으면(support.sql 실행 전) 이 화면만 꺼 둔다 */
  async supLoad(){
    const {data, error} = await sb.from(SUP_TABLE).select('id,data').order('created_at', {ascending:true});
    if(error){ S.supOffline = true; return; }
    S.supOffline = false;
    S.supports = data.map(r=>Object.assign({}, r.data, {_id:r.id}));
  },
  async supInsert(d){
    const {data, error} = await sb.from(SUP_TABLE).insert({data:d}).select('id').single();
    if(error) throw error;
    await api.supLoad();
    return data.id;
  },
  /** 최신 내용 위에 합치고 진행 기록은 뒤에 붙인다 (AS 기록과 같은 방식) */
  async supUpdate(id, entries, patch){
    const {data:fresh, error:readErr} = await sb.from(SUP_TABLE).select('data').eq('id', id).single();
    if(readErr) throw readErr;
    // updatedBy: 알림 트리거가 '본인이 한 일은 본인에게 안 보낸다'에 쓴다
    const next = Object.assign({}, fresh.data, patch||{}, {updatedAt:new Date().toISOString(), updatedBy:S.email});
    next.log = [...(fresh.data.log||[]), ...(entries||[])];
    const {error} = await sb.from(SUP_TABLE).update({data:next}).eq('id', id);
    if(error) throw error;
    await api.supLoad();
  },
  async loadMembers(){
    const [emp, adm, cr] = await Promise.all([
      sb.from('employees').select('email,name,dept,title,status,synced_at'),
      sb.from('app_admins').select('email'),
      sb.from('settings').select('value').eq('key','support_crew').maybeSingle()
    ]);
    S.crewEmails = new Set(((cr.data && cr.data.value && cr.data.value.emails) || []).map(e=>String(e).toLowerCase()));
    if(emp.error) throw emp.error;
    if(adm.error) throw adm.error;
    const admins = new Set(adm.data.map(a=>a.email));
    S.members = emp.data;
    const m = S.members.find(x=>x.email===S.email);
    // 관리자(app_admins)는 직원 시트에 없어도 들어온다 — 회사 대표 계정(official@) 같은 경우
    S.staff = (!!m && m.status==='재직') || admins.has(S.email);
    S.me = {isAdmin:S.staff&&admins.has(S.email), name:m?.name||''};
    document.getElementById('who-email').textContent = `${S.me.name||S.email}${S.me.isAdmin?' · 관리자':''}`;
  },
  async uploadPhoto(id, file){
    if(file.size > 20*1024*1024) throw {tooLarge:true};
    const ext = ((file.name||'').split('.').pop()||'jpg').toLowerCase().replace(/[^a-z0-9]/g,'') || 'jpg';
    const path = `as/${id}/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${ext}`;
    const {error} = await sb.storage.from(BUCKET).upload(path, file, {contentType:file.type||'image/jpeg'});
    if(error) throw error;
    return path;
  },
  async removePhotos(paths){
    const {error} = await sb.storage.from(BUCKET).remove(paths);
    if(error) throw error;
  },
  async uploadFile(id, file){
    if(file.size > 50*1024*1024) throw {tooLarge:true};
    // 저장소 경로에는 한글을 쓸 수 없어 임의 이름으로 올리고, 원래 이름은 기록에 남긴다
    const ext = ((file.name||'').split('.').pop()||'bin').toLowerCase().replace(/[^a-z0-9]/g,'') || 'bin';
    const path = `as/${id}/${Date.now()}-${Math.random().toString(36).slice(2,8)}.${ext}`;
    const {error} = await sb.storage.from(FILES).upload(path, file, {contentType:file.type||'application/octet-stream'});
    if(error) throw error;
    return {path, name:file.name, size:file.size, type:file.type||'', at:new Date().toISOString(), by:S.email};
  },
  async removeFiles(paths){
    const {error} = await sb.storage.from(FILES).remove(paths);
    if(error) throw error;
  },
  async fileUrl(path, name){
    const {data, error} = await sb.storage.from(FILES).createSignedUrl(path, 60*10, {download:name});
    if(error) throw error;
    return data.signedUrl;
  },
  async loadUsage(){
    const {data, error} = await sb.rpc('storage_usage');
    if(error) throw error;
    S.usage = data || [];
  },
  async signUrls(paths, bucket=BUCKET){
    const {data} = await sb.storage.from(bucket).createSignedUrls(paths, 60*60*6);
    return (data||[]).filter(r=>r.signedUrl && r.path).map(r=>[r.path, r.signedUrl]);
  }
};

async function loadPhotoUrls(paths, media=[]){
  const need = paths.filter(p=>!S.photoUrls[p]), needM = media.filter(p=>!S.photoUrls[p]);
  if(need.length) (await api.signUrls(need).catch(()=>[])).forEach(([p,u])=>S.photoUrls[p]=u);
  if(needM.length) (await api.signUrls(needM, FILES).catch(()=>[])).forEach(([p,u])=>S.photoUrls[p]=u);
  app.querySelectorAll('[data-photo],[data-media]').forEach(el=>{
    const u = S.photoUrls[el.dataset.photo||el.dataset.media];
    if(u && el.getAttribute('src')!==u){ el.src = u; const a = el.closest('.photo')?.querySelector('a'); if(a) a.href = u; }
  });
}

function subscribe(){
  if(S.chan || !sb) return;
  const refresh = ()=>{ clearTimeout(S._rt); S._rt = setTimeout(async()=>{
    try{ await Promise.all([api.loadAll(), api.loadMembers(), api.supLoad()]); }catch(_){ return; }
    const typing = app.contains(document.activeElement) && /TEXTAREA|INPUT|SELECT/.test(document.activeElement.tagName);
    if(['list','doc','people','support','sdoc','ssched','smonth'].includes(S.view) && !typing) render();
  }, 300); };
  S.chan = sb.channel('as-live')
    .on('postgres_changes', {event:'*', schema:'public', table:TABLE}, refresh)
    .on('postgres_changes', {event:'*', schema:'public', table:'employees'}, refresh)
    .on('postgres_changes', {event:'*', schema:'public', table:SUP_TABLE}, refresh)
    .subscribe();
}

/** 주소에 기록이 없으면 마지막에 본 업무로. 처음이면 모두 마감 지원 (직원 대부분이 마감 지원을 주로 쓴다, 2026-11-27). */
function firstSpace(){
  if(S.view!=='list') { setSpace(spaceOf(S.view)); return; }
  const sp = savedSpace() || 'sup';
  S.space = sp; if(sp==='sup') S.view = 'support';
}
function openFromHash(){
  const id = location.hash.slice(1);
  if(id.startsWith('s-') && S.supports.some(s=>s._id===id.slice(2))){ S.view='sdoc'; S.id=id.slice(2); setSpace('sup'); return; }
  if(id && id!=='demo' && S.tickets.some(t=>t._id===id)){ S.view='doc'; S.id=id; }
}
window.addEventListener('hashchange',()=>{ if(S.loaded){ openFromHash(); render(); } });

async function onSession(session){
  const sameUser = S.session && session && S.session.user.id===session.user.id;
  S.session = session; S.authReady = true;
  S.email = session?.user?.email?.toLowerCase() || null;
  document.getElementById('who-email').textContent = S.email || '';
  if(!session){
    if(S.chan){ sb.removeChannel(S.chan); S.chan = null; }
    S.tickets = []; S.supports = []; S.members = []; S.staff = false; S.me = {isAdmin:false, name:''}; S.loaded = false; S.view = 'list';
    window.HLPush?.hide();
    render(); return;
  }
  if(sameUser && S.loaded) return;
  render();
  try{ await api.loadMembers(); }
  catch(e){ S.loaded = true; S.offline = true; toast('직원 명단을 불러오지 못했습니다. 새로고침해 주세요.'); render(); return; }
  try{ await api.loadAll(); S.offline = false; }
  catch(e){ S.loaded = true; S.offline = true; toast('AS 데이터를 불러오지 못했습니다.'); }
  await api.supLoad();
  openFromHash();
  firstSpace();
  subscribe();
  if(S.staff && sb) window.HLPush?.init({sb, app:'as', email:S.email, button:document.getElementById('btn-push'), toast});
  render();
  refreshUsage();
}
/** 관리자면 저장 공간 사용량을 다시 읽는다 (로그인할 때, 파일을 올리거나 뺀 뒤). */
async function refreshUsage(){
  if(!S.me.isAdmin) return;
  try{ await api.loadUsage(); }catch(_){ S.usage = false; }
  if(S.view==='list' && !(app.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) render();
}

document.getElementById('btn-logout').addEventListener('click', ()=>sb ? sb.auth.signOut() : location.reload());

/* ---------- 옛 주소(as.)에서 넘어온 사람에게 한 번 안내 (2026-11-27 주소 변경) ---------- */
if(new URLSearchParams(location.search).get('from')==='as'){
  history.replaceState(null,'',location.pathname+location.hash);
  document.body.insertAdjacentHTML('afterbegin',`<div class="moved-bar"><span>주소가 <b>field.homeludens.co.kr</b> 로 바뀌었습니다. 홈 화면에 다시 추가하고, 내 정보에서 알림을 다시 켜 주세요.</span><button type="button" aria-label="닫기">닫기</button></div>`);
  document.querySelector('.moved-bar button').addEventListener('click', e=>e.target.parentNode.remove());
}

/* ---------- 미리보기 (내 컴퓨터에서 #demo 로 열 때만: 가짜 데이터, 저장 안 됨) ---------- */
const DEMO = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.hash==='#demo';
if(DEMO){
  // 보는 사람을 바꿔 가며 화면을 본다 (회의용): 배정하는 사람 / 요청하는 디자이너 / 현장팀
  const DEMO_WHO = [['me@x','본부장·대표'],['lee@x','요청하는 디자이너 (이수민)'],['fa@x','현장팀 (A 프로)']];
  document.body.insertAdjacentHTML('afterbegin',`<div class="demo-bar">미리보기 — 가짜 데이터입니다. 저장되지 않습니다. <label>보는 사람 <select id="demo-who">${DEMO_WHO.map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}</select></label></div>`);
  const mem = [['kim@x','김도윤','디자인1팀','팀장','재직'],['kwon@x','권혁찬','디자인1팀','디자이너','재직'],['seo@x','서나영','디자인2팀','팀장','휴직'],['park@x','박지후','디자인2팀','디자이너','퇴사'],['lee@x','이수민','디자인1팀','디자이너','재직'],['me@x','나관리','경영지원','대표','재직'],['ks@x','김응수','현장팀','프로','재직'],['mc@x','박명철','현장팀','프로','재직'],['fa@x','A','현장팀','프로','재직'],['fb@x','B','현장팀','프로','재직']];
  S.members = mem.map(([email,name,dept,title,status])=>({email,name,dept,title,status}));
  const d = n => { const x = new Date(); x.setDate(x.getDate()-n); return dstr(x); };
  const iso = n => { const x = new Date(); x.setDate(x.getDate()-n); return x.toISOString(); };
  let seq = 0; const mk = o => Object.assign({_id:'demo'+(++seq), photos:[], log:[{at:iso(o._ago||0), by:'me@x', kind:'stage', text:'접수'}], createdBy:'me@x'}, o);
  S.tickets = [
    mk({no:'AS-2026-001', receivedAt:d(0), _ago:0, round:1, channel:'카카오톡', customer:'이가람', phone:'010-0000-1002', address:'서울특별시 은평구 은평로 220, 녹번 이편한세상캐슬 127동 102호', builtYear:2024, ownerEmail:'seo@x', handlerEmail:'ks@x', process:'설비', symptom:'세면대와 배수 부위가 분리되어, 물이 배수관으로 정상적으로 내려가지 못하고 외부로 새는 현상', note:'24년 공사 건으로 AS 비용 발생 가능성에 대해 고객님께 사전 안내 완료(부품비/출장비)', costNotice:true, stage:'접수', cause:'확인 중', charge:'확인 중'}),
    mk({no:'AS-2026-002', receivedAt:d(3), _ago:3, round:1, customer:'정하늘', phone:'010-0000-2231', address:'서울특별시 마포구 월드컵북로 100, 101동 803호', finishedAt:d(200), ownerEmail:'kwon@x', process:'도배', symptom:'거실 벽지 이음매 들뜸', stage:'접수', cause:'확인 중', charge:'확인 중'}),
    mk({no:'AS-2026-003', receivedAt:d(6), _ago:6, round:2, customer:'오민재', phone:'010-0000-7781', address:'경기도 고양시 덕양구 화정로 55, 302동 1501호', finishedAt:d(330), ownerEmail:'park@x', resignedAt:d(90), handlerEmail:'lee@x', process:'타일', symptom:'욕실 바닥 타일 줄눈 갈라짐', stage:'일정 확정', contactedAt:d(5), visitAt:d(-2)+'T14:00', vendor:'한빛타일 / 김기사', cause:'시공 하자', charge:'무상', costs:{parts:{amt:30000},trip:{amt:50000},labor:{amt:120000}}, costTotal:200000, costBearer:'담당자 예치금',
      log:[{at:iso(6),by:'me@x',kind:'stage',text:'접수'},{at:iso(5),by:'lee@x',kind:'stage',text:'고객 연락'},{at:iso(5),by:'lee@x',kind:'note',text:'고객 통화. 작년 같은 욕실 줄눈 보수 이력 있음. 사진 받아 타일 업체 전달'},{at:iso(4),by:'lee@x',kind:'stage',text:'일정 확정'}]}),
    mk({no:'AS-2026-004', receivedAt:d(12), _ago:12, round:1, customer:'한서윤', phone:'010-0000-4410', address:'서울특별시 서대문구 통일로 87, 1203호', finishedAt:d(500), ownerEmail:'kim@x', process:'주방', symptom:'싱크대 하부장 문 처짐', stage:'종결', contactedAt:d(12), doneAt:d(8), cause:'노후·자연 마모', charge:'유상', costs:{trip:{amt:30000},parts:{amt:15000}}, costTotal:45000, costBearer:'고객', customerCharge:45000, satisfaction:'만족', result:'경첩 교체', feedback:'빠르게 와 줘서 고맙다고 하심'}),
    mk({no:'AS-2026-005', receivedAt:d(2), _ago:2, round:1, customer:'윤채원', phone:'010-0000-9001', address:'서울특별시 은평구 진관2로 12, 805호', finishedAt:d(150), ownerEmail:'park@x', resignedAt:d(90), handlerEmail:'mc@x', process:'전기·조명', symptom:'거실 매입등 2개 점등 불량', stage:'접수', cause:'확인 중', charge:'확인 중'}),
    mk({no:'AS-2026-006', receivedAt:d(9), _ago:9, round:1, customer:'강도현', phone:'010-0000-3321', address:'서울특별시 강서구 공항대로 300, 1102호', builtYear:2025, ownerEmail:'seo@x', handlerEmail:'kwon@x', process:'필름', symptom:'현관 중문 필름 들뜸', stage:'처리 완료', contactedAt:d(9), doneAt:d(1), cause:'시공 하자', charge:'무상', costs:{labor:{amt:80000}}, costTotal:80000, costBearer:'협력업체'})
  ];
  S.tickets.forEach(t=>delete t._ago);
  // 마감 지원 예시 (주소·연락처는 지어낸 것)
  const wd = n => { let x = d(0), k = 0; while(k<n){ x = addDays(x,1); if(new Date(x+'T00:00:00').getDay()!==0) k++; } return x; };
  let sseq = 0; const ms = o => Object.assign({_id:'sup'+(++sseq), no:'FS-'+new Date().getFullYear()+'-'+String(sseq).padStart(3,'0'), stage:'배정 대기', createdAt:iso(o._ago||1), log:[{at:iso(o._ago||1), by:o.createdBy, kind:'stage', text:'요청'}]}, o);
  // 이번 달 지난 날짜 (한도 예시용): 오늘보다 앞, 1일 이후
  const pastM = n => { const t = new Date(); const x = Math.max(1, t.getDate()-n); return dstr(new Date(t.getFullYear(), t.getMonth(), x)); };
  const at = (date, h, m) => new Date(`${date}T${pad(h)}:${pad(m)}:00`).toISOString();
  S.supports = [
    ms({_ago:0, createdBy:'lee@x', address:'서울시 강서구 등촌로 51, 103동 702호', pyeong:49, occupied:'yes', gateCode:'101열쇠 0000열쇠', doorCode:'1234*', contact:'이수민 010-0000-1111', contact2:'권혁찬 010-0000-2222', contactEmails:['lee@x','kwon@x'], prefDates:[wd(2),wd(3)], prefSlot:'pm', timeNote:'오후 2시 이후 출입 가능 (고객 재택근무)', tier:'half',
      work:'거실 분전함 커버 고정 (커버는 신발장 안)\n현관 철물 시공 · 도어스토퍼 1개\n안방·작은방 스위치 수평 맞추기\n주방 발코니 장내부 노출 콘센트 2구 시공\n욕실 우수관 커버 2개 (자재 현장 보관)', note:'3시간 안에 끝나는 작업', reqNotified:true}),
    ms({_ago:1, createdBy:'kwon@x', address:'서울시 마포구 성미산로 20, 501호', pyeong:32, occupied:'no', gateCode:'#4321', doorCode:'5678', contact:'권혁찬 010-0000-2222', contactEmails:['kwon@x'], prefDates:[wd(2)], tier:'full',
      work:'거실·안방 매입등 6개 교체\n주방 상판 실리콘 보수\n안방 붙박이장 문 2짝 수평 조정', reqNotified:true}),
    // 오늘 · 작업 중 (현장팀 A 프로) — 미마감 1건 기록, 아직 안 보냄
    ms({_ago:3, createdBy:'lee@x', address:'서울시 은평구 진관3로 15, 1101호', pyeong:38, occupied:'yes', gateCode:'*1101#', doorCode:'2468', contact:'이수민 010-0000-1111', contactEmails:['lee@x'], prefDates:[d(0)], tier:'half', timeNote:'고객님 12시 전 외출 · 그 전에 마무리', stage:'배정 완료', assigneeEmail:'fa@x', workDate:d(0), workSlot:'am', assignedBy:'me@x', assignNotified:true,
      work:'현관 스위치·콘센트 수평\n주방 노출 콘센트 1구 시공\n작은방 문 닫힘 조정', arriveAt:at(d(0),9,12), arriveBy:'fa@x',
      unfinished:[{id:'u1', text:'작은방 문 하부 경첩 나사산 망가짐 · 경첩 교체 필요 (자재 없음)', photos:[], at:at(d(0),10,5), by:'fa@x'}]}),
    // 오늘 오후 · 아직 진입 전 (현장팀 A 프로)
    ms({_ago:2, createdBy:'kim@x', address:'서울시 은평구 통일로 700, 202동 1003호', pyeong:41, occupied:'no', gateCode:'1004', doorCode:'2580', contact:'김도윤 010-0000-3333', contactEmails:['kim@x'], prefDates:[d(0)], tier:'half', stage:'배정 완료', assigneeEmail:'fa@x', workDate:d(0), workSlot:'pm', assignedBy:'me@x', assignNotified:true,
      work:'거실 스위치·콘센트 수평 맞추기\n발코니 노출 콘센트 시공'}),
    ms({_ago:4, createdBy:'kim@x', address:'서울시 서대문구 연희로 120, 803호', pyeong:36, occupied:'yes', contact:'김도윤 010-0000-3333', contactEmails:['kim@x'], prefDates:[wd(1)], tier:'half', stage:'배정 완료', assigneeEmail:'fb@x', workDate:wd(1), workSlot:'am', assignedBy:'me@x', assignNotified:true,
      work:'욕실 실리콘 재시공', change:{by:'kim@x', date:wd(1), slot:'pm', reason:'고객 입주 청소가 오전이라 오후로 부탁드립니다', at:iso(0)}}),
    ms({_ago:5, createdBy:'lee@x', address:'경기도 고양시 덕양구 화중로 80, 1502호', pyeong:58, occupied:'no', gateCode:'0909', doorCode:'7777', contact:'이수민 010-0000-1111', contactEmails:['lee@x'], prefDates:[wd(2)], tier:'full', stage:'배정 완료', assigneeEmail:'ks@x', workDate:wd(2), workSlot:'full', assignedBy:'me@x', assignNotified:true,
      work:'현관 철물 시공\n전체 실리콘 보수\n조명 교체 8개'}),
    // 이번 달 지난 지원: A 프로는 한도 거의 참 (종일 4 + 오늘 4시간 2 = 5일)
    ...[3,6,9,12].map((n,k)=>ms({_ago:n+2, createdBy:['kwon@x','kim@x','lee@x','kwon@x'][k], address:['서울시 강서구 공항대로 210, 1104호','서울시 마포구 월드컵로 31, 602호','서울시 은평구 연서로 48, 302호','서울시 서대문구 연희로 33, 302호'][k], pyeong:[45,30,27,28][k], occupied:'no', contact:'담당 010-0000-4444', tier:'full', stage:'작업 완료', assigneeEmail:'fa@x', workDate:pastM(n), workSlot:'full', doneAt:pastM(n), assignedBy:'me@x', assignNotified:true,
      work:'마감 지원 일괄', arriveAt:at(pastM(n),9,0), leaveAt:at(pastM(n),17,30)})),
    ms({_ago:9, createdBy:'kwon@x', address:'서울시 서대문구 연희로 9, 101호', pyeong:28, occupied:'yes', contact:'권혁찬 010-0000-2222', contactEmails:['kwon@x'], tier:'half', stage:'작업 완료', assigneeEmail:'fb@x', workDate:pastM(4), workSlot:'pm', doneAt:pastM(4), assignedBy:'me@x', assignNotified:true,
      work:'분전함 커버 고정', arriveAt:at(pastM(4),13,10), leaveAt:at(pastM(4),15,40),
      unfinished:[{id:'u2', text:'분전함 커버 나사 1개 규격 안 맞음 · 다음 방문 때 교체', photos:[], at:at(pastM(4),15,20), by:'fb@x', sentAt:at(pastM(4),15,41)}]}),
    // 작업 불가 (요청한 이수민 디자이너가 확인 전)
    ms({_ago:6, createdBy:'lee@x', address:'서울시 은평구 진관2로 12, 805호', pyeong:34, occupied:'no', contact:'이수민 010-0000-1111', contactEmails:['lee@x'], tier:'half', stage:'작업 불가', assigneeEmail:'mc@x', workDate:pastM(2), workSlot:'am', ngReason:'선행 공정 미완료', ngNote:'도배가 아직 안 끝나 콘센트·스위치 작업 불가. 도배 뒤 다시 요청 부탁드립니다', ngBy:'mc@x', ngAt:iso(2), ngSeen:false,
      work:'스위치·콘센트 수평 맞추기'}),
    ms({_ago:7, createdBy:'kim@x', address:'서울시 마포구 독막로 5, 1203호', pyeong:31, contact:'김도윤 010-0000-3333', tier:'half', work:'실리콘 보수', stage:'취소'})
  ];
  const save = ()=>{ if(S.view==='doc') render(); };
  api = {
    async loadAll(){}, async loadMembers(){},
    async insert(d0){ const id='demo'+(++seq); S.tickets.push(Object.assign({}, d0, {_id:id})); return id; },
    async appendLog(id, entries, p){ const t = S.tickets.find(x=>x._id===id); Object.assign(t, p||{}); t.log=[...(t.log||[]),...(entries||[])]; save(); },
    async update(id,p){ return api.appendLog(id,[],p); },
    async editLog(id,key,p){ const t = S.tickets.find(x=>x._id===id); t.log = (t.log||[]).flatMap(l=>logKey(l)!==key?[l]:p?[Object.assign({},l,p)]:[]); },
    async remove(id){ S.tickets = S.tickets.filter(x=>x._id!==id); },
    async uploadPhoto(id,f){ const u = URL.createObjectURL(f); S.photoUrls[u]=u; return u; },
    async removePhotos(){}, async signUrls(paths){ return paths.map(p=>[p,p]); },
    async loadUsage(){ S.usage = [{bucket:'as-files', files:212, bytes:438*1024**2},{bucket:'claim-photos', files:96, bytes:181*1024**2},{bucket:'(database)', files:null, bytes:14*1024**2}]; },
    async uploadFile(id,f){ return {path:URL.createObjectURL(f), name:f.name, size:f.size, type:f.type, at:new Date().toISOString(), by:S.email}; },
    async removeFiles(){}, async fileUrl(p){ return p; },
    async supLoad(){},
    async supInsert(d0){ const id = 'sup'+(++sseq); S.supports.push(Object.assign({}, d0, {_id:id})); return id; },
    async supUpdate(id, entries, p){ const x = S.supports.find(y=>y._id===id); Object.assign(x, p||{}, {updatedAt:new Date().toISOString()}); x.log = [...(x.log||[]), ...(entries||[])]; }
  };
  S.session = {user:{id:'demo', email:'me@x'}}; S.authReady = true; S.email = 'me@x'; S.staff = true; S.loaded = true;
  S.me = {isAdmin:true, name:'나관리'};
  document.getElementById('who-email').textContent = '나관리 · 관리자 (미리보기)';
  api.loadUsage();
  document.getElementById('demo-who').addEventListener('change',e=>{
    const v = e.target.value, m = member(v);
    S.email = v; S.me = {isAdmin:v==='me@x', name:m?.name||''};
    document.getElementById('who-email').textContent = `${S.me.name}${S.me.isAdmin?' · 관리자':''} (미리보기)`;
    if(S.view==='sedit') S.view = 'support';
    if(!['doc','sdoc'].includes(S.view)){ S.view = isCrew() ? 'support' : S.view; setSpace(spaceOf(S.view)); }
    render();
  });
  history.replaceState(null,'',location.pathname);
  firstSpace();
  render();
} else if(!sb){
  document.getElementById('nav').hidden = true;
  app.innerHTML = `<div class="empty" style="margin-top:28px"><h3>아직 설정되지 않았습니다</h3><p>config.js에 Supabase 주소와 anon 키를 넣어 주세요.</p></div>`;
} else {
  sb.auth.onAuthStateChange((event, session)=>{
    if(event==='INITIAL_SESSION' || event==='SIGNED_IN' || event==='SIGNED_OUT') setTimeout(()=>onSession(session), 0);
  });
  render();
}
})();
