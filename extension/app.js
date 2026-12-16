/* UI has no network access. Demo data lives only in this page's memory. */
(() => {
'use strict';
const api=globalThis.browser??globalThis.chrome;
const demo=new URLSearchParams(location.search).get('demo')==='1';
const popup=document.body.dataset.popup==='true';
const root=document.querySelector('#app');
const fa=new Intl.NumberFormat('fa-IR',{maximumFractionDigits:1});
const dateFmt=new Intl.DateTimeFormat('fa-IR',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
const dateShort=new Intl.DateTimeFormat('fa-IR',{day:'numeric',month:'short'});
const timeFmt=new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit'});
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=v=>fa.format(v);
const day=t=>{const d=new Date(t);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const ago=i=>{const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()-i);return d};
const duration=ms=>{const m=Math.floor(ms/60000),h=Math.floor(m/60);return h?n(h)+' س '+n(m%60)+' د':n(m)+' دقیقه'};
const bytes=v=>v>=1073741824?n(v/1073741824)+' GB':v>=1048576?n(v/1048576)+' MB':v>=1024?n(v/1024)+' KB':n(v)+' B';
const match=(h,arr)=>arr.some(x=>h===x||h.endsWith('.'+x));
const types={image:'تصویر',video:'ویدئو',audio:'صدا',document:'سند',archive:'آرشیو',other:'سایر'};
const paths={home:'M3 11 12 3l9 8v10H3Z M9 21v-8h6v8',files:'M5 3h9l5 5v13H5Z M14 3v6h5 M8 14h8 M8 17h5',settings:'M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6',shield:'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6Z M8 12l3 3 5-6',clock:'M12 7v5l4 2 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',download:'M12 3v12 m-5-5 5 5 5-5 M4 16v5h16v-5',target:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',arrow:'M5 12h14 M13 6l6 6-6 6',trash:'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7'};
const icon=name=>'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
let data,view='home',period=1,query='',kind='',direction='',limit=30;
let mutationRevision=0,pendingMutations=0,refreshing=false,refreshError='';
let defaults={enabled:false,downloads:false,uploads:false,names:false,excluded:[],workSites:[],goal:240,retention:30};
function demoData(){
 const totals=[];
 const sites=[['chatgpt.com',181],['github.com',96],['figma.com',52],['youtube.com',39],['developer.mozilla.org',23]];
 for(let i=0;i<30;i++)for(let s=0;s<sites.length;s++){
  const [host,minutes]=sites[s],factor=i===0?1:.55+((i*7+s*3)%10)/15;
  for(let h=8;h<=19;h++){
   const weights=[.02,.07,.16,.16,.08,.03,.11,.12,.11,.06,.05,.03];
   totals.push({day:day(ago(i)),hour:h,host,ms:Math.round(minutes*60000*factor*weights[h-8])});
  }
 }
 const fileNames=['Brand explorations.png','Project brief.pdf','Interface walkthrough.mp4','Research notes.pdf','Hero illustration.webp','Design assets.zip','Meeting audio.mp3'];
 const kinds=['image','document','video','document','image','archive','audio'];
 const now=Date.now(),midnight=new Date(now);midnight.setHours(0,0,0,0);
 const step=Math.min(20*60000,Math.floor((now-midnight.getTime())/6));
 const files=Array.from({length:29},(_,i)=>{const d=i<5?new Date(now-(i+1)*step):ago(Math.floor(i/5));if(i>=5)d.setHours(18-(i%5)*2,42-i%30);return {id:'u-demo-'+i,at:d.getTime(),host:['figma.com','github.com','chatgpt.com'][i%3],dir:i%3===0?'selection':'download',kind:kinds[i%7],name:fileNames[i%7],size:[2451200,841000,24700000,1234000,347000,8125000,3812000][i%7]}});
 return {ok:true,settings:{...defaults,enabled:true,downloads:true,uploads:true,names:true,workSites:['chatgpt.com','github.com','figma.com','developer.mozilla.org']},totals,files,platform:'demo',capabilities:{uploads:true,downloads:true},observers:{uploads:true,downloads:true}};
}
function toast(text){const el=document.querySelector('#toast');el.textContent=text;el.classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('visible'),4200)}
const errors={'invalid-domain':'دامنه را بدون مسیر یا نشانی کامل وارد کنید.','invalid-settings':'مقدار تنظیمات معتبر نیست.','permission-required':'ابتدا اجازهٔ مرورگر را صادر کنید.','unsupported-platform':'این قابلیت در مرورگر فعلی در دسترس نیست.','storage-failed':'ذخیره‌سازی با خطا مواجه شد و ثبت متوقف شد. فضای دستگاه را بررسی و افزونه را دوباره بارگذاری کنید.','forbidden':'این صفحه اجازهٔ دسترسی به داده‌ها را ندارد.'};
async function send(message){
 if(demo){toast('در نمای نمونه، تغییرات در سوابق واقعی ذخیره نمی‌شوند.');return data}
 if(!api?.runtime?.id)throw Error('این صفحه را از افزونهٔ نصب‌شده باز کنید. برای پیش‌نمایش، نمای نمونه را باز کنید.');
 const mutation=message.type!=='snapshot';
 if(mutation){mutationRevision++;pendingMutations++;}
 try{
  const r=await api.runtime.sendMessage(message);
  if(!r?.ok)throw Error(errors[r?.error]??'ارتباط با افزونه برقرار نشد.');
  return r;
 }finally{if(mutation)pendingMutations--;}
}
async function update(patch){data=await send({type:'settings',patch});render();if(!demo)toast('تنظیمات ذخیره شد.');}
const brand=()=>'<div class="brand"><img src="icons/48.png" alt=""><div><strong>یادبان</strong><span>Y A D B A N</span></div></div>';
const status=()=>'<span class="pill '+(data.settings.enabled?'':'paused')+'"><i class="dot"></i>'+ (data.settings.enabled?'ثبت با اجازهٔ شما':'ثبت متوقف است')+'</span>';
function selectedRows(){const start=day(ago(period-1)),end=day(Date.now());return data.totals.filter(x=>x.day>=start&&x.day<=end)}
function selectedFiles(){const start=ago(period-1);start.setHours(0,0,0,0);return data.files.filter(x=>x.at>=start.getTime()&&x.at<=Date.now())}
const sum=rows=>rows.reduce((s,r)=>s+r.ms,0);
function shell(){
 root.innerHTML='<div class="shell"><aside class="rail">'+brand()+'<nav class="nav" aria-label="بخش‌های داشبورد">'+[['home','نمای روز من','home'],['files','حافظهٔ فایل‌ها','files'],['settings','تنظیمات و حریم خصوصی','settings']].map(([id,label,ic])=>'<button data-view="'+id+'" class="'+(view===id?'active':'')+'" '+(view===id?'aria-current="page"':'')+'>'+icon(ic)+label+'</button>').join('')+'</nav><div class="rail-note">'+icon('shield')+'<strong>روی همین دستگاه</strong>داده‌ها در پروفایل مرورگرتان می‌مانند. انتخاب با شماست که چه چیزی ثبت شود.</div><div class="rail-footer">نسخهٔ ۱.۰.۰ · با حوصله، برای روزهای شما</div></aside><main id="main" class="main"><header class="top"><span class="date">'+dateFmt.format(Date.now())+'</span><div class="top-actions">'+status()+'<button class="ghost" data-action="toggle">'+(data.settings.enabled?'توقف ثبت':'شروع ثبت زمان')+'</button></div></header>'+(demo?'<div class="demo-banner"><span>نمای نمونه · تمام اعداد و فایل‌های این صفحه ساختگی‌اند.</span><button class="textbtn" data-action="exitDemo">بازگشت</button></div>':'')+'<div id="content"></div><footer class="bottom-line"><span>یادبان · حافظه‌ای کوچک برای روزهای دیجیتال شما</span><span>محلی · بدون حساب ابری · '+n(data.settings.retention)+' روز نگهداری</span></footer></main></div><dialog id="confirm"><h2>تأیید حذف سابقه</h2><p></p><div class="controls"><button class="ghost" data-action="cancel">انصراف</button><button class="danger" id="confirmYes">حذف سابقه</button></div></dialog>';
}
function intro(title,copy,eyebrow){return '<div class="intro"><div><div class="eyebrow">'+eyebrow+'</div><h1>'+title+'</h1><p>'+copy+'</p></div><div class="period" role="group" aria-label="بازهٔ گزارش">'+[[1,'امروز'],[7,'۷ روز'],[30,'۳۰ روز']].map(([d,l])=>'<button data-period="'+d+'" aria-pressed="'+(period===d)+'" class="'+(period===d?'selected':'')+'">'+l+'</button>').join('')+'</div></div>'}
function home(){
 const rows=selectedRows(),total=sum(rows),work=sum(rows.filter(x=>match(x.host,data.settings.workSites))),files=selectedFiles();
 const hosts=new Set(rows.map(x=>x.host));
 let html=intro('روزت را دوباره ببین.','زمان، فایل‌ها و ردّ کوچک کارهایی که در وب انجام داده‌ای.','حافظهٔ روزهای دیجیتال');
 if(!data.settings.enabled&&!demo)html+='<div class="onboard"><div><h2>حافظه‌ات از اینجا شروع می‌شود.</h2><p>با شروع، فقط نام سایت و زمان تقریبی تب فعال ثبت می‌شود. دانلودها، انتخاب فایل و نام فایل هرکدام کنترل جدا دارند. سایت‌های حساس را در تنظیمات مستثنا کنید.</p></div><div class="onboard-actions"><button class="primary" data-action="toggle">شروع ثبت زمان</button><button class="ghost" data-action="demo">دیدن نمونه</button></div></div>';
 html+='<section class="stats" aria-label="خلاصهٔ بازه">'+[['زمان فعال در مرورگر',duration(total),'بدون جمع‌زدن تب‌های پس‌زمینه','clock'],['زمان کاری',duration(work),n(total?Math.round(work/total*100):0)+'٪ از زمان فعال · بر اساس انتخاب شما','target'],['فایل‌های ثبت‌شده',n(files.length),'دانلود و انتخاب برای بارگذاری','files'],['سایت‌های این بازه',n(hosts.size),'از شروع فعال‌سازی یادبان','home']].map(([l,v,f,i])=>'<article class="stat"><div class="symbol">'+icon(i)+'</div><div class="label">'+l+'</div><div class="value">'+v+'</div><div class="foot">'+f+'</div></article>').join('')+'</section>';
 const bins=period===1?Array.from({length:24},(_,h)=>({label:n(h),rows:rows.filter(r=>r.hour===h)})):Array.from({length:period},(_,i)=>{const d=ago(period-1-i);return {label:dateShort.format(d),rows:rows.filter(r=>r.day===day(d))}});
 const max=Math.max(...bins.map(x=>sum(x.rows)),1);
 const todayWork=sum(data.totals.filter(x=>x.day===day(Date.now())&&match(x.host,data.settings.workSites))),goal=data.settings.goal*60000,pct=Math.min(100,Math.round(todayWork/goal*100));
 html+='<div class="grid"><section class="card"><div class="card-head"><h2>ریتم فعالیتت</h2><div class="legend"><span><i></i>کاری</span><span><i class="other"></i>سایر</span></div></div><div class="chart" role="img" aria-label="نمودار زمان فعالیت در بازهٔ انتخاب‌شده">'+bins.map(b=>{const t=sum(b.rows),w=sum(b.rows.filter(r=>match(r.host,data.settings.workSites)));return '<div class="bar-slot" title="'+esc(b.label+' · '+duration(t))+'"><div class="bar" style="height:'+Math.max(1,t/max*100)+'%"><b style="height:'+(t?w/t*100:0)+'%"></b></div></div>'}).join('')+'</div><div class="axis"><span>'+bins[0].label+'</span><span>'+bins[Math.floor(bins.length/2)].label+'</span><span>'+bins.at(-1).label+'</span></div><div class="chart-note"><span>'+ (period===1?'به تفکیک ساعت محلی':'به تفکیک روز محلی')+'</span><span>'+duration(total)+' در این بازه</span></div></section><section class="card"><div class="card-head"><h2>هدف کاری امروز</h2><button class="textbtn" data-view="settings">تنظیم هدف</button></div><div class="goal-wrap"><div class="ring" style="--pct:'+pct+'%"><div><strong>'+n(pct)+'٪</strong><span>از هدف روزانه</span></div></div><div class="goal-copy"><strong>'+duration(todayWork)+'</strong><p>از '+duration(goal)+' زمان کاری</p></div></div><div class="insight">'+(!data.settings.workSites.length?'سایت‌های کاری‌ات را در تنظیمات انتخاب کن تا سهم کار محاسبه شود.':pct>=100?'به هدف زمانی امروز رسیده‌ای. برای یک استراحت کوتاه هم وقت بگذار.':duration(Math.max(0,goal-todayWork))+' تا رسیدن به هدف امروز باقی مانده است.')+'</div></section></div>';
 html+='<div class="grid"><section class="card sites"><div class="card-head"><h2>زمانت کجا گذشته؟</h2><span class="muted small">سهم هر سایت</span></div>'+siteList(rows)+'</section><section class="card"><div class="card-head"><h2>آخرین ردّ فایل‌ها</h2><button class="textbtn" data-view="files">دیدن همه '+icon('arrow')+'</button></div>'+recent(files.slice(0,4))+'<p class="below">انتخاب فایل برای بارگذاری، موفقیت ارسال را تأیید نمی‌کند.</p></section></div>';
 return html;
}
function siteList(rows){const map=new Map();for(const r of rows)map.set(r.host,(map.get(r.host)||0)+r.ms);const sorted=[...map].sort((a,b)=>b[1]-a[1]);return sorted.length?sorted.slice(0,10).map(([h,ms])=>'<div class="site"><div class="avatar">'+esc(h[0].toUpperCase())+'</div><div><div class="site-name">'+esc(h)+'</div><div class="meter"><span style="width:'+(ms/sorted[0][1]*100)+'%"></span></div></div><div class="site-meta">'+duration(ms)+'<br><button class="textbtn" data-work="'+esc(h)+'">'+(match(h,data.settings.workSites)?'✓ کاری':'ثبت به‌عنوان کار')+'</button></div></div>').join(''):'<div class="empty">'+icon('clock')+'پس از شروع ثبت و استفاده از وب، سهم سایت‌ها اینجا دیده می‌شود.</div>'}
function recent(files){return files.length?files.map(f=>'<div class="site" style="display:flex;gap:12px;padding:12px 0;border-bottom:1px solid var(--line)"><div class="avatar">'+icon('files')+'</div><div style="min-width:0;flex:1"><div class="file-name ltr" style="font-size:12px;overflow-wrap:anywhere">'+esc(f.name||'نام ذخیره نشده')+'</div><div class="muted" style="font-size:10px"><bdi>'+esc(f.host)+'</bdi> · '+(f.dir==='download'?'دانلود':'انتخاب برای ارسال')+'</div></div><span class="kind-tag">'+types[f.kind]+'</span></div>').join(''):'<div class="empty">'+icon('files')+'هنوز فایلی در این بازه ثبت نشده.<br>ثبت فایل‌ها را از تنظیمات فعال کنید.</div>'}
function filesView(){return intro('چیزهایی که از وب با خودت آورده‌ای.','در سوابق محلی جست‌وجو کن و فایل‌ها را از روی زمان و سایت به یاد بیاور.','حافظهٔ فایل‌ها')+'<section class="card"><div class="file-tools"><input type="search" id="search" aria-label="جست‌وجوی فایل و سایت" placeholder="جست‌وجوی نام یا سایت…" value="'+esc(query)+'"><select id="kind" aria-label="نوع فایل"><option value="">همهٔ نوع‌ها</option>'+Object.entries(types).map(([k,v])=>'<option value="'+k+'" '+(kind===k?'selected':'')+'>'+v+'</option>').join('')+'</select><select id="direction" aria-label="جهت فایل"><option value="">همهٔ فعالیت‌ها</option><option value="download" '+(direction==='download'?'selected':'')+'>دانلود تکمیل‌شده</option><option value="selection" '+(direction==='selection'?'selected':'')+'>انتخاب برای بارگذاری</option></select></div><div id="fileResults"></div><p class="below">این فهرست، سابقهٔ مشخصات فایل است. برای پیدا کردن خود فایل از پوشهٔ دانلود مرورگر یا برنامهٔ مربوط استفاده کنید.</p></section>'}
function fileResults(){const list=selectedFiles().filter(f=>(!kind||f.kind===kind)&&(!direction||f.dir===direction)&&(f.name+' '+f.host).toLowerCase().includes(query.toLowerCase()));document.querySelector('#fileResults').innerHTML=list.length?'<div class="table-scroll"><table><thead><tr><th>فایل / سایت</th><th>نوع و فعالیت</th><th>حجم</th><th>زمان</th><th>حذف</th></tr></thead><tbody>'+list.slice(0,limit).map(f=>'<tr><td><div class="file-name ltr">'+esc(f.name||'نام ذخیره نشده')+'</div><bdi class="muted small">'+esc(f.host)+'</bdi></td><td><span class="kind-tag">'+types[f.kind]+'</span><div class="file-direction">'+(f.dir==='download'?'دانلود کامل':'انتخاب برای ارسال')+'</div></td><td class="ltr">'+bytes(f.size)+'</td><td class="small">'+dateShort.format(f.at)+'<br>'+timeFmt.format(f.at)+'</td><td><button class="textbtn" data-delete-file="'+esc(f.id)+'" aria-label="حذف سابقهٔ '+esc(f.name||types[f.kind])+'">'+icon('trash')+'</button></td></tr>').join('')+'</tbody></table></div><div class="controls" style="margin-top:16px"><span class="muted small">'+n(Math.min(limit,list.length))+' از '+n(list.length)+' رکورد</span>'+(list.length>limit?'<button class="ghost" data-action="more">نمایش بیشتر</button>':'')+'</div>':'<div class="empty">'+icon('files')+'فایلی با این مشخصات در بازهٔ انتخاب‌شده نداریم.</div>'}
function settingsView(){const s=data.settings;const check=(id,label,copy)=>'<div class="setting-row"><div><label for="'+id+'">'+label+'</label><p>'+copy+'</p></div><input type="checkbox" id="'+id+'" data-setting="'+id+'" '+(s[id]?'checked':'')+' '+(id==='downloads'&&data.platform==='android'?'disabled':'')+'></div>';
const list=(key,title,copy)=>'<section class="card"><h2>'+title+'</h2><p class="below">'+copy+'</p><form data-list="'+key+'" class="list-edit"><input name="domain" type="text" aria-label="دامنه برای '+title+'" placeholder="example.com" autocomplete="off" required maxlength="253"><button class="primary" type="submit">افزودن</button></form><div class="chips">'+s[key].map(h=>'<button data-remove="'+key+'" data-host="'+esc(h)+'" aria-label="حذف '+esc(h)+' از فهرست">'+esc(h)+' ×</button>').join('')+'</div></section>';
return '<div class="intro"><div><div class="eyebrow">انتخاب با شماست</div><h1>تنظیمات و حریم خصوصی</h1><p>مشخص کن چه چیزی در حافظه‌ات بماند.</p></div></div><div class="help-text">یادبان اطلاعات را در همین پروفایل مرورگر نگه می‌دارد. حافظهٔ محلی رمزگذاری جداگانه ندارد. نسخهٔ '+esc(data.platform)+' · ثبت انتخاب فایل '+(data.observers?.uploads?'فعال':'غیرفعال')+' · ثبت دانلود '+(data.observers?.downloads?'فعال':'غیرفعال')+(data.platform==='android'?'<br>زمان‌سنج اندروید تخمینی است و در نبود رویداد صفحه، بعد از دو دقیقه متوقف می‌شود. ثبت دانلود در اندروید در دسترس نیست.':'')+'</div><div class="settings-grid"><section class="card"><h2>چه چیزی ثبت شود؟</h2>'+check('enabled','ثبت زمان تب فعال','زمان تقریبی استفاده از سایت در پنجرهٔ جلویی. بعد از ۲ دقیقه بیکاری، ثبت متوقف می‌شود.')+check('downloads','دانلودهای تکمیل‌شده','برای نام سایت، نوع و حجم فایل، اجازهٔ اختیاری دانلود درخواست می‌شود.')+check('uploads','انتخاب فایل برای بارگذاری','اجازهٔ اختیاری مشاهدهٔ انتخاب فایل روی سایت‌ها درخواست می‌شود. پس از فعال‌سازی یا ادامهٔ ثبت، صفحه‌های باز را تازه کنید. ابزارهای سفارشی و فریم‌ها ممکن است قابل مشاهده نباشند.')+check('names','نام فایل‌ها','پیش‌فرض خاموش است. فقط نام فایل‌های بعدی ذخیره می‌شود. خاموش کردن، نام‌های قبلی را حذف نمی‌کند.')+'</section><section class="card"><h2>هدف و زمان نگهداری</h2><div class="setting-row"><div><label for="goal">هدف روزانهٔ کار</label><p>بر پایهٔ سایت‌هایی که خودتان کاری برچسب می‌زنید. برچسب‌ها روی گزارش‌های قبلی هم اعمال می‌شوند.</p></div><input type="number" id="goal" min="15" max="1440" value="'+s.goal+'" aria-label="هدف روزانه به دقیقه" style="width:90px"></div><p class="below">هدف به دقیقه، بین ۱۵ تا ۱۴۴۰ دقیقه</p><div class="setting-row"><div><label for="retention">نگهداری سوابق</label><p>کاهش بازه، سوابق قدیمی‌تر را حذف می‌کند. در هر حال حداکثر ۱۵هزار رکورد فایل نگه داشته می‌شود.</p></div><select id="retention">'+[7,30,90].map(d=>'<option '+(s.retention===d?'selected':'')+' value="'+d+'">'+n(d)+' روز</option>').join('')+'</select></div><button class="primary" data-action="saveGoal">ذخیرهٔ هدف</button><p class="below">مرور خصوصی، صفحه‌های داخلی مرورگر و تب‌های پس‌زمینه ثبت نمی‌شوند. وقفه‌های بیش از ۹۰ ثانیه برای جلوگیری از شمارش زمان خواب کنار گذاشته می‌شوند.</p></section>'+list('workSites','سایت‌های کاری','این سایت‌ها و زیردامنه‌هایشان در زمان کاری حساب می‌شوند.')+list('excluded','سایت‌های مستثنا','ثبت بعدی این سایت‌ها و زیردامنه‌هایشان متوقف می‌شود. حذف سابقهٔ قبلی از بخش پایین در دسترس است.')+'<section class="card"><h2>یک نسخه برای خودت</h2><p class="below">JSON شامل سوابق و تنظیمات است. CSV شامل رکوردهای زمان و فایل است. فایل خروجی رمزگذاری نمی‌شود و می‌تواند اطلاعات شخصی داشته باشد.</p><div class="data-count">'+n(data.files.length)+' رکورد فایل · '+n(new Set(data.totals.map(x=>x.host)).size)+' سایت</div><div class="controls"><button class="primary" data-action="json">خروجی JSON</button><button class="ghost" data-action="csv">خروجی CSV</button><button class="ghost" data-action="demo">دیدن نمونه</button></div></section><section class="card delete-zone"><h2>پاک‌سازی حافظه</h2><p class="below">حذف فقط سابقهٔ یادبان را پاک می‌کند. فایل اصلی روی دستگاه باقی می‌ماند. حذف میزبان فقط همان دامنهٔ دقیق را پاک می‌کند.</p><form class="list-edit" id="deleteHostForm"><input type="text" name="domain" aria-label="دامنه برای حذف سابقه" placeholder="example.com" required maxlength="253"><button type="submit" class="danger">حذف سایت</button></form><button class="danger" data-action="clear">پاک‌کردن همهٔ سوابق و تنظیمات</button></section></div>'}
function renderPopup(){const rows=data.totals.filter(x=>x.day===day(Date.now())),total=sum(rows),work=sum(rows.filter(x=>match(x.host,data.settings.workSites)));root.innerHTML='<main class="popup">'+brand()+status()+'<section class="summary"><span class="small">امروز در مرورگر</span><strong>'+duration(total)+'</strong><p>زمان تقریبی تب فعال</p></section><div class="popup-stats"><span class="muted">زمان کاری</span><strong>'+duration(work)+'</strong></div><div class="popup-stats"><span class="muted">فایل‌های امروز</span><strong>'+n(selectedFiles().length)+'</strong></div>'+(!data.settings.enabled?'<p class="consent">با شروع، نام سایت و زمان تب فعال ثبت می‌شود. تنظیمات فایل‌ها و سایت‌های مستثنا در داشبورد هستند.</p>':'')+'<button class="primary" data-action="toggle">'+(data.settings.enabled?'توقف ثبت':'شروع ثبت زمان')+'</button><button class="ghost" data-action="dashboard">باز کردن داشبورد '+icon('arrow')+'</button><p class="below" style="text-align:center">ذخیره روی همین دستگاه · بدون ارسال به سرور</p></main>'}
function render(){if(popup){renderPopup();return}shell();document.querySelector('#content').innerHTML=view==='home'?home():view==='files'?filesView():settingsView();if(view==='files')fileResults()}
async function confirmDelete(copy,action){if(demo){toast('حذف در نمای نمونه انجام نمی‌شود.');return}const d=document.querySelector('#confirm');if(!d)return;d.querySelector('p').textContent=copy;d.querySelector('#confirmYes').onclick=async()=>{d.close();try{data=await action();render();toast('سابقه حذف شد.')}catch(e){toast(e.message)}};d.showModal()}
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000)}
const csvCell=value=>{let text=String(value??'');if(/^[\s\u0000-\u001f]*[=+\-@]/u.test(text)||/^[\t\r\n]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"'};
function exportCsv(){const rows=[['record','day_or_at','hour','host','milliseconds','direction','kind','name','bytes']];for(const r of data.totals)rows.push(['time',r.day,r.hour,r.host,r.ms,'','','','']);for(const f of data.files)rows.push(['file',new Date(f.at).toISOString(),'',f.host,'',f.dir,f.kind,f.name,f.size]);download('yadban-'+day(Date.now())+'.csv','\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8')}
async function action(name){
 if(name==='toggle')return update({enabled:!data.settings.enabled});
 if(name==='cancel')return document.querySelector('#confirm').close();
 if(name==='dashboard'){await api.runtime.openOptionsPage();window.close();return}
 if(name==='demo'){if(popup)await api.tabs.create({url:api.runtime.getURL('dashboard.html?demo=1')});else location.href='dashboard.html?demo=1';return}
 if(name==='exitDemo'){location.href='dashboard.html';return}
 if(name==='more'){limit+=30;fileResults();return}
 if(name==='saveGoal')return update({goal:Number(document.querySelector('#goal').value)});
 if(name==='clear')return confirmDelete('تمام سوابق و تنظیمات یادبان حذف می‌شوند و ثبت فعالیت متوقف خواهد شد. این کار قابل بازگشت نیست.',()=>send({type:'clear'}));
 if(name==='json'){download('yadban-'+day(Date.now())+'.json',JSON.stringify({schema:1,exportedAt:new Date().toISOString(),demo,settings:data.settings,totals:data.totals,files:data.files},null,2),'application/json');return}
 if(name==='csv')exportCsv();
}
root.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;try{
 if(b.dataset.view){view=b.dataset.view;render();return}
 if(b.dataset.period){period=Number(b.dataset.period);limit=30;render();return}
 if(b.dataset.work){const h=b.dataset.work;if(match(h,data.settings.workSites))return toast('این سایت در فهرست کاری است. از تنظیمات قابل تغییر است.');return await update({workSites:[...data.settings.workSites,h]})}
 if(b.dataset.remove)return await update({[b.dataset.remove]:data.settings[b.dataset.remove].filter(x=>x!==b.dataset.host)});
 if(b.dataset.deleteFile)return await confirmDelete('این رکورد از حافظهٔ یادبان حذف می‌شود.',()=>send({type:'deleteFile',id:b.dataset.deleteFile}));
 if(b.dataset.action)await action(b.dataset.action);
 }catch(err){toast(err.message)}});
root.addEventListener('input',e=>{if(e.target.id==='search'){query=e.target.value;limit=30;fileResults()}});
root.addEventListener('change',async e=>{const el=e.target;try{
 if(el.id==='kind'||el.id==='direction'){if(el.id==='kind')kind=el.value;else direction=el.value;limit=30;fileResults();return}
 if(el.id==='retention'){const value=Number(el.value);if(value<data.settings.retention){el.value=data.settings.retention;return confirmDelete('سوابق قدیمی‌تر از '+n(value)+' روز حذف خواهند شد.',()=>send({type:'settings',patch:{retention:value}}))}return await update({retention:value})}
 const key=el.dataset.setting;if(!key)return;
 const value=el.checked;
 if(value&&!demo&&(key==='downloads'||key==='uploads')){const granted=await api.permissions.request(key==='downloads'?{permissions:['downloads']}:{origins:['http://*/*','https://*/*']});if(!granted){el.checked=false;return toast('اجازه صادر نشد. ثبت این بخش خاموش ماند.')}}
 await update({[key]:value});
 }catch(err){el.checked=!el.checked;toast(err.message)}});
root.addEventListener('submit',async e=>{e.preventDefault();const f=e.target;try{const host=new FormData(f).get('domain').trim();if(f.id==='deleteHostForm')return confirmDelete('تمام سابقهٔ مربوط به '+host+' حذف می‌شود.',()=>send({type:'deleteHost',host}));if(f.dataset.list)await update({[f.dataset.list]:[...data.settings[f.dataset.list],host]});}catch(err){toast(err.message)}});
async function refresh(){
 if(demo||!data||document.hidden||pendingMutations||refreshing)return;
 refreshing=true;const revision=mutationRevision;
 try{
  const latest=await send({type:'snapshot'});
  if(revision!==mutationRevision||pendingMutations)return;
  data=latest;refreshError='';
  const focused=document.activeElement;
  const editing=focused?.matches('input,select,textarea,[contenteditable="true"]');
  if(document.querySelector('dialog[open]'))return;
  if(popup||(view==='home'&&!editing))render();
  else if(view==='files'&&document.querySelector('#fileResults'))fileResults();
 }catch(err){if(refreshError!==err.message){refreshError=err.message;toast(err.message)}}
 finally{refreshing=false;}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh()});
if(!demo)setInterval(()=>void refresh(),30000);
async function init(){try{data=demo?demoData():await send({type:'snapshot'});render()}catch(err){root.innerHTML='<main class="popup" style="max-width:580px;margin:40px auto">'+brand()+'<h2>یادبان آمادهٔ اتصال است</h2><p class="consent">'+esc(err.message)+'</p><button class="primary" data-action="demo">دیدن نمونهٔ ساختگی</button></main>'}}
void init();
})();

