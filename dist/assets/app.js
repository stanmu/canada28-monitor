'use strict';
const $ = s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const API_BASE = (window.P911_CONFIG?.apiBase || '').replace(/\/$/, '');
let sessionToken='',simulationCsv='';
let csrf='', statusData=null, activePage='overview', reportData=[], currentNumbers=[], currentVariant='4', currentRows=[];
const PERIOD_PAGE_SIZE=60;
let periodsGeneration=0,periodsBusy=false,periodsHasMore=true,periodsKey='',overviewGeneration=0;
let numbersGeneration=0,reportsGeneration=0,executionActionVersion=0;
const stakeOptions=[['480',480,'4','480组 · 有兄弟'],['516',516,'5','516组 · 有兄弟（含1/9）'],['720',720,'720','720组 · 无对子'],['729_gap',729,'729_gap','729组 · 隔行（上上期）'],['729_adj',729,'729_adj','729组 · 相邻（上一期）']];
const stakeChoice=value=>stakeOptions.find(x=>x[0]===String(value))||stakeOptions[0];
const selectionLabel=variant=>stakeOptions.find(x=>x[2]===variant)?.[3]||variant;
const pages={overview:['运行总览','LIVE OVERVIEW','看清每一次变化','两套方案独立运行，开奖后按规则自动切换。'],reports:['每日回测','DAILY REPORTS','用数据还原每一天','按已保存倍投计划回测，支持729隔行、相邻与各把过滤。'],numbers:['号码生成','NUMBER GENERATOR','生成一份清楚的号码表','选择方案，复制或下载全部有序三位号码。'],settings:['提醒设置','NOTIFICATIONS','让提醒按你的规则到达','每日飞书报告，实时飞书与Bark连续未中提醒。'],staking:['自动投注','PLAN & EXECUTION','统一选择执行方案','上海服务器运行所选方案。参数编辑、历史回测与实际启动分开。']};
const fmt=n=>n==null?'—':Number(n).toLocaleString('zh-CN');
const rate=n=>n==null?'—':(n*100).toFixed(2)+'%';
const mode=m=>m==='no_double'?'无对子':'有兄弟';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dayNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
let toastTimer;
function toast(message,error=false){$('#toast').textContent=message;$('#toast').classList.toggle('error',error);$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,6500)}
async function request(path,options={}){return fetch(API_BASE+path,{...options,credentials:API_BASE?'omit':'same-origin',headers:{'Content-Type':'application/json',...(csrf?{'X-CSRF-Token':csrf}:{}),...(sessionToken?{'Authorization':'Bearer '+sessionToken}:{}),...options.headers}})}
async function api(path,options={}){const response=await request(path,options);let data;try{data=await response.json()}catch{throw Error('服务器响应暂不可用')}if(!response.ok){if(response.status===401){$('#app').hidden=true;$('#login').hidden=false}throw Error(typeof data.detail==='string'?data.detail:'输入格式不正确，请检查')}return data}
async function action(button,fn){button.disabled=true;try{await fn()}catch(e){toast(e.message,true)}finally{button.disabled=false}}
function showPage(page){if(!pages[page])page='overview';activePage=page;const [name,kicker,title,desc]=pages[page];$('#page-breadcrumb').textContent=name;$('#page-kicker').textContent=kicker;$('#page-title').textContent=title;$('#page-description').textContent=desc;$$('.page').forEach(x=>x.hidden=x.id!=='page-'+page);$$('nav button').forEach(x=>x.classList.toggle('active',x.dataset.page===page));location.hash=page;if(page==='reports')loadReports().catch(e=>toast(e.message,true));if(page==='numbers')loadNumbers(currentVariant).catch(e=>toast(e.message,true));if(page==='settings')loadSettings().catch(e=>toast(e.message,true));if(page==='staking'){loadStake().catch(e=>toast(e.message,true)).then(()=>{renderSwitchRule();renderSwitchLive()});loadAutobet().catch(e=>toast(e.message,true));loadSite();loadServerSession().catch(()=>{})}}
function renderStatus(s){statusData=s;const warn=[];if(s.conflict)warn.push('数据冲突待核对：策略已暂停新数据合并。');if(s.gap)warn.push(`缺少 ${s.gap.missing} 期（${s.gap.before}—${s.gap.after}），等待补采后继续计算。`);if(s.collector_error)warn.push(s.collector_error);if(!s.configured.feishu||!s.configured.bark_devices)warn.push('通知待配置：请在提醒设置中填写飞书与Bark连接。');if(s.time_warning)warn.push('历史源有时间倒序记录；保留来源时间，回测按连续期号执行。');if(s.last_sync&&Date.now()-Date.parse(s.last_sync)>180000)warn.push('在线同步已超过3分钟，请检查采集服务。');$('#system-banner').hidden=!warn.length;$('#system-banner').textContent=warn.join('　');const good=s.last_sync&&(Date.now()-Date.parse(s.last_sync)<180000)&&!s.collector_error&&!s.gap&&!s.conflict;$('#aside-health').textContent=good?'采集运行中':'采集待就绪';$('#sync-label').textContent=s.last_sync?'同步 '+s.last_sync.slice(11,19)+' 北京':'尚未完成在线同步';if(s.latest){$('#latest-code').textContent=s.latest.code;$('#latest-issue').textContent='第 '+s.latest.issue+' 期';$('#latest-time').textContent=s.latest.time.replace('T',' ')}$('#daily-clock').textContent=s.settings.daily_enabled?'每日 '+s.settings.daily_time:'日报已暂停';const channels=[['飞书日报',s.configured.feishu?'已配置':'待配置'],['Bark实时提醒',s.configured.bark_devices?s.configured.bark_devices+'台设备':'待配置'],['报警阈值','连续'+s.settings.alarm_threshold+'次未中'],['历史记录',fmt(s.history.records)+'期']];$('#channel-status').innerHTML=channels.map(([a,b])=>`<div class="status-line"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('')}
function renderCards(report){$('#strategy-cards').innerHTML=['auto4','auto5'].map((id,i)=>{const c=report.cases[id],s=statusData?.states[id]||{},v=i?'5':'4';return `<article class="strategy-card ${i?'five':''}"><div class="card-top"><div class="case-label"><span class="case-number">${v}</span><div><b>自动方案 ${v}</b><small>${i?'516组 · 包含1 / 9':'480组 · 包含0 / 9'}</small></div></div><span class="badge ${s.mode==='no_double'?'warn':''}">下期 · ${mode(s.mode)}</span></div><div class="card-middle"><strong>${rate(c.hit_rate)}</strong><span>所选日命中率</span></div><div class="card-progress"><i style="width:${(c.hit_rate||0)*100}%"></i></div><div class="card-bottom"><div><span>✅ 命中 / ❌ 未中</span><b>${fmt(c.hits)} / ${fmt(c.misses)}</b></div><div><span>当前连续未中</span><b>${s.loss_streak??'—'} <small>次</small></b></div><div><span>当日最长错</span><b>${c.daily_max_loss} <small>次</small></b></div></div></article>`}).join('')}
function drawChart(rows4,rows5){const hours=Array.from({length:24},(_,h)=>h),all=[rows4,rows5];const lines=all.map((rows,index)=>{const pts=[];for(const h of hours){const rs=rows.filter(r=>Number(r.time.slice(11,13))===h);if(rs.length)pts.push([32+h*24,145-100*rs.reduce((a,r)=>a+r.hit,0)/rs.length])}const d=pts.map((p,i)=>(i?'L':'M')+p.join(',')).join(' ');return `<path d="${d}" fill="none" stroke="${index?'#ad8c52':'#457755'}" stroke-width="2.2" ${index?'stroke-dasharray="5 4"':''}/>${pts.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="2.2" fill="${index?'#ad8c52':'#457755'}"/>`).join('')}`}).join('');$('#hourly-chart').innerHTML=`<svg viewBox="0 0 610 177" role="img" aria-label="所选日两套方案每小时命中率"><g stroke="#e8ede2" stroke-dasharray="3 4">${[45,95,145].map(y=>`<line x1="32" y1="${y}" x2="585" y2="${y}"/>`).join('')}</g><text x="0" y="49">100</text><text x="5" y="99">50</text><text x="12" y="149">0</text>${[0,4,8,12,16,20,23].map(h=>`<text x="${25+h*24}" y="171">${String(h).padStart(2,'0')}</text>`).join('')}${lines}</svg>`}
function periodSelection(){return {day:$('#overview-day').value,selected:$('#period-case').value,history:$('#period-scope').value==='history'}}
function periodSelectionKey(){return JSON.stringify(periodSelection())}
function periodRow(r){return `<tr><td>${r.issue}<small>${esc(r.time.replace('T',' '))}</small></td><td><span class="code">${esc(r.code)}</span><span class="mark">${r.hit?'✅':'❌'}</span></td><td><span class="badge ${r.mode==='no_double'?'neutral':''}">${mode(r.mode)}</span></td><td>${r.group_count}</td><td>${r.loss_streak} <small>${r.segment_start?'起于 '+r.segment_start:'本期命中'}</small></td><td>${mode(r.next_mode)}${r.mode!==r.next_mode?' ↗':''}</td></tr>`}
function updatePeriodControls(){
 const n=currentRows.length;
 $('#more-periods').hidden=!periodsHasMore;
 $('#more-periods').disabled=periodsBusy;
 $('#more-periods').textContent=periodsBusy?'正在加载…':`继续加载 ${PERIOD_PAGE_SIZE} 期 ↓`;
 $('#period-count').textContent=n?`已加载 ${fmt(n)} 期 · ${currentRows[0].issue}—${currentRows.at(-1).issue}${periodsHasMore?'':' · 已到最早记录'}`:(periodsBusy?'正在加载开奖记录…':'当前范围暂无记录');
}
function renderPeriods(added=null){
 if(added&&currentRows.length>added.length){$('#period-rows').insertAdjacentHTML('beforeend',added.map(periodRow).join(''))}
 else{$('#period-rows').innerHTML=currentRows.length?currentRows.map(periodRow).join(''):`<tr><td colspan="6" class="empty">${periodsBusy?'正在加载…':'当前范围暂无已处理开奖记录。'}</td></tr>`}
 $('#period-export').href=`/api/export/periods.csv?day=${$('#overview-day').value}&case=${$('#period-case').value}`;
 updatePeriodControls();
}
async function loadPeriods(append=false){
 const selection=periodSelection(),key=JSON.stringify(selection);
 if(append&&(periodsBusy||!periodsHasMore||key!==periodsKey))return;
 const generation=append?periodsGeneration:++periodsGeneration;
 if(!append){periodsKey=key;currentRows=[];periodsHasMore=true;$('#new-periods').hidden=true}
 periodsBusy=true;
 if(!append)renderPeriods();else updatePeriodControls();
 const before=append&&currentRows.length?currentRows.at(-1).issue:null;
 try{
  const rows=await api(`/api/periods?day=${selection.day}&case=${selection.selected}&history=${selection.history}&limit=${PERIOD_PAGE_SIZE}${before?'&before='+before:''}`);
  if(generation!==periodsGeneration||key!==periodSelectionKey())return;
  const seen=new Set(currentRows.map(r=>r.issue));
  const added=rows.filter(r=>(before===null||r.issue<before)&&!seen.has(r.issue)&&seen.add(r.issue));
  currentRows.push(...added);periodsHasMore=rows.length===PERIOD_PAGE_SIZE&&added.length>0;
  if(added.length||!append)renderPeriods(append?added:null);
 }finally{
  if(generation===periodsGeneration){periodsBusy=false;updatePeriodControls()}
 }
}
function indicateNewPeriods(s){
 const selection=periodSelection(),latest=s.latest;
 $('#new-periods').hidden=!(latest&&latest.time.slice(0,10)===selection.day&&latest.issue>(currentRows[0]?.issue||0));
}
async function loadOverview({refreshRows=false}={}){
 const day=$('#overview-day').value,generation=++overviewGeneration;
 const [s,r,a,b]=await Promise.all([api('/api/status'),api('/api/report?day='+day),api('/api/periods?day='+day+'&case=auto4&limit=500'),api('/api/periods?day='+day+'&case=auto5&limit=500')]);
 if(generation!==overviewGeneration||day!==$('#overview-day').value)return;
 renderStatus(s);renderCards(r);drawChart(a,b);
 if(refreshRows||!periodsKey)await loadPeriods();else if(periodsKey===periodSelectionKey())indicateNewPeriods(s);
}
let savedReport=null;
async function loadReports(){
 const start=$('#report-start').value,end=$('#report-end').value,key=$('#report-case').value,generation=++reportsGeneration;
 if(!start||!end)return;
 const saved=key==='saved';
 $('#png-export').hidden=saved;$('#send-report').hidden=saved;$('#saved-report-detail').hidden=!saved;
 if(saved){savedReport=null;$('#saved-report-note').textContent='正在读取已保存计划并回测…';}
 const data=await api(saved?`/api/v1/staking/saved_report?start=${start}&end=${end}`:`/api/reports?start=${start}&end=${end}`);
 if(generation!==reportsGeneration||key!==$('#report-case').value||start!==$('#report-start').value||end!==$('#report-end').value)return;
 $('#saved-report-detail').hidden=!saved;$('#png-export').hidden=saved;$('#send-report').hidden=saved;
 if(saved){savedReport=data;renderSavedReport(data);$('#daily-export').href='#';}
 else{reportData=data;$('#saved-report-note').textContent='';renderReports();$('#daily-export').href=`/api/export/daily.csv?start=${start}&end=${end}`;$('#png-export').href='/api/report.png?day='+end;}
}
function renderSavedReport(r){
 const s=r.summary;
 $('#report-totals').innerHTML=[['实际回测期数',fmt(s.periods)],['✅ / ❌',fmt(s.hits)+' / '+fmt(s.misses)],['命中率',rate(s.hit_rate)],['累计模拟净值',fmt(s.net)]].map(([a,b])=>`<div class="total"><small>${esc(a)}</small><b>${esc(b)}</b></div>`).join('');
 const max=Math.max(8,...r.daily.map(d=>d.daily_max_loss));const lengths=Array.from({length:max-1},(_,i)=>max-i);
 $('#report-head').innerHTML='<tr>'+['日期','期数','✅','❌','命中率','当日最长错','跨日最长错','模拟净值',...lengths.map(n=>'连'+n+'错')].map(x=>'<th>'+x+'</th>').join('')+'</tr>';
 $('#report-rows').innerHTML=r.daily.map(d=>'<tr>'+[d.date,d.periods,d.hits,d.misses,rate(d.hit_rate),d.daily_max_loss,d.cross_max_loss,fmt(d.net),...lengths.map(n=>d.loss_runs[n]||0)].map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('');
 $('#saved-report-rows').innerHTML=r.rows.map(x=>`<tr><td>${x.issue}<small>${esc(x.time.replace('T',' '))}</small></td><td>${esc(x.code)} ${x.hit?'✅':'❌'}</td><td>${x.round?'第'+x.round+'把':esc(x.phase)}<small>${esc(selectionLabel(x.variant))}</small></td><td>${x.group_count}<small>每组${esc(x.amount)}</small></td><td>${x.loss_streak}</td><td>${esc(x.net)}<small>${esc(x.balance)}</small></td></tr>`).join('');
 $('#saved-report-note').textContent=r.counting+' 计划版本 '+r.revision+'；'+r.config.rows.map(x=>'第'+x.round+'把 '+selectionLabel(x.variant||String(x.group_count))+' × '+x.amount).join(' → ');
}
function renderReports(){const key=$('#report-case').value,stats=reportData.map(r=>r.cases[key]);let hits=0,n=0,max=0;for(const s of stats){hits+=s.hits;n+=s.periods;max=Math.max(max,s.cross_max_loss)}const totals=[['实际期数',fmt(n)],['✅ 命中 / ❌ 未中',fmt(hits)+' / '+fmt(n-hits)],['所选范围命中率',rate(n?hits/n:null)],['跨日最长未中',max+' 次']];$('#report-totals').innerHTML=totals.map(([a,b])=>`<div class="total"><small>${a}</small><b>${b}</b></div>`).join('');let longest=Math.max(8,...stats.map(s=>s.daily_max_loss));const lengths=Array.from({length:longest-1},(_,i)=>longest-i);$('#report-head').innerHTML='<tr>'+['日期','期数','✅','❌','命中率','当日最长错','跨日最长错',...lengths.map(i=>'连'+i+'错')].map(s=>'<th>'+s+'</th>').join('')+'</tr>';$('#report-rows').innerHTML=reportData.map(r=>{const s=r.cases[key];return `<tr><td>${r.date}${r.complete?'':'<span class="incomplete">未完整</span>'}</td>${[s.periods,s.hits,s.misses,rate(s.hit_rate),s.daily_max_loss,s.cross_max_loss,...lengths.map(i=>s.loss_runs[i]||0)].map(v=>'<td>'+v+'</td>').join('')}</tr>`}).join('')||'<tr><td class="empty">尚无统计</td></tr>'}
async function loadNumbers(v){currentVariant=v;const generation=++numbersGeneration;$('#number-search').value='';const data=await api('/api/numbers/'+v);if(generation!==numbersGeneration)return;currentNumbers=data.numbers;$$('[data-variant]').forEach(b=>b.classList.toggle('active',b.dataset.variant===v));$('#numbers-title').textContent=(v==='720'?'无对子':'号码'+v)+' · '+data.count+'组';$('#number-export').href='/api/export/numbers/'+v;renderNumbers()}
function renderNumbers(){const search=$('#number-search').value,rows=currentNumbers.filter(n=>n.includes(search));$('#number-grid').innerHTML=rows.map(n=>'<span>'+n+'</span>').join('');$('#number-count').textContent=`显示 ${rows.length} / ${currentNumbers.length} 组`}
function renderConfigured(c){$('#credentials-status').innerHTML=[['飞书',c.feishu],['图片',c.images],['Bark '+c.bark_devices+'台',c.bark_devices>0]].map(([n,ok])=>`<span class="badge ${ok?'':'neutral'}">${n} · ${ok?'已配置':'待配置'}</span>`).join('')}
async function loadSettings(){const {settings:s,configured:c}=await api('/api/settings');$('#saved-plan-alarm-enabled').checked=s.saved_plan_alarm_enabled!==false;$('#saved-plan-alarm-threshold').value=s.saved_plan_alarm_threshold||5;$('#alarm-enabled').checked=s.alarm_enabled;$('#plan-alarm-enabled').checked=!!s.plan_alarm_enabled;$('#plan-alarm-threshold').value=s.plan_alarm_threshold||6;$('#plan-alarm-simulation').checked=!!s.plan_alarm_simulation;$('#runtime-alerts').checked=s.runtime_alerts!==false;$('#auto-reconnect').checked=!!s.auto_reconnect;if($('#auto-reconnect-delay'))$('#auto-reconnect-delay').value=s.auto_reconnect_delay_minutes??10;$('#daily-enabled').checked=s.daily_enabled;$('#alarm-threshold').value=s.alarm_threshold;$('#daily-time').value=s.daily_time;$('#bark-cooldown').value=s.bark_cooldown;$('#bark-critical').checked=s.bark_critical;$$('[name="alarm-case"]').forEach(x=>x.checked=s.alarm_cases.includes(x.value));renderConfigured(c);await loadDeliveries()}
async function loadDeliveries(){const rows=await api('/api/deliveries');const statuses={pending:'待发送',blocked:'待配置 / 未补发',sending:'发送中',sent:'接口确认接收',failed:'接口拒绝',uncertain:'结果待核实',expired:'已过期'};const kinds={daily:'日报/号码表',alarm:'连续未中',test:'手动测试',chart:'日报图片',execution_fault:'网络/会话异常',execution_alert:'计划连错/运行异常或恢复'};$('#delivery-rows').innerHTML=rows.length?rows.map(r=>`<tr><td>${esc(r.created.slice(0,19).replace('T',' '))}</td><td>${r.channel==='bark'?'Bark':'飞书'}</td><td>${kinds[r.kind]||esc(r.kind)}</td><td><span class="badge ${r.status==='sent'?'':'neutral'}">${statuses[r.status]||esc(r.status)}</span></td><td>${esc(r.error||'—')}</td></tr>`).join(''):'<tr><td colspan="5" class="empty">尚无发送记录。填写配置后可手动测试。</td></tr>'}
function stakeBase(){
  const first=$('.stake-row');
  const a=first?Number(first.querySelector('[name=amount]').value):0;
  return Number.isFinite(a)&&a>0?a:0.1;
}
let stakePreviewGeneration=0,stakePreviewTimer=null,stakePreviewIssue=null;
function refreshStakePreview(){
 const generation=++stakePreviewGeneration;clearTimeout(stakePreviewTimer);
 $$('.stake-row output').forEach(x=>x.textContent='计算中…');
 stakePreviewTimer=setTimeout(async()=>{
  const rows=$$('.stake-row');if(!rows.length)return;
  if(!$('#stake-form').checkValidity()){rows.forEach(x=>x.querySelector('output').textContent='请检查金额/把次（金额步长0.1）');return;}
  try{
   const payload=stakePayload();
   const result=await api('/api/v1/staking/preview',{method:'POST',body:JSON.stringify(payload)});
   if(generation!==stakePreviewGeneration)return;
   result.rows.forEach((r,i)=>{const el=rows.find(x=>Number(x.querySelector('[name=round]').value)===r.round);if(!el?.isConnected)return;el.querySelector('output').textContent=r.blocked?r.blocked:`${r.count}组 × ${r.amount} = ${Number(r.stake).toFixed(1)}`;el.querySelector('.stake-count-note').textContent=`基础${r.base_count}组 → 实际${r.count}组${r.reference_code?'；参考'+r.reference_code:''}；第${result.expected_issue}期参考预览${r.auto_amount?'；自动'+(r.amount_mode==='profit'?'目标盈利':'保本')+'，实际倍数'+Number((Number(r.amount)/stakeBase()).toFixed(3))+'，假设前把全错累计'+r.cycle_loss:''}；若中本轮净${Number(r.cycle_net_if_hit).toFixed(1)}`;});
   stakePreviewIssue=result.expected_issue;
  }catch(e){if(generation===stakePreviewGeneration)rows.forEach(x=>{if(x.isConnected)x.querySelector('output').textContent='计算失败，请重试';});}
 },300);
}
function addStake(round='',amount='0.1',groups=480,variant=null,excludeSums=[],excludeTriples=false,historyCount=0){
 const selected=groups===729?variant:String(groups);
 const div=document.createElement('div');div.className='stake-row';
 const base=stakeBase(),multiple=(Number(amount)/base)||1;
 div.innerHTML=`<label>第几把<input name="round" type="number" min="1" max="100" value="${esc(round)}" required></label><label>号码组合<select name="group_count">${stakeOptions.map(([value,n,v,label])=>`<option value="${value}"${value===selected?' selected':''}>${label}</option>`).join('')}</select></label><label class="amount-cell">每组金额<input name="amount" type="number" min="0.1" max="1000000" step="0.1" value="${esc(amount)}" required><small>最低0.1，只接受0.1的整数倍</small></label><label class="mult-cell">倍数<input name="multiple" type="number" min="0.1" step="0.1" value="${Number(multiple.toFixed(2))}"><small>= 第1把金额 × 倍数</small></label><div class="stake-subtotal"><span>过滤后的本把合计</span><output aria-live="polite">计算中…</output><small class="stake-count-note"></small></div><button type="button" class="remove" aria-label="移除此把">移除</button><details class="stake-filters"><summary>排除和值 / 豹子 <span class="filter-summary"></span></summary><p class="field-note">只排除本把所选组合中的号码。和值为三位数字之和；豹子如000、111、999。交叠条件只扣除一次。</p><div class="filter-actions"><button type="button" class="secondary" data-sums="low">勾选0～5</button><button type="button" class="secondary" data-sums="high">勾选22～27</button><button type="button" class="secondary" data-sums="clear">清空和值</button></div><div class="sum-checks">${Array.from({length:28},(_,n)=>`<label><input name="exclude_sum" type="checkbox" value="${n}" aria-label="排除和值${n}"${excludeSums.includes(n)?' checked':''}><span>${n}</span></label>`).join('')}</div><label class="inline-check"><input name="exclude_triples" type="checkbox"${excludeTriples?' checked':''}>排除豹子（三位相同）</label><label class="history-field">按每个和值2～25排除最近多少期完整号码<input name="history_count" type="number" min="0" max="20" step="1" value="${Number(historyCount)||0}" required><small>0为关闭；例如4＝每个和值取开奖前最近4期，重复号码照占期数，不补足不同号码。只影响本把，不能使用本期开奖结果。</small></label></details>`;
 const amountEl=div.querySelector('[name=amount]'),multEl=div.querySelector('[name=multiple]');
 const update=()=>{const sums=[...div.querySelectorAll('[name=exclude_sum]:checked')].map(x=>x.value),triples=div.querySelector('[name=exclude_triples]').checked;div.querySelector('.filter-summary').textContent=(sums.length?'和值 '+sums.join('、'):'未排除和值')+(triples?'；去豹子':'')+(Number(div.querySelector('[name=history_count]').value)?'；去最近'+Number(div.querySelector('[name=history_count]').value)+'期历史':'');refreshStakePreview();};
 multEl.oninput=()=>{const m=Number(multEl.value);if(m>0){amountEl.value=(stakeBase()*m).toFixed(2);update();invalidateSimulation();}};
 amountEl.oninput=()=>{const a=Number(amountEl.value),b=stakeBase();if(b>0&&a>0)multEl.value=Number((a/b).toFixed(2));update();};
 div.addEventListener('change',update);
 div.querySelector('[name=history_count]').oninput=update;
 div.querySelectorAll('[data-sums]').forEach(button=>button.onclick=()=>{const kind=button.dataset.sums;div.querySelectorAll('[name=exclude_sum]').forEach(x=>{if(kind==='clear')x.checked=false;else if(kind==='low'&&Number(x.value)<=5||kind==='high'&&Number(x.value)>=22)x.checked=true;});div.dispatchEvent(new Event('input',{bubbles:true}));update();});
 div.querySelector('.remove').onclick=()=>{div.remove();planConfigDirty=true;if(autobetData)renderExecutionStrategy(autobetData);invalidateSimulation();refreshStakePreview();};
 $('#stake-rows').append(div);update();
}
async function loadStake(){$('#preset-history-plan').disabled=true;const s=await api('/api/v1/staking/schema');$('#stake-rows').innerHTML='';(s.rows.length?s.rows:[{round:1,group_count:480,amount:'0.1'}]).forEach(r=>addStake(r.round,r.amount,r.group_count,r.variant,r.exclude_sums||[],r.exclude_triples||false,r.history_count||0));if($('#auto-break-even'))$('#auto-break-even').checked=!!s.amount_rule?.enabled;$('#profit-rounds').value=s.amount_rule?.profit_rounds||2;$('#profit-guarantee').checked=!!s.amount_rule?.guarantee_profit;$('#gap-reset-on-hit').checked=!!s.amount_rule?.gap_reset_on_hit;$('#profit-target').value=s.amount_rule?.profit_target||'0.1';const rule=s.switch_rule||{enabled:true,loss_trigger:5,high_amount:'10',brother_hit_target:5};$('#switch-enabled').checked=rule.enabled;$('#switch-loss').value=rule.loss_trigger;$('#switch-amount').value=rule.high_amount;$('#switch-target').value=rule.brother_hit_target;renderSwitchRule();renderSwitchLive();await loadSpecial();if(autobetData)renderExecutionStrategy(autobetData);if(!$('#simulation-end').value){const end=new Date(dayNow()+'T12:00:00+08:00');end.setDate(end.getDate()-1);$('#simulation-end').value=end.toISOString().slice(0,10);end.setDate(end.getDate()-6);$('#simulation-start').value=end.toISOString().slice(0,10)}$('#preset-history-plan').disabled=false;}
function stakePayload(){return {amount_rule:{enabled:!!$('#auto-break-even')?.checked,payout:996,profit_rounds:Number($('#profit-rounds').value),guarantee_profit:$('#profit-guarantee').checked,gap_reset_on_hit:$('#gap-reset-on-hit').checked,profit_target:$('#profit-target').value},rows:$$('.stake-row').map(x=>({round:Number(x.querySelector('[name=round]').value),group_count:stakeChoice(x.querySelector('[name=group_count]').value)[1],variant:stakeChoice(x.querySelector('[name=group_count]').value)[2],amount:x.querySelector('[name=amount]').value,exclude_sums:[...x.querySelectorAll('[name=exclude_sum]:checked')].map(el=>Number(el.value)),exclude_triples:x.querySelector('[name=exclude_triples]').checked,history_count:Number(x.querySelector('[name=history_count]').value)})),switch_rule:{enabled:$('#switch-enabled').checked,loss_trigger:Number($('#switch-loss').value),high_amount:$('#switch-amount').value,brother_hit_target:Number($('#switch-target').value)}}}
function renderSimulation(r){simulationCsv=r.csv;$('#download-simulation').hidden=false;const s=r.summary;$('#simulation-summary').innerHTML=[['实际模拟期数',fmt(s.periods)],['兄弟✅ / 无对子✅',fmt(s.brother_hits)+' / '+fmt(s.no_double_hits)],['729模式✅',fmt(s.position_hits||0)],['高金额阶段兄弟✅',fmt(s.high_brother_hits)],['进入 / 完成高金额轮次',s.high_entries+' / '+s.high_exits],['最长连续未中',s.max_loss+'期'],['累计模拟净值',fmt(s.net)]].map(([a,b])=>`<div class="total"><small>${esc(a)}</small><b>${esc(b)}</b></div>`).join('');$('#simulation-rows').innerHTML=r.rows.map(x=>`<tr><td>${x.issue}<small>${esc(x.time.replace('T',' '))}</small></td><td>${esc(x.code)} ${x.hit?'✅':'❌'}</td><td>${x.phase} / 第${x.round}把</td><td>${esc(selectionLabel(x.variant))}<small>实际${x.group_count}组 / 每组${esc(x.amount)}</small></td><td>${x.high_brother_hits}</td><td>${x.next_phase} / 第${x.next_round}把</td><td>${esc(x.net)}<small>${esc(x.balance)}</small></td><td>${esc(x.event||'—')}</td></tr>`).join('');$('#simulation-note').textContent=`显示最后${r.rows.length}期，CSV包含本次全部${s.periods}期。使用区间内已采集数据；期末阶段：${s.ending_phase}，本轮高金额兄弟累计命中${s.ending_high_brother_hits}。`}
$('#run-simulation').onclick=()=>action($('#run-simulation'),async()=>{if(!$('#stake-form').reportValidity())return;const start=$('#simulation-start').value,end=$('#simulation-end').value;if(!start||!end){toast('请选择完整的起止日期',true);return}const r=await api('/api/v1/staking/simulate',{method:'POST',body:JSON.stringify({...stakePayload(),start,end})});renderSimulation(r);toast('历史模拟完成')});
$('#download-simulation').onclick=()=>{const url=URL.createObjectURL(new Blob([simulationCsv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='历史模拟明细.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};

async function start(){const session=await api('/api/session');csrf=session.csrf;$('#login').hidden=true;$('#app').hidden=false;const day=dayNow();$('#overview-day').value=day;$('#report-end').value=day;const date=new Date(day+'T12:00:00+08:00');date.setDate(date.getDate()-6);$('#report-start').value=date.toISOString().slice(0,10);showPage(location.hash.slice(1)||'overview');await loadOverview()}
$('#login-form').onsubmit=e=>{e.preventDefault();action(e.submitter,async()=>{try{const r=await api('/api/login',{method:'POST',body:JSON.stringify({password:new FormData(e.target).get('password')})});csrf=r.csrf;sessionToken=r.token||'';e.target.reset();$('#login-error').textContent='';await start()}catch(err){$('#login-error').textContent=err.message}})};
$$('[data-page]').forEach(b=>b.onclick=()=>showPage(b.dataset.page));$$('[data-jump]').forEach(b=>b.onclick=()=>showPage(b.dataset.jump));$('#logout').onclick=()=>action($('#logout'),async()=>{await api('/api/logout',{method:'POST'});location.reload()});$('#refresh').onclick=()=>action($('#refresh'),async()=>{toast((await api('/api/collector/refresh',{method:'POST'})).message)});
$('#overview-day').onchange=()=>{loadPeriods().catch(e=>toast(e.message,true));loadOverview().catch(e=>toast(e.message,true))};$('#period-case').onchange=()=>loadPeriods().catch(e=>toast(e.message,true));$('#period-scope').onchange=()=>loadPeriods().catch(e=>toast(e.message,true));$('#more-periods').onclick=()=>loadPeriods(true).catch(e=>toast(e.message,true));$('#new-periods').onclick=()=>action($('#new-periods'),async()=>{await loadPeriods();$('#period-panel').scrollIntoView({block:'start'})});$('#load-reports').onclick=()=>action($('#load-reports'),loadReports);$('#report-case').onchange=()=>loadReports().catch(e=>toast(e.message,true));$('#send-report').onclick=()=>action($('#send-report'),async()=>toast((await api('/api/reports/send',{method:'POST',body:JSON.stringify({date:$('#report-end').value})})).message));
$$('[data-variant]').forEach(b=>b.onclick=()=>action(b,()=>loadNumbers(b.dataset.variant)));$('#number-search').oninput=renderNumbers;$('#copy-numbers').onclick=()=>action($('#copy-numbers'),async()=>{await navigator.clipboard.writeText(currentNumbers.join('\n'));toast('已复制 '+currentNumbers.length+'组号码')});
$('#settings-form').onsubmit=e=>{e.preventDefault();action(e.submitter,async()=>{const s={saved_plan_alarm_enabled:$('#saved-plan-alarm-enabled').checked,saved_plan_alarm_threshold:Number($('#saved-plan-alarm-threshold').value),plan_alarm_enabled:$('#plan-alarm-enabled').checked,plan_alarm_threshold:Number($('#plan-alarm-threshold').value),plan_alarm_simulation:$('#plan-alarm-simulation').checked,runtime_alerts:$('#runtime-alerts').checked,auto_reconnect:$('#auto-reconnect').checked,...($('#auto-reconnect-delay')?{auto_reconnect_delay_minutes:Number($('#auto-reconnect-delay').value)}:{}),alarm_enabled:$('#alarm-enabled').checked,alarm_cases:$$('[name="alarm-case"]:checked').map(x=>x.value),alarm_threshold:Number($('#alarm-threshold').value),daily_enabled:$('#daily-enabled').checked,daily_time:$('#daily-time').value,bark_cooldown:Number($('#bark-cooldown').value),bark_critical:$('#bark-critical').checked};await api('/api/settings',{method:'PUT',body:JSON.stringify(s)});toast('提醒设置已保存');renderStatus(await api('/api/status'))})};
$('#credentials-form').onsubmit=e=>{e.preventDefault();action(e.submitter,async()=>{const f=new FormData(e.target),body={clear:f.getAll('clear')};for(const key of ['feishu_webhook','feishu_signing_secret','feishu_app_id','feishu_app_secret'])if(f.get(key).trim())body[key]=f.get(key).trim();if(f.get('bark_urls').trim())body.bark_urls=f.get('bark_urls').split('\n').map(x=>x.trim()).filter(Boolean);const r=await api('/api/credentials',{method:'PUT',body:JSON.stringify(body)});e.target.reset();renderConfigured(r.configured);toast('连接配置已保存，密钥不回显');renderStatus(await api('/api/status'))})};
$$('[data-test]').forEach(b=>b.onclick=()=>action(b,async()=>toast((await api('/api/notifications/test/'+b.dataset.test,{method:'POST'})).message)));$('#reload-deliveries').onclick=()=>action($('#reload-deliveries'),loadDeliveries);$('#add-stake').onclick=()=>{planConfigDirty=true;if(autobetData)renderExecutionStrategy(autobetData);invalidateSimulation();const round=Math.max(0,...$$('.stake-row').map(x=>Number(x.querySelector('[name=round]').value)))+1;if(round>100){toast('最多设置到第100把',true);return}addStake(round)};$('#stake-form').onsubmit=e=>{e.preventDefault();executionChange(e.submitter,async()=>{await api('/api/v1/staking/plan_config',{method:'PUT',body:JSON.stringify(stakePayload())});planConfigDirty=false;await loadAutobet();toast('计划参数已保存，所选方案不变；当前执行已停止')})};
start().catch(e=>{if(!/请先登录/.test(e.message))$('#login-error').textContent=e.message});setInterval(()=>{if(!$('#app').hidden&&activePage==='overview')loadOverview().catch(()=>{});if(!$('#app').hidden&&activePage==='settings')loadDeliveries().catch(()=>{})},15000);
if('IntersectionObserver' in window){const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)&&!$('#app').hidden&&activePage==='overview'&&periodsKey&&periodsHasMore&&!periodsBusy)loadPeriods(true).catch(e=>toast(e.message,true))},{rootMargin:'0px 0px 180px 0px'});observer.observe($('#period-sentinel'))}
$('#logout-mobile').onclick=()=>action($('#logout-mobile'),async()=>{await api('/api/logout',{method:'POST'});location.reload()});

// Exports from Pages use the in-memory authenticated session; tokens never enter URLs.
document.addEventListener('click',event=>{const a=event.target.closest('a');if(!API_BASE||!a)return;const path=a.getAttribute('href');if(!path?.startsWith('/api/'))return;event.preventDefault();const tab=a.target==='_blank'?window.open('about:blank','_blank'):null;(async()=>{try{const response=await request(path);if(!response.ok)throw Error('导出失败，请重新登录后重试');const blob=await response.blob(),url=URL.createObjectURL(blob);if(tab){tab.location=url}else{const link=document.createElement('a');link.href=url;const m=(response.headers.get('Content-Disposition')||'').match(/filename="([^"\r\n]+)"/);link.download=m?m[1]:'report';document.body.append(link);link.click();link.remove()}setTimeout(()=>URL.revokeObjectURL(url),60000)}catch(e){if(tab)tab.close();toast(e.message,true)}})()});

function invalidateSimulation(){if(!simulationCsv)return;simulationCsv='';$('#download-simulation').hidden=true;$('#simulation-summary').innerHTML='';$('#simulation-rows').innerHTML='';$('#simulation-note').textContent='配置或日期已更改，请重新运行模拟。'}
$('#stake-form').addEventListener('input',invalidateSimulation);$('#stake-form').addEventListener('input',()=>{planConfigDirty=true;if(autobetData)renderExecutionStrategy(autobetData)});$('#stake-form').addEventListener('change',()=>{invalidateSimulation();refreshStakePreview();planConfigDirty=true;if(autobetData)renderExecutionStrategy(autobetData)});$('#simulation-start').onchange=invalidateSimulation;$('#simulation-end').onchange=invalidateSimulation;

/* ---------- 自动投注（云端计划 + 本机执行器） ---------- */
let autobetData=null,executionInputsDirty=false,strategyBusy=false,configBusy=false,planConfigDirty=false,specialConfigDirty=false,autobetGeneration=0,runModeInitialized=false;
let autobetRefreshTask=null,autobetRefreshController=null;
const strategyNames={plan:'普通计划',high:'高金额切换',special:'特殊规则'};
async function executionChange(button,fn){
 if(strategyBusy||configBusy){toast('正在保存或切换执行设置，请等待完成',true);return;}
 configBusy=true;++executionActionVersion;++autobetGeneration;
 $('#execution-strategy').disabled=true;$('#start-sim').disabled=true;$('#start-site').disabled=true;
 await action(button,async()=>{try{await fn()}finally{await loadAutobet(true).catch(()=>{});configBusy=false;if(autobetData)renderExecutionStrategy(autobetData);}});
}
function renderExecutionStrategy(s){
 // Old cached HTML can briefly load a newer JS asset during deployment.
 // Create the advisory placeholders rather than failing on missing elements.
 for(const [id,cls] of [['execution-recovery-advisory','field-note'],['real-session-warning','execution-readiness']]){
  if(!$('#'+id)){const el=document.createElement('p');el.id=id;el.className=cls;el.hidden=true;el.setAttribute('role','status');$('#execution-live-health').before(el);}
 }
 const selected=s.execution_strategy||(s.special_rule?.enabled?'special':s.rule?.enabled?'high':'plan');
 $('#execution-strategy').value=selected;
 if(!runModeInitialized){$('#execution-mode').value=s.mode||'single';runModeInitialized=true;}
 if(!planConfigDirty)$('#switch-enabled').checked=selected==='high';if(!specialConfigDirty)$('#sp-enabled').checked=selected==='special';
 const r=s.rule||{},sp=s.special_rule||{};
 const descriptions={plan:'按金额计划逐把循环，命中回首把；不启用高金额切换或特殊把。',high:`连续${r.loss_trigger||'—'}错后，下一把从首把改为每组${r.high_amount||'—'}；累计兄弟命中${r.brother_hit_target||'—'}把后恢复。`,special:`连续${sp.loss_trigger||'—'}错后仍按普通金额等待命中，命中后的下一把使用${selectionLabel(sp.special_mode||'720')}，每组${sp.special_amount||'—'}；该把无论中错都重置。特殊规则优先，不同时运行高金额切换。`};
 $('#execution-strategy-description').textContent='当前选择：'+strategyNames[selected]+'。'+descriptions[selected];
 const recovery=s.recovery_required;$('#execution-recovery').hidden=!recovery;
 if(recovery){$('#execution-recovery-note').textContent=`第${recovery.issues.join('、')}期正在自动只读核账，当前保留第${s.state.round}把。实际号码与金额核实后自动入账；部分成交不按完整输赢推进，也不补发旧期。${s.auto_recovery?.eligible?'原连续运行将在连接及核账通过后自动恢复，无需开闸或确认。':'手动停止仍有效，核账不会替你开启执行。'}${s.reconciliation_error?' 核账提示：'+s.reconciliation_error.message:''}`;for(const id of ['recovery-continue','recovery-reset'])$('#'+id).disabled=!!(s.enabled||s.gate||s.reconciliation_count||s.pending||configBusy||strategyBusy);}
 const advisory=s.recovery_notice;$('#execution-recovery-advisory').hidden=!advisory||!!recovery;
 if(advisory)$('#execution-recovery-advisory').textContent=`第${advisory.issue}期实际成交已核对，保留第${advisory.round}把及金额。本提醒不阻止开始，旧期不补发。自动恢复只延续原连续运行授权，手动停止仍有效。`;
 const session=s.site_session||{ready:false,reason:'正在读取会话核验状态'};
 $('#real-session-warning').hidden=session.ready;
 $('#real-session-warning').textContent='站点执行未就绪：'+session.reason+'。请更新有效Cookie并仅检查会话；模拟和历史回测仍可使用。';
 const problems=[];if(s.maintenance)problems.push('网站正在维护更新，禁止开始执行；维护结束后解除');if(recovery)problems.push('异常订单正在自动核账');if(s.strategy_reset_required)problems.push('方案已切换：先核对旧订单，再重置把次');
 if(planConfigDirty)problems.push('计划参数尚未保存');
 if(selected==='special'&&specialConfigDirty)problems.push('特殊参数尚未保存');
 if(s.reconciliation_count){const live=(s.orders||[]).filter(o=>activeReservation(o,s)).length;problems.push(live===s.reconciliation_count?'本期已预留，等待执行器提交回报':`${s.reconciliation_count}条历史执行记录待核对`);}
 if(s.pending)problems.push(`${s.pending}条订单待结算`);
 if(s.next?.blocked)problems.push(s.next.blocked);
 if(!s.plan_rows)problems.push('请先保存计划参数');
 $('#execution-readiness').textContent=problems.length?problems.join('；')+'。开始按钮保持禁用，历史回测不受影响。':(s.enabled?'执行开关已开启；'+executionRuntimeSummary(s).detail+'。需要停止时点“停止并关闸”。':'当前已停止。请核对会话、本期金额及执行保护后选择开始方式。');
 const blocked=strategyBusy||configBusy||s.enabled||problems.length>0;$('#start-sim').disabled=blocked;$('#start-site').disabled=blocked||!session.ready;$('#execution-strategy').disabled=strategyBusy||configBusy;
 renderSwitchRule();
}
function autobetBadge(text,kind){const el=$('#autobet-badge');if(!el)return;el.textContent=text;el.className='badge '+(kind||'neutral')}
function activeReservation(o,s,now=Date.now()){
 const age=now-Date.parse(o?.created||'');
 return !!s?.enabled&&o?.status==='reserved'&&!o.reconciliation&&Number.isFinite(age)&&age>=0&&age<300000;
}
function executionRuntimeSummary(s,now=Date.now()){
 if(!s.enabled)return s.auto_recovery?.eligible?{label:'自动恢复等待中',detail:s.auto_recovery.last_result||'等待冷却及只读核验，旧期不重发',kind:'warn'}:{label:'已停止',detail:'执行开关关闭，不提交新单',kind:'neutral'};
 const p=s.executor_progress||{},age=now-Date.parse(p.observed_at||'');
 const fresh=p.fresh&&p.control_epoch===String(s.control_epoch)&&Number.isFinite(age)&&age>=-5000&&age<=(p.stage==='submitting'?180000:90000);
 const prefix=s.dry_run?'模拟 · ':'';
 if(s.pending)return {label:prefix+'等待开奖结算',detail:'已有完整回报，等待开奖结果后推进把次',kind:'warn'};
 if(s.reconciliation_count&&!(s.orders||[]).some(o=>activeReservation(o,s,now)))return {label:'等待成交核账',detail:'异常记录尚未核清，不补发旧单',kind:'warn'};
 if(!fresh)return {label:'已开启 · 等待执行器状态',detail:p.available?'执行器状态回报已过期；开关开启不代表正在提交':'尚未收到执行器状态回报，不能据此认定实际提交中',kind:'warn'};
 const labels={checking:'核对执行条件',waiting_draw:'等待开奖同步',waiting_window:'等待下一可投窗口',waiting_plan:'等待计划就绪',submitting:'已授权 · 等待提交回报',awaiting_result:'等待开奖结算',already_submitted:'本期已处理 · 等待下一期',paused:'已开启 · 执行器暂停',recovering:'连接或成交核验中',error:'执行器异常'};
 let detail=p.detail||labels[p.stage]||'等待执行条件';
 if(p.stage==='waiting_window')detail=`第${p.issue||'—'}期距封盘剩${p.remaining_seconds??'—'}秒，开始至少需要${p.required_seconds??'—'}秒；本期跳过，不补单`;
 if(p.stage==='waiting_draw')detail=`等待上一期开奖结果连续入库${p.issue?'；站点当前第'+p.issue+'期':''}${p.expected_issue?'，计划当前仅到第'+p.expected_issue+'期':''}；不使用旧把次提交`;
 if(p.stage==='submitting')detail=`第${p.issue||'—'}期已授权${p.group_count||'—'}组，等待明确回报；停止将阻断后续批次`;
 return {label:prefix+(labels[p.stage]||'等待执行条件'),detail,kind:['checking','submitting','already_submitted'].includes(p.stage)?'':'warn'};
}
function executionProgressMessage(s,source=statusData,now=Date.now()){
 const orders=s.orders||[],last=orders[0],waiting=orders.find(o=>o.status==='pending');
 const submitting=orders.find(o=>activeReservation(o,s,now));
 let text=executionRuntimeSummary(s,now).detail+' · 页面最近刷新 '+(s.updated||new Date(now).toISOString()).slice(11,19)
   +(submitting?' · 第'+submitting.issue+'期已预留，等待本期提交回报，请勿重复开始':waiting?' · 等待第'+waiting.issue+'期开奖结算后推进把次':s.enabled?' · 等待下一期满足执行条件':' · 自动执行已停止')
   +(last?' · 最近执行记录第'+last.issue+'期':' · 尚无执行回报');
 if(!s.enabled&&s.auto_recovery?.eligible){
  const recovery=s.auto_recovery,seconds=recovery.remaining_seconds;
  if(seconds>0)text+=' · 网络恢复等待 '+Math.floor(seconds/60)+'分'+String(seconds%60).padStart(2,'0')+'秒；到时仍须只读核验，未知单不重发';
  else text+=' · 自动只读恢复检查中：'+(recovery.last_result||(seconds===null?'等待时间不可确认，请手动核对':'等待连接和成交核验，未知单不重发'));
 }
 if(!s.enabled&&s.auto_recovery?.cancelled)text+=' · 自动恢复已取消：'+(s.auto_recovery.cancel_reason||'手动控制已变化');
 if(s.enabled&&last?.created&&now-Date.parse(last.created)>480000){
  const latest=source?.latest,stamp=latest?.time||'';
  const drawAt=Date.parse(stamp&&(/[zZ]$|[+-]\d\d:\d\d$/.test(stamp)?stamp:stamp+'+08:00'));
  const syncAge=now-Date.parse(source?.last_sync||'');
  const fresh=Number.isFinite(syncAge)&&syncAge>=0&&syncAge<180000&&!source.collector_error&&!source.gap&&!source.conflict;
  const unresolved=Number(s.reconciliation_count)>0||orders.some(o=>['reserved','unknown','partial'].includes(o.status));
  if(fresh&&!unresolved&&latest&&last.issue>=latest.issue&&Number.isFinite(drawAt)&&now-drawAt>480000)
   text+=' · 最新开奖仍为第'+latest.issue+'期（'+stamp.slice(11,19)+'），采集正在同步，可能处于开奖间隔；等待新开奖，不重复提交';
  else text+=' · 已超过8分钟无新回报，请检查采集、会话或执行器；运行开关不等于正在推进';
 }
 return text;
}
function renderAutobetStatus(s){
  try{renderGate(s)}catch(e){}
  const on=s.enabled;
  const dot=$('#ab-dot');
  dot.className='ab-dot '+(on?(s.dry_run?'':'run'):'stop');
  $('#ab-state-text').textContent = executionRuntimeSummary(s).label;
  const stop=s.stop;
  const modeText = s.mode==='continuous' ? '连续运行' : '只跑本期';
  $('#ab-state-sub').textContent = on
    ? (modeText + (s.stop_requested?' · 已请求停止（本期后不再开新期）':' · 每 20 秒检查新一期'))
    : (stop? '停止于 '+String(stop.at).slice(5,19).replace('T',' ') : '未运行');
  if(!on&&stop?.reason)$('#ab-state-sub').textContent+=' · '+stop.reason;
  const last=(s.orders||[])[0];
  $('#execution-live-health').textContent=executionProgressMessage(s);
  const n=s.next||{};
  $('#ab-kpi-plan').textContent = n.blocked? '待配置计划' : ('第 '+n.round+' 把 · '+n.group_count+' 组');
  const cap=s.max_single||0, stake=n.blocked?0:Number(n.amount)*n.count;
  const ra=document.getElementById('real-amount');
  if(ra) ra.textContent = n.blocked? '—' : (stake.toFixed(2)+' 元');
  const capEl=$('#ab-cap-hint');
  if(capEl) capEl.textContent = cap>0 ? ('单期上限 '+cap+' 元' + (stake>cap? ' · 本期 '+stake.toFixed(2)+' 元已超限，会被拒绝':'')) : '未设单期上限';
  if(capEl&&s.reconciliation_count){const live=(s.orders||[]).filter(o=>activeReservation(o,s)).length;capEl.textContent+=live===s.reconciliation_count?' · 本期已预留，等待执行回报，禁止重复提交':` · 有${s.reconciliation_count}条执行记录待核对，禁止新执行`;}
  $('#ab-kpi-amount').textContent = n.blocked? '—' : (n.amount+' × '+n.count+' 注 ≈ '+(Number(n.amount)*n.count).toFixed(2));
  $('#ab-kpi-placed').textContent = last? (last.placed+' 注 · 第'+last.issue+'期') : '—';
  $('#ab-kpi-spent').textContent = s.stake_total? (s.stake_total+' 元') : '0 元';
  $('#ab-kpi-left').textContent = '按计划';
  $('#ab-stop').disabled = false;
}
function orderReconciliationText(o,s=autobetData){
 if(activeReservation(o,s))return `${o.placed}组回执已确认<br><small>本期已预留，等待执行器完成回报；不代表实际仅成交这些组数。</small>`;
 const c=o.reconciliation;
 if(c?.verified)return `实际${c.actual_count}组 · ${esc(c.actual_stake)}元<br><small>回执确认${o.placed}组；返${esc(c.actual_bonus)}，净${esc(c.actual_net)}；异常记录未自动推进把次</small>`;
 if(c)return `${o.placed}组已确认<br><small>核账未通过：${esc(c.errors.join('；'))}，保持阻断</small>`;
 return `${o.placed}组${['unknown','partial','reserved'].includes(o.status)?'<br><small>仅成功回执；实际数量待只读核账，未确认不代表未成交</small>':''}`;
}
function orderReconciliationControls(o,s){
 if(!['reserved','partial','unknown','reviewed'].includes(o.status))return '';
 if(activeReservation(o,s))return '<small class="reconciliation-note" role="status">正在等待本期提交回报，请勿重复开始。如需中止，请使用上方“停止并关闸”。</small>';
 const c=o.reconciliation,stopped=!s.enabled&&!s.gate;
 const failure=s.reconciliation_error?.issue===o.issue?s.reconciliation_error:null;
 let hint='',label='确认实际成交',ready=!!c?.verified&&stopped;
 if(o.status==='reviewed')hint='实际成交已核实并确认；不会补单或自动启动。';
 else if(!stopped){hint='核账需要先停止并关闸；请使用上方“停止并关闸”。开闸后核账会暂停。';label=c?.verified?'确认前先停止并关闸':'等待停止并核账';}
 else if(c?.verified)hint=`只读核账已通过：实际${c.actual_count}组，可确认；确认不会补单或自动启动。`;
 else if(c){hint='明细校验未通过：'+(c.errors||[]).join('；')+'。可重新只读核账。';label='等待核账通过';}
 else if(failure){hint=(failure.at?'最近核账 '+failure.at.slice(5,19).replace('T',' ')+'：':'')+failure.message+'。可点击“重新只读核账”；不会补单。';label='核账未完成';}
 else{hint='等待该期结束并完成只读核账。执行器约90秒复查一次，网络失败可能延后；通过后才能确认。';label='等待核账通过';}
 return ` <button type="button" class="text-button" data-reconcile="${o.issue}">${failure||c&&!c.verified?'重新只读核账':'只读核账'}</button>`+
  (o.status==='reviewed'?'':` <button type="button" class="text-button" data-review="${o.issue}" ${ready?'':'disabled'}>${label}</button>`)+
  `<small class="reconciliation-note" role="status">${esc(hint)}</small>`;
}
async function requestOrderReconciliation(issue){
 const fresh=await api('/api/v1/autobet/status');
 renderAutobet(fresh);
 if(fresh.enabled||fresh.gate){toast('核账尚未开始：请先在“本期执行计划”点击“停止并关闸”，再点击只读核账；不会自动停掉你正在运行的计划',true);return;}
 const r=await api(`/api/v1/autobet/orders/${issue}/reconcile-request`,{method:'POST'});
 toast(r.message);await loadAutobet(true);
}
function renderOrderReview(s){
 const panel=$('#execution-review-panel'),items=$('#autobet-orders');
 if(!panel||!items)return;
 const rows=(s.orders||[]).filter(o=>['unknown','partial','reserved'].includes(o.status)&&!activeReservation(o,s));
 const live=(s.orders||[]).filter(o=>activeReservation(o,s)).length;
 const missing=Math.max(0,Number(s.reconciliation_count||0)-live-rows.length);
 panel.hidden=!rows.length&&!missing;
 items.innerHTML=rows.map(o=>`<div class="reconciliation-item"><p><b>第${esc(o.issue)}期 · ${o.status==='partial'?'部分成交待核对':o.status==='unknown'?'成交结果未知':'等待核对提交回报'}</b></p><p>${orderReconciliationText(o,s)}</p>${orderReconciliationControls(o,s)}</div>`).join('')+
  (missing?`<p>还有${missing}条记录等待后台核账，当前不能开始新的执行。请留意上方运行状态。</p>`:'');
}
function renderOrderHistory(s){
 const target=$('#order-history');if(!target)return;
 const labels={settled:'已结算',simulated:'模拟结算',partial:'部分成交待核对',unknown:'成交结果未知',reviewed:'已人工核对',cancelled:'未成交取消',reserved:'等待提交回报',pending:'待结算'};
 target.innerHTML=(s.orders||[]).map(o=>`<tr><td>${esc(o.issue)}</td><td>${esc(o.round??'—')}</td><td>${esc(o.group_count??'—')}</td><td>${esc(o.amount??'—')}</td><td>${orderReconciliationText(o,s)}</td><td>${esc(labels[o.status]||o.status||'未知')}</td><td>${esc(o.code||'—')}${o.hit==null?'':o.hit?' · 中':' · 未中'}</td><td>${esc((o.created||'').slice(5,19).replace('T',' ')||'—')}</td></tr>`).join('')||'<tr><td colspan="8" class="empty">暂无投注记录</td></tr>';
}
function renderAutobet(s){
  autobetData=s;
  if(activePage==='staking'&&$$('.stake-row').length&&s.next?.reference_issue!=null&&stakePreviewIssue!==s.next.reference_issue+(s.next.variant==='729_gap'?2:1))refreshStakePreview();
  renderExecutionStrategy(s);
  renderAutobetStatus(s);
  const on=s.enabled;
  const actualState=executionRuntimeSummary(s);
  autobetBadge(actualState.label,actualState.kind);
  $('#stake-exec-state').textContent=on?(s.dry_run?'模拟中':'真实投注'):'未启用';
  if(!$('#autobet-site').value)$('#autobet-site').value=s.site||'https://s4.sd3568.xyz';
  if(!$('#autobet-account').value)$('#autobet-account').value=s.account||'';
  if(!executionInputsDirty){
  $('#autobet-dry').checked=!!s.dry_run;
  $('#autobet-lead').value=s.lead_seconds||120;
  if(s.max_single!=null && !$('#autobet-maxsingle').dataset.touched) $('#autobet-maxsingle').value=s.max_single;
  }
  const n=s.next;
  $('#autobet-plan').innerHTML = (!n||n.blocked)
    ? `<p class="field-note">${esc(n?.blocked||'先在下方保存一份金额计划草稿')}</p>`
    : `<div class="plan-grid">
        <div><small>第几把</small><b>第 ${n.round} 把</b></div>
        <div><small>号码组合</small><b>${esc(selectionLabel(n.variant))}</b></div>
        <div><small>每组金额</small><b>${esc(n.amount)}</b></div>
        <div><small>本期合计</small><b>${esc(n.planned_stake)}</b></div>
        <div><small>金额阶段</small><b>${n.phase}</b></div>
        <div><small>连续未中</small><b>${s.state.loss} 次</b></div>
      </div><p class="field-note">执行器会把 ${n.count} 个号码逐个下注，每个 ${esc(n.amount)}；本期实际计划注数 ${n.count}（基础${n.base_group_count||n.group_count}组）。${n.exclude_sums?.length?'排除和值 '+esc(n.exclude_sums.join('、'))+'。':''}${n.exclude_triples?'已排除豹子。':''}${n.history_count?'每个和值2～25排除开奖前最近'+n.history_count+'期完整号码。':''}${n.auto_amount?'自动保本：本轮累计亏损 '+esc(n.cycle_loss)+'，按996倍及0.1步长计算。':''}上次投注期号：${s.state.last_issue??'—'}。${n.reference_code?'参考第 '+n.reference_issue+' 期 '+esc(n.reference_code)+'，各位置各排除一个数字。':''}</p>`;
  renderOrderReview(s);
  renderOrderHistory(s);
}
function loadAutobet(force=false){
 if((strategyBusy||configBusy)&&!force)return Promise.resolve();
 if(autobetRefreshTask&&!force)return autobetRefreshTask;
 if(force)autobetRefreshController?.abort();
 const generation=++autobetGeneration;
 const controller=typeof AbortController==='undefined'?null:new AbortController();autobetRefreshController=controller;
 const timer=controller?setTimeout(()=>controller.abort(),20000):null;
 const task=(async()=>{
  try{const s=await api('/api/v1/autobet/status',controller?{signal:controller.signal}:{});if(generation===autobetGeneration)renderAutobet(s)}
  catch(e){if(generation===autobetGeneration)$('#execution-live-health').textContent='页面刷新失败，当前显示上次状态；服务器可能仍在运行，请刷新核对。'+(e.name==='AbortError'?'请求已超时。':e.message);throw e}
  finally{if(timer)clearTimeout(timer);if(autobetRefreshTask===task){autobetRefreshTask=null;autobetRefreshController=null;}}
 })();autobetRefreshTask=task;return task;
}
$('#execution-strategy').onchange=()=>action($('#execution-strategy'),async()=>{
 const strategy=$('#execution-strategy').value;
 if(!autobetData){toast('正在读取执行状态，请稍后选择',true);return;}
 if(configBusy){toast('请等待参数保存完成后再切换方案',true);return;}
 strategyBusy=true;++executionActionVersion;++autobetGeneration;$('#start-sim').disabled=true;$('#start-site').disabled=true;
 try{const fresh=await api('/api/v1/autobet/status');const r=await api('/api/v1/autobet/strategy',{method:'PUT',body:JSON.stringify({strategy,expected_epoch:fresh.control_epoch})});await loadAutobet(true);invalidateSimulation();clearSpecialResult();toast(r.reset_required?'方案已选择并停止；请先核对旧订单，再重置把次':`已选择${strategyNames[strategy]}，保持停止；切换方案后从首把开始`);}
 finally{await loadAutobet(true).catch(()=>{});strategyBusy=false;if(autobetData)renderExecutionStrategy(autobetData);}
});
function autobetSettingsBody(base){
  return {...base,
    autobet_dry_run:$('#autobet-dry').checked,
    autobet_site:$('#autobet-site').value.trim()||'https://s4.sd3568.xyz',
    autobet_lead_seconds:Number($('#autobet-lead').value)||120,
    autobet_account:$('#autobet-account').value.trim(),
    autobet_max_single:Number($('#autobet-maxsingle').value||0)};
}
$('#autobet-save').onclick=()=>executionChange($('#autobet-save'),async()=>{
  const {settings:s}=await api('/api/settings');
  const {alarm_enabled,alarm_cases,alarm_threshold,daily_enabled,daily_time,bark_cooldown,bark_critical}=s;
  await api('/api/settings',{method:'PUT',body:JSON.stringify(autobetSettingsBody({alarm_enabled,alarm_cases,alarm_threshold,daily_enabled,daily_time,bark_cooldown,bark_critical}))});
  const cookie=$('#autobet-cookie').value.trim();
  if(cookie){await api('/api/credentials',{method:'PUT',body:JSON.stringify({autobet_cookie:cookie})});$('#autobet-cookie').value=''}
  executionInputsDirty=false;await loadAutobet();toast(cookie?'连接设置与会话已保存':'连接设置已保存');
});
$('#autobet-check').onclick=()=>action($('#autobet-check'),async()=>{
  const cookie=$('#autobet-cookie').value.trim();
  if(cookie){await api('/api/credentials',{method:'PUT',body:JSON.stringify({autobet_cookie:cookie})});$('#autobet-cookie').value=''}
  const status=await api('/api/v1/session/status');
  if(status.online&&!status.pending){await api('/api/v1/session/command',{method:'POST',body:JSON.stringify({action:'check'})});toast('已请求上海服务器只读校验；不会提交登录或开启执行');}
  else toast('会话已保存；服务器离线或上一操作尚未完成，请稍后仅检查会话');
});
async function runBet(mode, dry, btn){
  if(autobetData?.enabled){toast('当前已在运行，无需重复开始；当前批次不变');return;}
  if(!dry&&$('#autobet-dry').checked){toast('模拟保护开启：请先关闭模拟并保存，再手动开始站点执行',true);return;}
  if(strategyBusy||configBusy||!autobetData){toast('正在读取、保存或切换执行方案，请稍后开始',true);return;}
  if(planConfigDirty||(autobetData.execution_strategy==='special'&&specialConfigDirty)){toast('参数尚未保存，请先保存后再开始；历史回测可以使用未保存参数',true);return;}
  if(autobetData.recovery_required||autobetData.strategy_reset_required||autobetData.reconciliation_count||autobetData.pending){toast('请先核对未完成订单并重置需要重置的状态；历史回测仍可使用',true);return;}
  const strategyAtClick=$('#execution-strategy').value;
  const actionVersion=++executionActionVersion;
  const current=()=>{if(actionVersion!==executionActionVersion)throw Error('该开始操作已取消，请重新点击');};
  await action(btn, async()=>{
    let st0=await api('/api/v1/autobet/status');current();
    if(st0.enabled){renderAutobet(st0);toast('当前已在运行，无需重复开始；未修改任何设置');return;}
    if(executionInputsDirty){await api('/api/settings',{method:'PUT',body:JSON.stringify(autobetSettingsBody({}))});executionInputsDirty=false;st0=await api('/api/v1/autobet/status');current();}
    if(st0.enabled){renderAutobet(st0);toast('执行已由其他页面开启，本次不重复开始');return;}
    if(!dry&&!st0.site_session?.ready){toast((st0.site_session?.reason||'会话未通过核验')+'；请更新有效Cookie并仅检查会话',true);return;}
    if(strategyAtClick!==st0.execution_strategy){await loadAutobet();toast('所选执行方案已变化，请核对后重新点击开始',true);return;}
    if(dry){
      toast('模拟运行：不会开闸门、不会真实下单');
    } else {
      if(!st0.gate){
        toast('闸门是关闭的：请先点「开启闸门」，再点真实运行', true);
        return;
      }
      if(!$('#confirm-real').checked){
        toast('请先勾选确认：本次将提交到游戏站并改变积分', true);
        return;
      }
      if(!confirm('确认开始站点执行？\n所选方案：'+strategyNames[st0.execution_strategy||'plan']+'\n本期计划：'+(st0.next && !st0.next.blocked
        ? ('第'+st0.next.round+'把 · '+st0.next.group_count+'组 × '+st0.next.amount+' = '+(Number(st0.next.amount)*st0.next.count).toFixed(2)+' 元')
        : '未配置'))) return;
      await api('/api/settings',{method:'PUT',body:JSON.stringify(await realConfirmBody())});
    }
    current();
    await api('/api/v1/autobet/start',{method:'POST',body:JSON.stringify({mode,dry,expected_epoch:st0.control_epoch,strategy:strategyAtClick,client_schema:'history4-v1'})});
    await loadAutobet();
    toast((dry?'已开始模拟：':'已开始站点执行：')+strategyNames[st0.execution_strategy||'plan']+' · '+(mode==='single'?'单期':'连续'));
  });
  if(autobetData)renderExecutionStrategy(autobetData);
}
async function realConfirmBody(){
  return {autobet_confirm_real:true};
}
$('#start-sim').onclick=()=>runBet($('#execution-mode').value,true,$('#start-sim'));
$('#start-site').onclick=()=>runBet($('#execution-mode').value,false,$('#start-site'));


$('#autobet-reload').onclick=()=>action($('#autobet-reload'),async()=>{await loadAutobet();await loadSite()});

/* 通用下单脚本：在投注站页面内执行，任何设备可用 */
function buildBetScript(token, csrf, base){
 const cfg={B:base,T:token,C:csrf};
 async function browserExecutor(CFG){
  const H={'Authorization':'Bearer '+CFG.T,'X-CSRF-Token':CFG.C,'Content-Type':'application/json'};
  const instance=window.__p911Instance||(window.__p911Instance='browser-'+crypto.randomUUID());
  const runId=crypto.randomUUID();window.__p911RunId=runId;
  const doneKey='p911ReservedIssue';let pending=null;
  async function api(path,body){const r=await fetch(CFG.B+path,{headers:H,method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok)throw Error(d.detail||'接口不可用');return d}
  async function once(){
   if(window.__p911Busy||window.__p911RunId!==runId)return;window.__p911Busy=true;
   try{
    if(pending){await api('/api/v1/autobet/report',pending);pending=null}
    const st=await api('/api/v1/autobet/status');
    if(!st.enabled||st.dry_run||!st.gate||st.stop_requested)return;
    const home=await(await fetch('/initHome?awaken=180')).json(),issue=Number(home.lottry?.ltn);
    if(!issue||localStorage.getItem(doneKey)===String(issue))return;
    const grant=await api('/api/v1/autobet/authorize',{issue,instance});if(!grant.allow||window.__p911RunId!==runId)return;
    const p=grant.plan;if(!p||p.blocked||new URL(p.site||st.site).origin!==location.origin)throw Error('计划与当前投注站不匹配');
    localStorage.setItem(doneKey,String(issue));let placed=0,uncertain=false;
    for(let i=0;i<p.numbers.length;i+=20){
     if(window.__p911RunId!==runId)break;
     try{const allow=await api('/api/v1/autobet/authorize',{issue,instance,token:grant.token});if(!allow.allow||window.__p911RunId!==runId)break;}catch(e){break;}
     try{
      const body=new URLSearchParams({'paramMap.nms':JSON.stringify(p.numbers.slice(i,i+20).map(n=>({nm:n}))),
       'paramMap.bw':'1','paramMap.ltn':String(issue),'paramMap.am':String(Math.round(Number(p.amount)*10000)),'paramMap.ock':crypto.randomUUID().replaceAll('-','')});
      const response=await fetch('/lot/beting',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded; charset=UTF-8','X-Requested-With':'XMLHttpRequest'},body});
      if(!response.ok)throw Error('提交结果未知');const r=await response.json();
      const count=v=>{if(typeof v==='number'&&Number.isSafeInteger(v))return v;if(typeof v==='string'&&/^[0-9]+$/.test(v)&&Number.isSafeInteger(Number(v)))return Number(v);throw Error('成交数量格式异常')};
      if(!r||typeof r!=='object'||Array.isArray(r)||r.scc==null)throw Error('成交结果未知');
      const accepted=count(r.scc),failed=count(r.fdc??0),size=Math.min(20,p.numbers.length-i);
      if(accepted<0||failed<0||accepted>size||failed>size||accepted+failed>size)throw Error('成交数量不一致');
      placed+=accepted;
      if(failed||accepted!==size)break;
     }catch(e){uncertain=true;break}
    }
    pending={issue,round:p.round,group_count:p.group_count,amount:p.amount,placed,kind:p.kind||'normal',factor:p.factor||'1',token:grant.token,uncertain,note:'browser executor'};
    await api('/api/v1/autobet/report',pending);pending=null;
   }catch(e){console.warn('执行暂停：',e.message)}finally{window.__p911Busy=false}
  }
  if(window.__p911Timer)clearInterval(window.__p911Timer);
  await once();window.__p911Timer=setInterval(once,20000);
 }
 return 'javascript:('+browserExecutor.toString()+')('+JSON.stringify(cfg)+')';
}
$('#autobet-make').onclick=()=>action($('#autobet-make'),async()=>{
  const r=await api('/api/v1/autobet/token',{method:'POST'});
  const st=await api('/api/v1/autobet/status');
  const base=(window.P911_CONFIG?.apiBase||location.origin).replace(/\/$/,'');
  $('#autobet-script').value=buildBetScript(r.token,r.csrf,base,st.budget_left);
  toast('脚本已生成，12 小时内有效');
});
$('#autobet-copy').onclick=()=>action($('#autobet-copy'),async()=>{
  const v=$('#autobet-script').value;
  if(!v){toast('先生成脚本',true);return}
  try{await navigator.clipboard.writeText(v);toast('已复制')}catch{ $('#autobet-script').select();toast('已选中，请手动复制') }
});


/* 紧急停止：立刻关闭开关，执行器下一批前中止 */
$('#ab-stop').onclick=()=>action($('#ab-stop'),async()=>{
  ++executionActionVersion;
  const r=await api('/api/v1/autobet/stop',{method:'POST'});
  await loadAutobet();
  toast('已紧急停止：'+String(r.stopped_at).slice(11,19));
});

/* 金额切换规则：实时预览 + 当前运行状态 */
function switchPlanText(){
  const rows=$$('.stake-row').map(x=>({count:stakeChoice(x.querySelector('[name=group_count]').value)[3],amount:x.querySelector('[name=amount]').value,exclude_sums:[...x.querySelectorAll('[name=exclude_sum]:checked')].map(el=>Number(el.value)),exclude_triples:x.querySelector('[name=exclude_triples]').checked,history_count:Number(x.querySelector('[name=history_count]').value)}));
  if(!rows.length) return '';
  const seq=rows.map(r=>r.count).join(' → ');
  const loss=Number($('#switch-loss').value)||0, high=Number($('#switch-amount').value)||0, target=Number($('#switch-target').value)||0;
  const on=$('#switch-enabled').checked;
  if(!on) return `当前计划 <b>${seq}</b>，未启用切换：每期按各把原金额循环。`;
  return `当前计划 <b>${seq}</b>。<br>连续 <b>${loss}</b> 把 ❌ 后，<b>下一把从第 1 把（${rows[0].count} 组）重新开始</b>，每组改按高金额 <b>${high}</b> 元；`
       + `高金额阶段累计 <b>${target}</b> 把兄弟命中（480/516，720和729不算）后，<b>下一把恢复正常金额</b>。`;
}
function renderSwitchRule(){
  if(!$('#switch-preview')) return;
  $('#switch-preview').innerHTML = switchPlanText();
}
async function renderSwitchLive(){
  const box=$('#switch-live'); if(!box) return;
  try{
    const s=await api('/api/v1/autobet/status');
    const st=s.state||{};
    const phase = s.phase || '正常';
    box.innerHTML = `<span class="chip ${st.phase==='high'?'hot':''}">当前阶段：${phase}</span>`
      + `<span class="chip">连续❌：${st.loss??0} 把</span>`
      + `<span class="chip">高金额阶段兄弟累计✅：${st.brother_hits??0} 把</span>`
      + `<span class="chip">下一把：第 ${(s.next&&s.next.round)||st.round||1} 把</span>`
      + `<span class="chip">单期金额：${s.next&&!s.next.blocked ? (Number(s.next.amount)*s.next.count).toFixed(2)+' 元' : '—'}</span>`;
  }catch(e){ box.textContent=''; }
}
['#switch-loss','#switch-amount','#switch-target','#switch-enabled'].forEach(sel=>{
  const el=$(sel); if(el){ el.addEventListener('input',()=>{renderSwitchRule();invalidateSimulation();}); el.addEventListener('change',renderSwitchRule); }
});
$('#stake-rows').addEventListener('input',()=>{renderSwitchRule();});
$('#stake-rows').addEventListener('change',()=>{renderSwitchRule();});

/* 账户余额与每周账单展示；不修改账单或交易状态 */
let siteViewCache=null,siteWeekCache=null,siteClockOffset=0,siteWeekShown='',siteLoadGeneration=0;
function siteWeekStart(now=Date.now()+siteClockOffset){
  const day=new Date(now+8*3600000);
  day.setUTCDate(day.getUTCDate()-((day.getUTCDay()+6)%7));
  return day.toISOString().slice(0,10);
}
function renderSiteBills(v){
 const target=$('#site-bills');if(!target)return;
 const money=n=>n==null||!Number.isFinite(Number(n))?'—':Number(n).toFixed(2);
 target.innerHTML=(v.bills||[]).map(b=>`<tr><td>${esc(b.issue)}</td><td>${esc(b.day||'—')}</td><td>${esc(b.count??'—')}</td><td>${money(b.stake)}</td><td>${money(b.bonus)}</td><td class="${b.net==null?'':Number(b.net)>=0?'pos':'neg'}">${money(b.net)}</td></tr>`).join('')||'<tr><td colspan="6" class="empty">暂无可显示的站点账单，等待同步</td></tr>';
 const note=$('#site-bills-note');if(note)note.textContent=`最近 ${Math.min((v.bills||[]).length,80)} 期站点账单（最多80期，跨周保留显示）；`+(v.statement_at?`读取于 ${String(v.statement_at).slice(5,19).replace('T',' ')}${v.statement_fresh?'':'（旧值，等待同步）'}。`:'等待完整账单同步。');
}
function renderSite(v,weekly=null){
  renderSiteBills(v);
  siteViewCache=v;siteWeekCache=weekly;
  const serverTime=Date.parse(weekly?.server_time||'');
  if(Number.isFinite(serverTime))siteClockOffset=serverTime-Date.now();
  const currentWeek=siteWeekStart();siteWeekShown=currentWeek;
  const valid=weekly?.start===currentWeek&&weekly.complete&&weekly.summary;
  const s=valid?weekly.summary:{};
  const money=n=>n==null?'—':Number(n).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})+' 元';
  $('#site-account').textContent=v.account||'—';
  $('#site-balance').textContent=money(v.balance);
  $('#site-credit').textContent=money(v.credit);
  $('#site-stake').textContent=money(s.stake);
  $('#site-bonus').textContent=money(s.bonus);
  const net=$('#site-net');net.textContent=money(s.net);net.className=s.net==null?'':Number(s.net)>=0?'pos':'neg';
  $('#site-sync-at').textContent=v.at?'余额读取于 '+String(v.at).slice(5,19).replace('T',' ')+(v.balance_fresh?'':'（旧值）'):'尚未同步';
  let scope=$('#site-source-note');if(!scope){scope=document.createElement('p');scope.id='site-source-note';scope.className='field-note';$('.site-panel').append(scope);}
  const end=new Date(Date.parse(currentWeek+'T00:00:00+08:00')+6*86400000+8*3600000).toISOString().slice(0,10);
  scope.textContent=`本周：${currentWeek} 至 ${end}（北京时间），每周一00:00重新统计；历史账单保留。`+
    (valid?`本周已记录 ${s.periods||0} 期；账单读取于 ${String(weekly.as_of||'').slice(5,19).replace('T',' ')}${weekly.fresh?'':'（旧值，等待同步）'}。`:'等待本周完整账单同步，暂不显示金额。')+
    (weekly?.warning?' '+weekly.warning+'。':'')+(v.statement_error?' '+v.statement_error+'。':'');
}
async function loadSite(){
  const generation=++siteLoadGeneration;
  const [account,weekly]=await Promise.allSettled([api('/api/v1/autobet/site'),api('/api/v1/finance/weekly')]);
  if(generation!==siteLoadGeneration)return;
  if(account.status==='fulfilled')renderSite(account.value,weekly.status==='fulfilled'?weekly.value:null);
  else if(siteViewCache)renderSite({...siteViewCache,balance_fresh:false},weekly.status==='fulfilled'?weekly.value:null);
}
function refreshSiteWeek(){
  if(siteViewCache&&siteWeekShown!==siteWeekStart()){
    renderSite(siteViewCache,null);
    if(!$('#app').hidden)loadSite();
  }
}
setInterval(refreshSiteWeek,1000);
document.addEventListener('visibilitychange',refreshSiteWeek);

/* 特殊把与当天翻倍（仅模拟） */
let specialCsv='';
$('#sp-run').onclick=()=>action($('#sp-run'),async()=>{
  const start=$('#sp-start').value,end=$('#sp-end').value;
  if(!start||!end){toast('请选择起止日期',true);return}
  const body={...stakePayload(),start,end,rule:{
    enabled:true,loss_trigger:Number($('#sp-loss').value),special_mode:$('#sp-mode').value,
    special_amount:$('#sp-amount').value,double_losses:Number($('#sp-dloss').value),
    double_within:Number($('#sp-within').value),double_factor:$('#sp-factor').value}};
  const r=await api('/api/v1/staking/simulate_special',{method:'POST',body:JSON.stringify(body)});
  const s=r;
  $('#sp-summary').innerHTML=[['模拟期数',fmt(s.periods)],['总命中',fmt(s.hits)],
    ['特殊把次数',fmt(s.specials)],['特殊把命中',fmt(s.special_hits)],
    ['翻倍天数',fmt(s.double_days)],['总投入',s.stake],['总返还',s.gross],['净值',s.net]]
    .map(([a,b])=>`<div class="total"><small>${esc(a)}</small><b>${esc(String(b))}</b></div>`).join('');
  $('#sp-daily').innerHTML=(s.daily||[]).map(d=>`<tr><td>${esc(d.date)}</td><td>${d.periods}</td><td>${d.hits}</td>
     <td>${d.specials}</td><td>${d.special_hits}</td><td>${d.doubled?'是':'否'}</td>
     <td>${esc(d.stake)}</td><td>${esc(d.gross)}</td><td>${esc(d.net)}</td></tr>`).join('');
  $('#sp-rows').innerHTML=(s.rows||[]).slice(-120).map(x=>`<tr><td>${x.issue}<small>${esc(x.time.replace('T',' '))}</small></td>
     <td>${esc(x.code)} ${x.hit?'✅':'❌'}</td><td>${x.kind}</td><td>${x.groups}</td><td>${esc(x.amount)}</td>
     <td>${esc(x.factor)}</td><td>${esc(x.stake)}</td><td>${esc(x.gross)}</td></tr>`).join('');
  specialCsv=s.csv||'';
  $('#sp-note').textContent=`显示最后${Math.min(120,s.rows.length)}期，CSV包含本次全部${s.periods}期。`;
  $('#sp-csv').hidden=false;
  toast('特殊规则模拟完成（未产生任何真实注单）');
});
['sp-loss','sp-mode','sp-amount','sp-dloss','sp-within','sp-factor'].forEach(id=>{document.getElementById(id).addEventListener('input',()=>{specialConfigDirty=true;if(autobetData)renderExecutionStrategy(autobetData)});});
$('#sp-csv').onclick=()=>{const url=URL.createObjectURL(new Blob(["\ufeff"+specialCsv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='特殊把模拟明细.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};

/* 保存特殊规则（用于真实下单状态机） */
$('#sp-save').onclick=()=>executionChange($('#sp-save'),async()=>{
  const rule={enabled:$('#sp-enabled').checked,loss_trigger:Number($('#sp-loss').value),special_mode:$('#sp-mode').value,
    special_amount:$('#sp-amount').value,double_losses:Number($('#sp-dloss').value),
    double_within:Number($('#sp-within').value),double_factor:$('#sp-factor').value};
  await api('/api/v1/staking/special/config',{method:'PUT',body:JSON.stringify(rule)});
  specialConfigDirty=false;
  // 同时打开状态机里的特殊规则开关（云端执行时生效）
  ++executionActionVersion;await loadAutobet();
  toast('特殊参数已保存，所选方案不变；启动请到上方本期执行计划');
});

/* 重置把次（模拟预演常用） */
$('#autobet-reset').onclick=()=>action($('#autobet-reset'),async()=>{
  if(!confirm('把「当前第几把/金额阶段/连错」重置为初始状态？历史注单不受影响。')) return;
  await api('/api/v1/autobet/reset',{method:'POST'});
  await loadAutobet();
  toast('已重置到第 1 把');
});

/* 下单闸门 */
function renderGate(s){
  const chip=$('#ab-gate-chip'), btn=$('#ab-gate-toggle');
  if(!chip) return;
  const open=s.gate===true;
  btn.dataset.epoch=s.control_epoch;
  chip.textContent='闸门：'+(open?'开启（允许下单）':'关闭（禁止下单）');
  chip.className='chip'+(open?'':' off');
  const waiting=!open&&(s.auto_recovery?.eligible||s.reconciliation_count||s.pending);
  btn.disabled=!!waiting;
  btn.textContent=open?'关闭闸门':waiting?'自动核账中，无需开闸':'开启闸门';
  btn.dataset.next=open?'false':'true';
}
$('#ab-gate-toggle').onclick=()=>action($('#ab-gate-toggle'),async()=>{
  const next=$('#ab-gate-toggle').dataset.next!=='false';
  if(!next && !confirm('关闭闸门后：执行器即使运行也会被拒绝下单（模拟测试也不会花钱）。确认关闭？')) return;
  await api('/api/v1/autobet/gate',{method:'POST',body:JSON.stringify({open:next,expected_epoch:$('#ab-gate-toggle').dataset.epoch})});
  await loadAutobet();
  toast(next?'闸门已开启：允许下单':'闸门已关闭：任何下单请求都会被拒绝');
});

/* 连接设置改动提示：这些输入不会自动保存 */
['autobet-dry','autobet-lead','autobet-maxsingle','autobet-site','autobet-account'].forEach(id=>{
  const el=document.getElementById(id);
  if(!el) return;
  el.addEventListener('change',()=>{
    executionInputsDirty=true;
    if(id==='autobet-dry'&&el.checked){
      ++executionActionVersion;
      executionChange(el,async()=>{await api('/api/settings',{method:'PUT',body:JSON.stringify({autobet_dry_run:true})});await loadAutobet();toast('模拟保护已生效：已停止并关闭闸门，需点击模拟开始');});
      return;
    }
    const name={ 'autobet-dry':'模拟模式','autobet-lead':'提前停盘秒数','autobet-maxsingle':'单期金额上限',
                 'autobet-site':'站点地址','autobet-account':'投注账号' }[id];
    toast(name+'已改动但未保存：点「保存连接设置」生效（点开始也会一并保存）');
  });
});

/* 第二处保存按钮：保存模拟模式/提前秒数/单期上限 */
$('#autobet-save2').onclick=()=>executionChange($('#autobet-save2'),async()=>{
  const {settings:s}=await api('/api/settings');
  const {alarm_enabled,alarm_cases,alarm_threshold,daily_enabled,daily_time,bark_cooldown,bark_critical}=s;
  const body=autobetSettingsBody({alarm_enabled,alarm_cases,alarm_threshold,daily_enabled,daily_time,bark_cooldown,bark_critical});
  await api('/api/settings',{method:'PUT',body:JSON.stringify(body)});
  executionInputsDirty=false;await loadAutobet();
  const dry=$('#autobet-dry').checked;
  toast('执行设置已保存：模拟模式'+(dry?'开启（不会真实下单）':'关闭（会真实下单）'));
});

/* 所有执行方案共用上方停止并关闸按钮。 */

/* 每期新开奖自动把最新记录插到列表顶部（不重载、不打断阅读） */
async function syncNewPeriods(){
 if(!currentRows.length||periodsBusy)return;
 const sel=periodSelection(),key=periodSelectionKey(),generation=periodsGeneration,anchor=currentRows[0].issue;
 const incoming=[];let before=null;
 try{
  for(let page=0;page<20;page++){
   const rows=await api(`/api/periods?day=${sel.day}&case=${sel.selected}&history=${sel.history}&limit=${PERIOD_PAGE_SIZE}${before?'&before='+before:''}`);
   if(key!==periodSelectionKey()||generation!==periodsGeneration)return;
   incoming.push(...rows.filter(r=>r.issue>anchor));
   if(!rows.length||rows.length<PERIOD_PAGE_SIZE||rows.at(-1).issue<=anchor)break;
   if(page===19){$('#new-periods').hidden=false;return}
   before=rows.at(-1).issue;
  }
  if(key!==periodSelectionKey()||generation!==periodsGeneration)return;
  const seen=new Set(currentRows.map(r=>r.issue)),fresh=incoming.filter(r=>!seen.has(r.issue)&&seen.add(r.issue)).sort((a,b)=>b.issue-a.issue);
  if(!fresh.length)return;
  const tbody=$('#period-rows'),height=tbody.getBoundingClientRect?.().height||0,readingBelow=(tbody.getBoundingClientRect?.().top||0)<0;
  currentRows=[...fresh,...currentRows];tbody.insertAdjacentHTML('afterbegin',fresh.map(periodRow).join(''));
  if(readingBelow&&window.scrollBy)window.scrollBy(0,(tbody.getBoundingClientRect?.().height||height)-height);
  updatePeriodControls();$('#new-periods').hidden=true;
 }catch(e){}
}
setInterval(()=>{
  if(!$('#app').hidden && activePage==='overview') syncNewPeriods();
},15000);

async function loadSpecial(){
 const {rule:r}=await api('/api/v1/staking/special');
 $('#sp-enabled').checked=!!r.enabled;
 for(const[id,key]of [['sp-loss','loss_trigger'],['sp-mode','special_mode'],['sp-amount','special_amount'],['sp-dloss','double_losses'],['sp-within','double_within'],['sp-factor','double_factor']])$('#'+id).value=r[key];
}
function clearSpecialResult(){specialCsv='';$('#sp-csv').hidden=true;$('#sp-summary').innerHTML='';$('#sp-daily').innerHTML='';$('#sp-rows').innerHTML='';$('#sp-note').textContent='配置已变化，请重新运行模拟。'}
for(const id of ['sp-enabled','sp-loss','sp-mode','sp-amount','sp-dloss','sp-within','sp-factor','sp-start','sp-end'])$('#'+id).addEventListener('change',clearSpecialResult);
setInterval(()=>{if(!$('#app').hidden&&activePage==='staking'){loadAutobet().catch(()=>{});loadSite()}},10000);
function refreshExecutionOnReturn(){if(!document.hidden&&!$('#app').hidden&&activePage==='staking'){loadAutobet(true).catch(()=>{});loadServerSession().catch(()=>{});}}
document.addEventListener('visibilitychange',refreshExecutionOnReturn);
window.addEventListener?.('pageshow',refreshExecutionOnReturn);
for(const [id,mode] of [['recovery-continue','continue'],['recovery-reset','reset']]){
 $('#'+id).onclick=()=>executionChange($('#'+id),async()=>{
  const fresh=await api('/api/v1/autobet/status');
  if(!confirm(mode==='continue'?`确认继续当前第${fresh.state.round}把？半单不会按完整输赢推进；本次不开始运行。`:'确认从计划首把及正常金额阶段重置？本次不开始运行。'))return;
  await api('/api/v1/autobet/recovery',{method:'POST',body:JSON.stringify({mode,expected_epoch:fresh.control_epoch})});
  toast('恢复方式已保存，仍保持停止；请核对当前计划后手动开始');
 });
}
$('#autobet-orders').addEventListener('click',event=>{
 const read=event.target.closest('[data-reconcile]');
 if(read){action(read,()=>requestOrderReconciliation(Number(read.dataset.reconcile)));return;}
 const button=event.target.closest('[data-review]');if(!button)return;
 const issue=Number(button.dataset.review),o=(autobetData?.orders||[]).find(x=>x.issue===issue);
 if(!o?.reconciliation?.verified){toast('先等待该期结束后的只读核账通过；不会补发未知订单',true);return;}
 if(!confirm(`第${issue}期已核实实际${o.reconciliation.actual_count}组、投入${o.reconciliation.actual_stake}、返还${o.reconciliation.actual_bonus}。确认后保留当前把次，无需再次选择恢复，不自动启动或补单。`))return;
 executionChange(button,async()=>{const r=await api(`/api/v1/autobet/orders/${issue}/review`,{method:'POST',body:JSON.stringify({confirm:true})});toast(r.message);await loadAutobet(true)});
});

let serverSession=null;
async function loadServerSession(){
 const s=await api('/api/v1/session/status'),previous=serverSession;serverSession=s;
 const labels={starting:'浏览器准备中',needs_captcha:'需要验证码',connected:'会话有效 · 自动保活中',submitting:'本次登录处理中，请勿重复点击',locked:'已锁定：不会自动重试',error:'浏览器需要检查'};
 $('#session-status').textContent=(s.online?(s.manual_only&&s.phase!=='connected'?'手动会话 · 等待只读核验':labels[s.phase]||'等待服务器'):'服务器浏览器未连接')+' · '+(s.reason||'')+(s.verified_at?' · 最近通过核验 '+s.verified_at.slice(11,19)+' 北京':'')+' · 累计提交 '+(s.attempts||0)+' 次';
 const ready=!s.manual_only&&s.online&&s.phase==='needs_captcha'&&!s.locked&&!s.pending&&!!s.captcha_png;
 $('#session-login-form').hidden=!ready;$('#session-prepare').hidden=!!s.manual_only;$('#session-prepare').disabled=!s.online||!!s.pending||!!s.locked;
 $('#session-check').disabled=!s.online||!!s.pending;$('#session-manual-note').hidden=!s.manual_only;
 if(previous?.challenge!==s.challenge){$('#session-code').value='';$('#session-captcha').src=s.captcha_png?'data:image/png;base64,'+s.captcha_png:'';}
}
$('#session-prepare').onclick=()=>action($('#session-prepare'),async()=>{await api('/api/v1/session/command',{method:'POST',body:JSON.stringify({action:'prepare'})});await loadServerSession();toast('已请求上海浏览器刷新验证码，没有提交登录');});
$('#session-check').onclick=()=>action($('#session-check'),async()=>{await api('/api/v1/session/command',{method:'POST',body:JSON.stringify({action:'check'})});await loadServerSession();toast('已请求上海服务器仅检查会话；不会提交登录或下单');});
$('#session-login-form').onsubmit=e=>{e.preventDefault();action(e.submitter,async()=>{if(!serverSession||!e.target.reportValidity())return;await api('/api/v1/session/command',{method:'POST',body:JSON.stringify({action:'submit',challenge:serverSession.challenge,code:$('#session-code').value})});$('#session-code').value='';await loadServerSession();toast('仅提交一次；失败或不明确将锁定，不自动重试');});};
setInterval(()=>{if(!$('#app').hidden&&activePage==='staking')loadServerSession().catch(()=>{});},5000);

$('#preset-history-plan').onclick=()=>{
 $('#stake-rows').innerHTML='';
 ['0.1','0.3','1','3.5','12.4'].forEach((a,i)=>addStake(i+1,a,729,i?'729_adj':'729_gap',[0,1,2,3,25,26,27],false,i<2?4:0));
 $('#auto-break-even').checked=true;$('#profit-rounds').value=3;$('#profit-guarantee').checked=true;$('#gap-reset-on-hit').checked=true;$('#profit-target').value='0.1';$('#switch-enabled').checked=false;
 planConfigDirty=true;invalidateSimulation();refreshStakePreview();renderSwitchRule();
 toast('示例已填入，尚未保存或启动；请核对和值与实际计算金额');
};
['#profit-rounds','#profit-target','#profit-guarantee','#gap-reset-on-hit'].forEach(id=>$(id).addEventListener('input',()=>{planConfigDirty=true;invalidateSimulation();refreshStakePreview();}));

$('#daily-export').addEventListener('click',event=>{if($('#report-case').value!=='saved')return;event.preventDefault();if(!savedReport||savedReport.start!==$('#report-start').value||savedReport.end!==$('#report-end').value){toast('请先按当前日期完成回测',true);return;}const url=URL.createObjectURL(new Blob([savedReport.csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='已保存计划-逐期回测.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
