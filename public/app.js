(function(){
function showBootError(kind,message){
  const state=document.querySelector('#login-state');
  if(state){
    const strong=state.querySelector('strong'),p=state.querySelector('p'),small=state.querySelector('small');
    if(strong)strong.textContent='خطای اجرای برنامه';
    if(p)p.textContent='خود صفحه قبل از تکمیل ورود با خطا روبه‌رو شد.';
    if(small)small.textContent=kind+': '+String(message||'UNKNOWN').slice(0,240);
  }
  const connection=document.querySelector('#connection');
  if(connection){connection.dataset.level='offline';connection.title=kind+': '+String(message||'UNKNOWN').slice(0,240)}
}
window.addEventListener('error',event=>showBootError('JAVASCRIPT_ERROR',event.message||event.error?.message));
window.addEventListener('unhandledrejection',event=>showBootError('UNHANDLED_REJECTION',event.reason?.message||event.reason));
const $=s=>document.querySelector(s); const all=s=>Array.from(document.querySelectorAll(s));
const tg=window.Telegram&&window.Telegram.WebApp;
let token=sessionStorage.getItem('botify_session')||'', me=null, bots=[], orders=[], products=[], aiHistory=[];
function setConnectionQuality(level,label){const el=$('#connection');if(!el)return;el.dataset.level=level;$('#connection-label').textContent=label;el.title='کیفیت اتصال: '+label}
const api=async(path,opts={})=>{const started=performance.now();if(tg&&tg.Serverless&&typeof tg.Serverless.call==='function'){const body=opts.body?JSON.parse(opts.body):{};const data=await new Promise((resolve,reject)=>tg.Serverless.call('gateway',{path,method:opts.method||'GET',body},(err,value)=>err?reject(new Error(err.message||err.type||'SERVERLESS_REQUEST_FAILED')):resolve(value)));const elapsed=performance.now()-started;setConnectionQuality(elapsed<450?'strong':elapsed<1300?'medium':'weak',elapsed<450?'اتصال قوی':elapsed<1300?'اتصال متوسط':'اتصال ضعیف');if(data&&data.error)throw new Error(data.error);return data}const headers={'Content-Type':'application/json',...(opts.headers||{})};if(token)headers.Authorization='Bearer '+token;let res;try{res=await fetch(path,{...opts,headers,signal:opts.signal||AbortSignal.timeout(15000)})}catch(error){setConnectionQuality('offline','قطع اتصال');throw error}const elapsed=performance.now()-started;setConnectionQuality(elapsed<450?'strong':elapsed<1300?'medium':'weak',elapsed<450?'اتصال قوی':elapsed<1300?'اتصال متوسط':'اتصال ضعیف');let data={};try{data=await res.json()}catch{}if(!res.ok)throw new Error(data.error||'REQUEST_FAILED');return data};
function toast(msg){const el=$('#toast');el.textContent=msg;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2800)}
function faNum(v){return String(v??0).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)])}
function statusLabel(s){return ({DRAFT:'پیش‌نویس',PENDING_DEPLOY:'در صف راه‌اندازی',ACTIVE:'فعال',STOPPED:'متوقف',ERROR:'دارای خطا',SUSPENDED:'تعلیق‌شده',PENDING_PAYMENT:'در انتظار پرداخت',PAID:'پرداخت‌شده',IN_REVIEW:'در حال بررسی',APPROVED:'تأییدشده',IN_PROGRESS:'در حال انجام',COMPLETED:'تکمیل‌شده',REJECTED:'ردشده',CANCELLED:'لغوشده'})[s]||s}
function pill(s){const c=['ACTIVE','PAID','COMPLETED','APPROVED'].includes(s)?'green':['ERROR','REJECTED','SUSPENDED'].includes(s)?'orange':'';return '<span class="pill '+c+'">'+statusLabel(s)+'</span>'}
function showTab(name){all('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));all('.panel').forEach(p=>p.hidden=p.id!=='panel-'+name);if(name==='profile')renderProfile()}
async function loadBots(){const d=await api('/v1/bots');bots=d.bots||[];$('#bot-count').textContent=faNum(bots.length);$('#active-count').textContent=faNum(bots.filter(b=>b.status==='ACTIVE').length);$('#bot-list').innerHTML=bots.length?bots.map(b=>'<article class="item-card"><div class="item-top"><div><h3>'+esc(b.name)+'</h3><p>'+(b.username?'@'+esc(b.username):'شناسه تلگرام: '+esc(b.telegramBotId||'—'))+'</p></div>'+pill(b.status)+'</div><p style="margin-top:9px">زمان ثبت: '+new Date(b.createdAt).toLocaleDateString('fa-IR')+'</p><div class="item-actions">'+(b.status==='ACTIVE'?'<button class="small-btn" data-runtime="stop" data-id="'+esc(b.id)+'">توقف ربات</button>':'<button class="small-btn" data-runtime="deploy" data-id="'+esc(b.id)+'">اجرای Serverless</button>')+'</div>'+(b.lastError?'<p class="error-text">خطا: '+esc(b.lastError)+'</p>':'')+'</article>').join(''):'<div class="empty">هنوز رباتی ثبت نکردی. از دکمه «افزودن ربات» شروع کن.</div>'}
async function loadOrders(){const d=await api('/v1/orders');orders=d.orders||[];$('#order-count').textContent=faNum(orders.length);$('#order-list').innerHTML=orders.length?orders.map(o=>'<article class="item-card"><div class="item-top"><div><h3>'+esc(o.publicCode)+'</h3><p>'+esc(o.product?.name||'سفارش')+' · '+esc(o.plan?.name||'')+'</p></div>'+pill(o.status)+'</div><div class="price">'+money(o.amountMinor,o.currency)+'</div><p>ثبت: '+new Date(o.createdAt).toLocaleDateString('fa-IR')+'</p></article>').join(''):'<div class="empty">هنوز سفارشی ثبت نکردی.</div>'}
async function loadCatalog(){const d=await api('/v1/catalog');products=d.products||[];$('#catalog-list').innerHTML=products.length?products.map(p=>'<article class="item-card"><div class="item-top"><div><h3>'+esc(p.name)+'</h3><p>'+esc(p.description||p.category)+'</p></div><span class="pill">'+esc(p.category)+'</span></div>'+(p.plans||[]).map(pl=>'<div class="item-top" style="margin-top:14px;padding-top:12px;border-top:1px solid #edf1f6"><div><strong>'+esc(pl.name)+'</strong><p>'+faNum(pl.durationDays)+' روز</p><div class="price">'+money(pl.priceMinor,pl.currency)+'</div></div><button class="primary buy-plan" data-plan="'+pl.id+'">ثبت سفارش</button></div>').join('')+'</article>').join(''):'<div class="empty">فعلاً سرویسی برای فروش منتشر نشده.</div>'}
function money(minor,currency){const n=Number(minor||0)/100;return new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(n)+' '+(currency||'USD')}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
async function refresh(){try{await Promise.all([loadBots(),loadOrders(),loadCatalog()]);}catch(e){toast('خطا در دریافت اطلاعات: '+e.message);setConnectionQuality('offline','قطع اتصال')}}
async function start(){
  if(!tg){
    showLoginError('SDK_NOT_AVAILABLE','کتابخانه رسمی تلگرام بارگذاری نشده است. صفحه را از داخل تلگرام باز کن.');
    return;
  }
  try{
    tg.ready();
    tg.expand();
    try{tg.setHeaderColor('#f7f9fc');tg.setBackgroundColor('#f7f9fc')}catch{}
    setLoginState('در حال تأیید حساب تلگرام…','درخواست مستقیم به endpoint امن Telegram Serverless ارسال می‌شود.','GET_PROFILE_PENDING');
    me=await window.BOTIFY_AUTH.getProfile();
    if(!me||!me.telegramId)throw new Error('PROFILE_RESPONSE_INVALID');
    token='';
    sessionStorage.removeItem('botify_session');
    $('#welcome').hidden=true;
    $('#app-content').hidden=false;
    $('#first-name').textContent=me.firstName||me.username||'دوست من';
    $('#avatar').textContent=(me.firstName||'B').slice(0,1);
    renderProfile();
    if(['OWNER','ADMIN'].includes(me.role)){
      all('.admin-only').forEach(x=>x.hidden=false);
      loadServers().catch(err=>toast('خطای دریافت سرورها: '+err.message));
    }
    await loadAiStatus();
    await refresh();
  }catch(error){
    me=null;
    token='';
    sessionStorage.removeItem('botify_session');
    $('#welcome').hidden=false;
    $('#app-content').hidden=true;
    const message=error&&error.message?error.message:String(error);
    showLoginError(error.code||error.type||'AUTH_FAILED',message);
  }
}
function setLoginState(title,message,detail){
  const state=$('#login-state');
  state.querySelector('strong').textContent=title;
  state.querySelector('p').textContent=message;
  state.querySelector('small').textContent=detail||'';
}
function showLoginError(code,message){
  setLoginState('ورود ناموفق بود',String(message||'خطای نامشخص در تأیید نشست تلگرام.'),'کد خطا: '+String(code||'AUTH_FAILED'));
  setConnectionQuality('offline','تأیید هویت ناموفق');
}
function renderProfile(){if(!me)return;const name=[me.firstName,me.lastName].filter(Boolean).join(' ')||me.username||'کاربر BOTIFY';const initial=(name.trim()[0]||'B');$('#profile-name').textContent=name;$('#profile-username').textContent=me.username?'@'+me.username:'نام کاربری ثبت نشده';$('#profile-telegram-id').textContent=me.telegramId||'—';$('#profile-role').textContent=({OWNER:'مالک',ADMIN:'مدیر',USER:'کاربر'})[me.role]||me.role||'کاربر';$('#profile-status').textContent=me.status==='ACTIVE'?'فعال':(me.status||'—');$('#profile-language').textContent=({fa:'فارسی',en:'English',ru:'Русский'})[me.languageCode]||me.languageCode||'—';$('#profile-avatar').textContent=initial;$('#profile-avatar-large').textContent=initial}
$('.tab').forEach(b=>b.addEventListener('click',()=>showTab(b.dataset.tab)));
async function loadAiStatus(){try{const d=await api('/v1/ai/status');$('#ai-status').textContent=d.configured?'متصل · '+d.model:'نیازمند تنظیم API Key';$('#ai-status').className='pill '+(d.configured?'green':'orange')}catch(e){$('#ai-status').textContent='در دسترس نیست'}}
$('#ai-form').addEventListener('submit',async e=>{e.preventDefault();const input=$('#ai-input'),message=input.value.trim();if(!message)return;input.value='';$('#ai-chat').insertAdjacentHTML('beforeend','<div class="ai-message user">'+esc(message)+'</div><div class="ai-message model pending">در حال دریافت پاسخ از Gemini…</div>');const pending=$('#ai-chat .pending');try{const d=await api('/v1/ai/chat',{method:'POST',body:JSON.stringify({message,history:aiHistory.slice(-10)})});pending.textContent=d.text;pending.classList.remove('pending');aiHistory.push({role:'user',text:message},{role:'model',text:d.text})}catch(err){pending.textContent='خطا: '+err.message;pending.classList.remove('pending')}$('#ai-chat').scrollTop=$('#ai-chat').scrollHeight});
async function loadServers(){try{const d=await api('/v1/admin/platform/servers');$('#server-list').innerHTML=(d.servers||[]).map(s=>'<article class="item-card server-card"><div class="item-top"><div><div class="server-title"><span class="server-glyph"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"/></svg></span><h3>'+esc(s.name||s.id)+'</h3></div><p>شناسه: '+esc(s.id)+'</p></div><span class="pill green">اپ Altare</span></div><div class="server-metrics"><span><b>'+faNum(s.memoryMb||0)+'</b> MB RAM</span><span><b>'+faNum(s.cpuPercent||0)+'</b> CPU</span><span><b>'+faNum(s.diskMb||0)+'</b> MB Disk</span></div><div class="item-actions"><button class="small-btn" data-server-action="restart" data-id="'+esc(s.id)+'">راه‌اندازی مجدد</button><button class="small-btn" data-server-action="stop" data-id="'+esc(s.id)+'">توقف</button><button class="small-btn" data-server-action="start" data-id="'+esc(s.id)+'">شروع</button><button class="small-btn" data-server-logs="1" data-id="'+esc(s.id)+'">مشاهده لاگ</button><button class="small-btn" data-server-deploy="1" data-id="'+esc(s.id)+'">Deploy</button></div></article>').join('')||'<div class="empty">هیچ اپی در این حساب Altare پیدا نشد.</div>'}catch(e){$('#server-list').innerHTML='<div class="empty">اتصال به Altare ناموفق بود: '+esc(e.message)+'<br>توکن Altare یا مجوزهای آن را بررسی کن.</div>'}}
$('#servers-refresh').addEventListener('click',loadServers);$('#server-list').addEventListener('click',async e=>{const b=e.target.closest('[data-server-action],[data-server-logs],[data-server-deploy]');if(!b)return;const id=b.dataset.id;try{if(b.dataset.serverAction){await api('/v1/admin/platform/servers/'+encodeURIComponent(id)+'/power',{method:'POST',body:JSON.stringify({signal:b.dataset.serverAction})});toast('درخواست '+b.dataset.serverAction+' ارسال شد');setTimeout(loadServers,2500)}if(b.dataset.serverDeploy){await api('/v1/admin/platform/servers/'+encodeURIComponent(id)+'/deploy',{method:'POST',body:'{}'});toast('درخواست Deploy ارسال شد')}if(b.dataset.serverLogs){const d=await api('/v1/admin/platform/servers/'+encodeURIComponent(id)+'/logs');$('#server-logs').hidden=false;$('#server-logs').textContent=(d.lines||[]).map(x=>'['+x.ts+'] '+x.stream+' '+x.text).join('\n')||'لاگی ثبت نشده است.'}}catch(err){toast('خطا: '+err.message)}});
$('#refresh').addEventListener('click',()=>refresh());
$('#bot-list').addEventListener('click',async e=>{const b=e.target.closest('[data-runtime]');if(!b)return;const id=b.dataset.id,action=b.dataset.runtime;b.disabled=true;try{if(action==='deploy'){let d;try{d=await api('/v1/bots/'+encodeURIComponent(id)+'/runtime/deploy',{method:'POST',body:'{}'})}catch(err){if(err.message==='BOT_WEBHOOK_ALREADY_ASSIGNED'&&confirm('این ربات روی یک آدرس دیگر فعال است. با انتقال وب‌هوک، اجرای قبلی قطع می‌شود. مطمئنی؟')){d=await api('/v1/bots/'+encodeURIComponent(id)+'/runtime/deploy',{method:'POST',body:JSON.stringify({confirmWebhookTakeover:true})})}else throw err}toast('درخواست اجرای Serverless موفق بود')}else{await api('/v1/bots/'+encodeURIComponent(id)+'/runtime/stop',{method:'POST',body:'{}'});toast('ربات متوقف شد')}await loadBots()}catch(err){toast('خطا در اجرای ربات: '+err.message)}finally{b.disabled=false}});
$('#add-bot-open').addEventListener('click',()=>$('#add-bot-form').hidden=false);
$('#add-bot-close').addEventListener('click',()=>$('#add-bot-form').hidden=true);
$('#add-bot-form').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget,btn=f.querySelector('button[type=submit]'),msg=$('#bot-message');btn.disabled=true;msg.textContent='در حال اعتبارسنجی توکن با تلگرام…';try{const body=Object.fromEntries(new FormData(f));await api('/v1/bots',{method:'POST',body:JSON.stringify(body)});f.reset();f.hidden=true;msg.textContent='';toast('ربات با موفقیت ثبت شد');await loadBots()}catch(err){msg.textContent='خطا: '+err.message}finally{btn.disabled=false}});
$('#catalog-list').addEventListener('click',async e=>{const b=e.target.closest('.buy-plan');if(!b)return;b.disabled=true;try{const d=await api('/v1/orders',{method:'POST',body:JSON.stringify({planId:b.dataset.plan})});toast('سفارش '+d.order.publicCode+' ثبت شد');await loadOrders();showTab('orders')}catch(err){toast('ثبت سفارش ناموفق: '+err.message)}finally{b.disabled=false}});
$('#admin-output').addEventListener('click',async e=>{const b=e.target.closest('[data-action]');if(!b)return;try{if(b.dataset.action==='order-status'){await api('/v1/admin/orders/'+b.dataset.id+'/status',{method:'PATCH',body:JSON.stringify({status:b.dataset.status})});toast('وضعیت سفارش به‌روزرسانی شد');await adminOrders()}}catch(err){toast('خطا: '+err.message)}});
async function adminOrders(){const d=await api('/v1/admin/orders');$('#admin-output').innerHTML=(d.orders||[]).map(o=>'<article class="item-card"><div class="item-top"><div><h3>'+esc(o.publicCode)+'</h3><p>'+esc(o.customer?.firstName||o.customer?.telegramId||'مشتری')+' · '+esc(o.product?.name||'')+'</p></div>'+pill(o.status)+'</div><div class="item-actions"><button class="small-btn" data-action="order-status" data-id="'+o.id+'" data-status="IN_REVIEW">بررسی</button><button class="small-btn" data-action="order-status" data-id="'+o.id+'" data-status="IN_PROGRESS">شروع</button><button class="small-btn" data-action="order-status" data-id="'+o.id+'" data-status="COMPLETED">تکمیل</button></div></article>').join('')||'<div class="empty">سفارشی وجود ندارد.</div>'}
async function adminProducts(){const d=await api('/v1/admin/products');$('#admin-output').innerHTML=(d.products||[]).map(p=>'<article class="item-card"><div class="item-top"><div><h3>'+esc(p.name)+'</h3><p>'+esc(p.code)+' · '+esc(p.category)+'</p></div>'+pill(p.isPublished?'ACTIVE':'DRAFT')+'</div><p>پلن‌ها: '+faNum((p.plans||[]).length)+'</p></article>').join('')||'<div class="empty">محصولی وجود ندارد.</div>'}
async function adminCustomers(){const d=await api('/v1/admin/customers');$('#admin-output').innerHTML=(d.customers||[]).map(c=>'<article class="item-card"><h3>'+esc(c.firstName||c.username||'مشتری')+'</h3><p>Telegram ID: '+esc(c.telegramId)+'</p><p>'+esc(c.role)+' · '+esc(c.status)+'</p></article>').join('')||'<div class="empty">مشتری‌ای پیدا نشد.</div>'}
all('[data-admin]').forEach(b=>b.addEventListener('click',async()=>{try{if(b.dataset.admin==='orders')await adminOrders();if(b.dataset.admin==='products')await adminProducts();if(b.dataset.admin==='customers')await adminCustomers()}catch(e){toast('خطا: '+e.message)}}));
$('#login-retry').addEventListener('click',()=>{const b=$('#login-retry');b.disabled=true;b.textContent='در حال بررسی…';location.reload()});
start();
})();