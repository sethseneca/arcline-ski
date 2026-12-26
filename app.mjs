import {prepare,match,pitch,review,breakdown,comparisons,replaySections,liveDescentReview,liftCoaching,project,cursor,sample,parseFile,Frames,complete,restoreRuns,mean,vector} from './engine.mjs'
import {pairPrivate,startPrivate,readPairing} from './private-sync.mjs'
import {readQR} from './codecs.mjs'
const $=s=>document.querySelector(s), app=$('#app'),dialog=$('#dialog')
const mint='#72f7cf',orange='#ffb266',blue='#80cafa'
const levels={novice:['● Beginner','#8ee8cf'],easy:['● Green','#69e38a'],intermediate:['■ Blue',blue],advanced:['◆ Black','#effaff'],expert:['◆◆ Double black','#d090ff']}
const text=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const clock=t=>{const s=Math.max(0,Math.round(t));const pad=n=>String(n).padStart(2,'0');return (s>=3600?Math.floor(s/3600)+':'+pad(Math.floor(s/60)%60):Math.floor(s/60))+':'+pad(s%60)}
const fmt=(n,d=0)=>Number.isFinite(n)?n.toFixed(d):'—'
const miles=m=>fmt(m/1609.344,2), mph=v=>v==null?'—':fmt(v*2.23694,1)
const date=r=>r.sample?'Simulated run':new Date(r.started*1000).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})
const stats=(...rows)=>'<div class="stats">'+rows.map(([label,v,u])=>'<div><small>'+label+'</small><strong>'+v+' <em>'+(v==='—'?'':u||'')+'</em></strong></div>').join('')+'</div>'
const button=(key,label,cls='')=>'<button class="'+cls+'" data-action="'+key+'">'+label+'</button>'
const opt=(value,label,selected)=>'<option value="'+text(value)+'" '+(selected?'selected':'')+'>'+text(label)+'</option>'
const row=(action,title,sub,extra='›')=>button(action,'<span>'+text(title)+'<small>'+text(sub)+'</small></span><b>'+extra+'</b>','item')
const marker=t=>levels[t.level]?.[0]||'Unrated'
const season=r=>{const [m,,y]=new Date(r.started*1000).toLocaleDateString('en-US',{timeZone:'America/New_York'}).split('/').map(Number);return y-(m<7?1:0)}
const notice=s=>{$('#notice').textContent=s;if(s)window.scrollTo(0,0)}
let trails=[],runs=[],db,current,report,other,chosen,draw=()=>{},stopCamera,frame,selected=0,view='home',resort='Bear Creek',level='',query='',year='',filter='',goal=300
let pendingImports=0,reloadPending=false
const PRIVATE_ENDPOINT='https://arcline-private-sync.sethseneca.workers.dev/inbox'
let privateStop=null, privatePaired=false, currentSync=null, privateSignature='', privateNotice='',liveConnectionIssue=false,liveCacheSession=null
function syncBadge(message,action=''){
 const el=$('#private-sync-state');if(!el)return
 el.innerHTML='<span>'+text(message)+'</span>'+(action?button(action,action==='syncLive'?'View live run':'Set up sync','link'):'')
}
function privatePairDialog(){
 if(privatePaired){notice('Private sync is already paired. Keep your existing setup.');return}
 popup('<h3>Private automatic sync</h3><p>One-time setup. Your watch must be paired with your iPhone and connected through Garmin Connect. Enter the private Replay code. Keep this code private.</p><label for="private-code">Private Replay code</label><input id="private-code" type="password" autocomplete="off" autocapitalize="none" spellcheck="false">'+button('syncPairSave','Connect securely','primary')+'<p id="pair-result" role="status"></p><p>Original Garmin activity and private backups remain your recovery path.</p>')
}
async function privateSavePair(){
 const el=$('#private-code');if(!el||privatePaired)return;const code=el.value;el.value='';$('#pair-result').textContent='Connecting…'
 try{await pairPrivate(code,PRIVATE_ENDPOINT);dialog.close();await privateBoot();notice('Private sync connected. Start on your Garmin.')}
 catch{const status=$('#pair-result');if(status)status.textContent='Could not connect. Check the private code and internet connection.'}
}
const liveReviewCache=new Map()
function liveAge(p){
 if(!p)return 'No GPS data yet'
 const age=Math.max(0,Math.round(Date.now()/1000-p.t))
 return age<5?'Just updated':age<60?'Updated '+age+'s ago':'Updated '+Math.floor(age/60)+'m ago'
}
function liftCard(recap,delayed){
 const {latest,previous,count}=recap
 if(!latest)return '<section class="card lift-review"><div class="eyebrow">Between runs</div><h2>Your first descent</h2><p>'+text(liftCoaching(null,null))+'</p><small>Record once for the entire day; do not stop for reviews.</small></section>'
 const change=(previous?.rhythm!=null&&latest.rhythm!=null)?latest.rhythm-previous.rhythm:null
 const trend=change==null?'': '<div class="lift-trend">'+text((change>0?'+':'')+change+' rhythm points vs. your previous run on this trail')+'</div>'
 return '<section class="card lift-review" aria-label="Most recent completed descent"><div class="row"><div class="eyebrow">Between runs</div><span class="lift-chip">'+(delayed?'Last received':'Descent '+count)+'</span></div><h1>'+text(latest.trailName||'Last descent')+'</h1><p>'+clock(latest.duration)+' · '+(latest.reliable?'GPS-estimated review':'GPS gaps · limited data')+'</p><div class="lift-cue"><div class="eyebrow">Try next run</div><p>'+text(liftCoaching(latest,previous))+'</p></div>'+
 '<div class="lift-metrics">'+
 stats(['Turn rhythm',fmt(latest.rhythm),'/100'],['Avg. turn',fmt(latest.avgTurn,1),'s'],['Moving average',mph(latest.meanSpeed),'mph'],['Clear turns',fmt(latest.turns)])+'</div>'+trend+
 '<small>Review while stopped or safely riding the lift. GPS estimates your path and timing, not ski-edge angle.</small></section>'
}
function refreshLiveView(){
 if(view==='live'&&!dialog.open)liveSyncView()
}
function liveSyncView(){
 if(!currentSync){home();return}
 const g=currentSync,p=g.data.at(-1),elapsed=p?.t-g.started||0
 if(liveCacheSession!==g.started){liveReviewCache.clear();liveCacheSession=g.started}
 const recap=liveDescentReview(g,trails,liveReviewCache)
 const delayed=liveConnectionIssue||!p||Date.now()/1000-p.t>18,active=!delayed&&!g.pending
 const scroll=view==='live'?window.scrollY:0,focused=view==='live'?document.activeElement?.dataset?.action:null
 const stateLabel=g.pending?'Finishing sync':delayed?'Connection catching up':recap.onLift?'Lift ride · recording continues':'Recording on Garmin'
 show('<section class="card live-session"><div class="row"><div class="eyebrow">'+text(stateLabel)+'</div><span class="lift-chip">'+text(liveAge(p))+'</span></div>'+stats(['Elapsed',clock(elapsed)],['Speed',active&&p.speed>=0?mph(p.speed):'—','mph'],['Heart rate',active&&p.hr>=25?p.hr:'—','bpm'])+'<small>'+ (delayed?'Showing the latest received data. Reconnect to catch up. Your watch keeps recording independently.':'Your watch keeps recording. No need to stop.')+'</small></section>'+liftCard(recap,delayed)+
 (g.data.length>1?'<section class="card"><h2>Today’s track</h2><canvas id="line" aria-label="Recorded GPS track"></canvas><small>'+g.data.length+' received GPS points</small></section>':'')+button('history','Open saved runs')+button('syncHelp','My run is missing','link'),'live')
 if(g.data.length>1){draw=()=>strokeMap($('#line'),[{pts:g.data,color:mint,width:4}],(c,f)=>drawSkier(c,f(p)));draw()}
 if(scroll)window.scrollTo(0,scroll)
 if(focused){app.querySelector('button[data-action="'+focused+'"]')?.focus({preventScroll:true})}
}
async function privateBoot(){
 privateStop?.();privateStop=null;liveConnectionIssue=false
 if(!db){syncBadge('Private sync needs local storage');return}
 try{privatePaired=!!await readPairing();if(!privatePaired){syncBadge('Garmin · automatic sync not paired','syncPair');return}
 syncBadge('Garmin · ready to sync')
 privateStop=await startPrivate({endpoint:PRIVATE_ENDPOINT,prior:id=>runs.find(r=>r.started===id&&complete(r)&&r.expectedSamples>=2),
  async save(r){
   r.goal=goal;await save([r],true)
   const stored=(await readRuns()).find(x=>x.id===r.id)
   return !!stored&&complete(stored)&&stored.stopped===r.stopped&&JSON.stringify(stored.data)===JSON.stringify(r.data)
  },
  progress(g,bad){
   if(bad){liveConnectionIssue=true;privateSignature='';syncBadge('Sync incomplete · keep your Garmin activity',currentSync?'syncLive':'');refreshLiveView();return}
   liveConnectionIssue=false
   const before=currentSync;currentSync=g
   if(g){const label=g.pending?'Garmin · finishing sync':Date.now()/1000-(g.data.at(-1)?.t??0)>18?'Garmin · catching up':'Garmin · recording';syncBadge(label,'syncLive');const sig=[g.started,g.data.length,g.pending,label].join();if(sig!==privateSignature&&view==='live'&&!dialog.open){liveSyncView();privateSignature=sig}}
   else {syncBadge(before?'Garmin · saved on this device':'Garmin · ready to sync');privateSignature='';if(before&&view==='live'&&!dialog.open)home()}
  },failed(){liveConnectionIssue=true;privateSignature='';syncBadge('Garmin · sync paused, will retry',currentSync?'syncLive':'');refreshLiveView()}
 })
 }catch{syncBadge('Garmin · setup unavailable','syncPair')}
}

function finishUpdate(){
 if(reloadPending&&!pendingImports&&!stopCamera)location.reload()
}
const trailOf=r=>trails.find(t=>t.id===r.trailID)
const name=r=>trailOf(r)?.name||'Unmatched run'
try{
 const saved=Number(localStorage.getItem('arcline-goal-seconds'))
 if(saved>=60&&saved<=1800&&saved%30===0)goal=saved
}catch{}
function show(html,page='home'){
 cancelAnimationFrame(frame);frame=0;draw=()=>{};notice('')
 document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-current',(page==='live'?'home':page)===b.dataset.action?'page':'false'))
 view=page;app.innerHTML=html;window.scrollTo(0,0)
}
function canvas(el){
 const w=el.clientWidth,h=el.clientHeight,d=Math.min(3,devicePixelRatio||1)
 el.width=w*d;el.height=h*d
 const c=el.getContext('2d');c.scale(d,d);c.lineJoin=c.lineCap='round'
 return {c,w,h}
}
function line(c,a,b,color,width=1){
 c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.moveTo(...a);c.lineTo(...b);c.stroke()
}
function dot(c,a,color,n=5){c.beginPath();c.arc(...a,n,0,Math.PI*2);c.fillStyle=color;c.fill()}
const replayIcon=new Image(),face=new Image()
replayIcon.src='./icon.png'
try{const photo=localStorage.getItem('arcline-avatar');if(photo?.startsWith('data:image/jpeg;base64,'))face.src=photo}catch{}
face.onload=()=>draw()
function drawSkier(c,pt){
 const [x,y]=pt,img=face.naturalWidth?face:replayIcon
 dot(c,pt,'#fff',15)
 if(!img.naturalWidth){dot(c,pt,mint,10);return}
 c.save();c.beginPath();c.arc(x,y,13,0,Math.PI*2);c.clip();c.drawImage(img,x-13,y-13,26,26);c.restore()
}
async function savePhoto(file){
 if(!file)return
 try{
  const img=await createImageBitmap(file),size=Math.min(img.width,img.height)
  const el=document.createElement('canvas');el.width=el.height=128
  el.getContext('2d').drawImage(img,(img.width-size)/2,(img.height-size)/2,size,size,0,0,128,128)
  img.close()
  const data=el.toDataURL('image/jpeg',.86)
  localStorage.setItem('arcline-avatar',data);face.src=data
 }catch{notice('Could not save this image. Try a smaller photo.')}
}
function hero(){
 const {c,w,h}=canvas($('#art'))
 const glow=c.createRadialGradient(w*.71,60,2,w*.71,60,92)
 glow.addColorStop(0,'#60e8d86b');glow.addColorStop(1,'#60e8d800');c.fillStyle=glow;c.fillRect(0,0,w,h)
 dot(c,[w*.71,54],mint,24)
 for(let k=0;k<3;k++){
  const points=[[[0,87],[.18,63],[.28,79],[.355,50],[.39,57],[.49,16],[.64,68],[.75,56],[1,90]],[[0,96],[.23,31],[.47,101],[.6,83],[.7,103],[.85,65],[1,89]],[[0,66],[.18,111],[.35,77],[.56,117],[.79,89],[1,123]]][k]
  c.beginPath();c.moveTo(0,h);points.forEach(([x,y])=>c.lineTo(w*x,y));c.lineTo(w,h);c.fillStyle=['#295778','#183e59','#0d2a40'][k];c.fill()
  for(let i=0;i<points.length-1;i++){
   const [x,y]=points[i],[u,v]=points[i+1]
   line(c,[x*w,y],[u*w,v],'#a0dbef91',1.4)
   if(v>y){c.fillStyle='#8ac7e622';c.beginPath();c.moveTo(w*x,y);c.lineTo(w*u,v);c.lineTo(w*(x+.03),v+28);c.fill()}
  }
 }
 for(let i=0;i<9;i++){c.beginPath();c.moveTo(0,114+i*9);c.bezierCurveTo(w*.4,167+i*7,w*.67,80+i*11,w,130+i*8);c.strokeStyle='#79c9ef36';c.lineWidth=1;c.stroke()}
 // Parallel edges follow a single downhill line, widening into the foreground.
 const track=new Path2D()
 track.moveTo(w*.53,104)
 track.bezierCurveTo(w*.48,106,w*.44,109,w*.44,115)
 track.bezierCurveTo(w*.44,127,w*.65,121,w*.65,134)
 track.bezierCurveTo(w*.65,149,w*.31,140,w*.31,153)
 track.bezierCurveTo(w*.31,166,w*.74,144,w*.74,190)
 track.bezierCurveTo(w*.74,198,w*.71,199,w*.675,203)
 c.save();c.translate(0,3);c.strokeStyle='#55c9bd';c.lineWidth=.85;c.stroke(track);c.restore()
 const edge=c.createLinearGradient(0,105,0,218)
 edge.addColorStop(0,'#95efed');edge.addColorStop(1,mint)
 c.strokeStyle=edge;c.lineWidth=1.75;c.stroke(track)
 const scale=Math.min(w/360,h/220)*.137
 c.save();c.translate(w*.675,203);c.scale(scale,scale);c.translate(-499,-770)
 function mark(color,width,points){
  c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y))
  c.strokeStyle=color;c.lineWidth=width;c.stroke()
 }
 dot(c,[297,586],'white',38)
 const suit=new Path2D('M330 676 C296 660 321 611 354 627 L441 670 C462 680 462 706 441 717 L331 764 L311 731 L371 696 Z')
 c.fillStyle='white';c.fill(suit)
 mark('white',32,[[367,724],[433,784]])
 mark(mint,19,[[218,843],[228,851],[240,855],[255,855],[272,850],[499,770]])
 mark('white',39,[[320,748],[409,831]])
 mark(mint,16,[[266,873],[275,880],[288,884],[302,884],[318,879],[546,799]])
 c.restore()

}
function home(){
 if(currentSync)return liveSyncView()
 if(runs.length)return openRun(runs[0])
 show('<section class="hero"><div class="eyebrow">Downhill &nbsp; / &nbsp; Turn analysis</div><h1>Find your rhythm.</h1><canvas id="art" aria-label="A skier carving linked turns beneath the peaks"></canvas><p>Review each turn, replay your line and find your steadiest stretch.</p>'+button('scan','Scan watch replay','primary wide')+button('import','Import a saved file','wide')+'</section>'+row('sample','Explore a sample run','Broadway · Bear Creek · 24 turns')+button('guide','How to get runs from Garmin','link')+'<p class="sub">Your runs stay on this device. Back them up before clearing site data.</p>')
 draw=hero;draw()
}
function strokeMap(el,lines,overlay,zoom=1,pan=[0,0]){
 const {c,w,h}=canvas(el),origin=lines[0].pts[0]
 let x=Infinity,y=Infinity,X=-Infinity,Y=-Infinity
 const flat=p=>{const [u,v]=vector(origin,p);return [u,-v]}
 for(const {pts} of lines)for(const p of pts){const [u,v]=flat(p);x=Math.min(x,u);y=Math.min(y,v);X=Math.max(X,u);Y=Math.max(Y,v)}
 const scale=Math.min((w-50)/Math.max(1,X-x),(h-68)/Math.max(1,Y-y))*zoom
 const project=p=>{const [u,v]=flat(p);return [(u-(X+x)/2)*scale+w/2+pan[0],(v-(Y+y)/2)*scale+h/2+pan[1]]}
 const hits=[]
 for(const {pts,color,width,trail} of lines){
  let a=project(pts[0])
  for(let i=1;i<pts.length;i++){
   const b=project(pts[i])
   if(!pts[i].gap){
    if(pts[i].phase!=='Lift')line(c,a,b,typeof color==='function'?color(i-1):color,width)
    if(trail)hits.push({a,b,trail})
   }
   a=b
  }
  if(!trail&&pts.some(p=>p.phase==='Lift')){
   c.save();c.beginPath();c.setLineDash([1,7]);c.strokeStyle='#ff6776';c.lineWidth=4
   for(let i=1;i<pts.length;i++)if(pts[i].phase==='Lift'&&!pts[i].gap){
    if(i===1||pts[i-1].phase!=='Lift')c.moveTo(...project(pts[i-1]))
    c.lineTo(...project(pts[i]))
   }
   c.stroke();c.restore()
  }
 }
 c.font='bold 12px -apple-system, sans-serif';c.fillStyle='#e6f6ff';c.fillText('↑ N',13,22)
 const m=[1000,500,200,100,50,20,10,5,2,1].find(k=>k*scale<75)
 if(m){line(c,[13,h-12],[13+m*scale,h-12],'white',2);c.fillText(m+' m',13,h-19)}
 if(overlay)overlay(c,project)
 return hits
}
let range,head=0,playbackSpeed=4
function jumpTo(index){
 const section=report.sections[index]
 if(!section)return
 resetClip()
 head=section.offset
 paint()
}
function jumpMenu(sections){
 if(!sections.length)return ''
 return '<div class="row"><button id="backSection" aria-label="Previous lift or descent" class="circle">‹</button>'+
  '<select id="jump" aria-label="Jump to a lift or descent">'+sections.map((s,i)=>opt(i,s.label+' · '+clock(s.offset),i===0)).join('')+'</select>'+
  '<button id="nextSection" aria-label="Next lift or descent" class="circle">›</button></div>'
}
function lane(q,r,id,fraction){
 const points=q.data,now=r.started+(r.stopped-r.started)*fraction
 const section=q.sections?.[q.sectionIndex]
 const start=section?Math.max(0,section.first-1):0
 const visible=section?points.slice(start,section.last+1):points
 const at=cursor(q,r,id==='A'?head:now-r.started,id==='A'&&head===range[1]),fresh=!!at,p=at?.p,active=at?.marker
 const turn=at?.turn
 const pass=section?.part
 const t=pass&&p?.phase==='Skiing'&&p.t>=pass.started&&p.t<=pass.stopped?trailOf(pass):trailOf(r)
 if(id==='A'&&turn&&turn.index!==selected)selectTurn(turn.index,false)
 const color=j=>{
  const arc=q.turns[points[start+j].turn]
  if(!arc||arc.sparse||q.score===null)return '#699eca'
  return Math.abs(arc.seconds-q.avg)<=.2*q.avg?mint:orange
 }
 strokeMap($('#map'+id),[{pts:visible,color,width:3}],(c,xy)=>{
  if(fresh){
   drawSkier(c,xy(active))
  }
 })
 const label=fresh&&p.phase!=='Skiing'?p.phase:turn?(turn.angle>0?'Right':'Left')+' '+(turn.index+1)+' · '+fmt(Math.abs(turn.angle))+'° path':fresh?'Skiing':'GPS gap'
 const pace=at?.pace,lead=Math.round(pace?.lead??0)
 const delta=lead===0?'On target':clock(Math.abs(lead))+(lead>0?' ahead':' behind')
 const time=pace?.finish==null?'—':clock(pace.finish)
 $('#live'+id).innerHTML='<div class="sub">'+clock(now-r.started)+' / '+clock(r.stopped-r.started)+' · <span class="accent">'+label+'</span></div>'+stats(['Speed',fresh?mph(p.speed):'—','mph'],['Pitch',fresh?fmt(pitch(t,p)):'—','°'],['Pulse',fresh?fmt(p.hr):'—','bpm'])+
 (pace?'<div class="sub">'+clock(r.goal)+' target · '+delta+'<br>Finish pace '+time+' · '+miles(pace.remaining)+' mi left</div>':'')

}
function paint(){
 if(report.sections?.length){
  const i=Math.max(0,report.sections.findLastIndex(s=>s.offset<=head))
  report.sectionIndex=i
  $('#jump').selectedIndex=i
  $('#backSection').disabled=i===0
  $('#nextSection').disabled=i===report.sections.length-1
 }
 const f=head/Math.max(1,current.stopped-current.started)
 lane(report,current,'A',f)
 if(other)lane(other.report,other.run,'B',f)
 $('#progress').value=head
}
function pause(){
 cancelAnimationFrame(frame);frame=0
 if($('#play'))$('#play').textContent='Play'
}
function play(){
 if(frame){pause();return}
 if(head>=range[1]-.01||head<range[0])head=range[0]
 let last=performance.now()
 $('#play').textContent='Pause'
 const controls=($('#jump')||$('#play')).parentElement
 if($('#liveA').getBoundingClientRect().bottom>document.querySelector('nav').getBoundingClientRect().top||controls.getBoundingClientRect().top<0){
  controls.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
 }
 function tick(now){
  if(now-last>65){head=Math.min(range[1],head+(now-last)*playbackSpeed/1000);last=now;paint()}
  if(head>=range[1])pause();else frame=requestAnimationFrame(tick)
 }
 frame=requestAnimationFrame(tick)
}
function selectTurn(i,seek=true){
 const arc=report.turns[i];if(!arc)return
 selected=i
 const {data,turns}=report
 if(seek){pause();head=data[arc.a].t-current.started;resetClip();paint()}
 $('#turn').value=i
 $('#which').textContent=(arc.angle>0?'Right':'Left')+' · '+(i+1)+' of '+turns.length
 $('#prev').disabled=!i;$('#next').disabled=i===turns.length-1
 $('#metrics').innerHTML=stats(['Path change',fmt(Math.abs(arc.angle)),'°'],['Est. radius',fmt(arc.radius,1),'m'],['Duration',fmt(arc.seconds,1),'s'])+'<div class="divider"></div>'+stats(['Turn speed',mph(arc.length/arc.seconds),'mph'],['Pulse',fmt(arc.pulse),'bpm'],['Arc length',fmt(arc.length*3.28084),'ft'])+(arc.sparse?'<small class="warn">Sparse GPS · excluded from rhythm scores</small>':'')
 const start=Math.max(0,arc.a-4),pts=data.slice(start,arc.b+5)
 strokeMap($('#detail'),[{pts,width:4,color:j=>j+start>=arc.a&&j+start<arc.b?mint:'#375779'}],(c,xy)=>{
  for(const j of [arc.a,arc.b])dot(c,xy(data[j]),'white',5)
 })
}
function compareTempo(q){
 if(!q.pair)return ''
 const {steady,quick}=q.pair
 const delta=Math.round(steady.length*3.28084)-Math.round(quick.length*3.28084)
 const distance=delta===0?'the same distance':Math.abs(delta)+' ft '+(delta>0?'more':'less')
 const peak=Math.max(...[steady,quick].flatMap(c=>q.turns.slice(c.start,c.end+1).map(t=>t.seconds)))
 function clip(c,key,label){
  const bars=q.turns.slice(c.start,c.end+1).map((t,i)=>{
   const h=26*t.seconds/peak
   return '<rect x="'+(i*11)+'" y="'+(28-h)+'" width="7" height="'+h+'" rx="3"/>'
  }).join('')
  return button(key,'<span class="row"><span>'+label+'<small>Turns '+(c.start+1)+'–'+(c.end+1)+'</small></span><svg viewBox="0 0 40 30" aria-hidden="true">'+bars+'</svg><b aria-hidden="true">▶</b></span>'+
   stats(['Per turn',fmt(c.tempo,1),'s'],['Arc length',fmt(c.length*3.28084),'ft'],['Mean pulse',fmt(c.pulse),'bpm']),'tempo')
 }
 return '<section class="card"><div class="eyebrow">Replay at 1×</div><h2>Compare your tempo</h2><p>Each bar is one turn. Taller bars mean more time in the turn.</p>'+
  clip(steady,'steady','Longer, steady turns')+clip(quick,'quick','Quicker turns')+
  '<strong>In the longer set, each turn averaged '+fmt(steady.tempo-quick.tempo,1)+' s more and covered '+distance+'.</strong><small>Terrain and speed can vary. Heart rate can lag effort.</small>'+
  '<details><summary>How we picked these turns</summary><p>Each set links four alternating turns with closely spaced GPS readings. We picked the longest set with each turn within 20% of its own average time, then the quickest separate set at least 10% and half a second faster per turn. Pulse needs readings in every turn and at least half the samples.</p></details></section>'
}
function replayClip(c,label){
 pause();selectTurn(c.start)
 range=[head,report.data[report.turns[c.end].b].t-current.started]
 playbackSpeed=1;$('#rate').textContent='1×'
 $('#clip').innerHTML='<span class="accent">'+label+' · '+(c.start+1)+'–'+(c.end+1)+'</span>'+button('full','Full run','link')
 $('#mapA').scrollIntoView({block:'start'});play()
}
function resetClip(){
 range=[0,current.stopped-current.started]
 $('#clip').replaceChildren()
}
function coach(q){
 if(!q.eligible)return '<p class="warn">Partial recording. Scores and coaching are paused.</p>'
 const {score,symmetry,l,r,best,clear,avg}=q
 const cue=symmetry==null?'Record at least two clear turns each way to compare your timing.':symmetry<90?(l<r?'Left':'Right')+' turns averaged '+(100-symmetry)+'% less time. On similar terrain, aim for a matched tempo on both sides.':best?'Your steadiest sequence averaged '+fmt(best.duration/4,1)+' seconds per turn. Compare that cadence on your next run on the same trail.':'Compare your timing on a repeat of this trail.'
 const short=clear.filter(x=>x.seconds<avg).map(x=>x.pulse).filter(Number.isFinite),long=clear.filter(x=>x.seconds>=avg).map(x=>x.pulse).filter(Number.isFinite)
 return stats(['Rhythm',fmt(score),'/100'],['Symmetry',fmt(symmetry),'%'],['Avg. turn',fmt(avg,1),'s'])+'<div class="divider"></div><div class="eyebrow">Next run</div><p>'+cue+'</p>'+
 (best&&![q.pair?.steady,q.pair?.quick].includes(best)?button('best','Replay turns '+(best.start+1)+'–'+(best.end+1)):'')+
 (!q.pair&&short.length>=2&&long.length>=2?'<small>Shorter turns averaged '+fmt(mean(short))+' bpm and longer turns '+fmt(mean(long))+' bpm. Heart rate can lag effort.</small>':'')+
 '<details><summary>How scoring works</summary><p>Rhythm uses average absolute deviation from mean turn time as a percentage, subtracted from 100 with a minimum of zero. Four clear turns are needed. Symmetry compares the shorter and longer side averages. GPS direction changes describe your path. Measuring ski-edge angle or foot pressure requires other sensors.</p></details>'
}
const laneHTML=id=>'<div class="stack"><canvas id="map'+id+'" aria-label="Run '+id+' track"></canvas><div id="live'+id+'" class="stack"></div></div>'
function sessionStats(q){
 const t=q.timeline
 return stats(['Ski',clock(t.ski)],['Lift',clock(t.lift)],['Stopped',clock(t.paused)])+
 (t.unknown?'<small>'+clock(t.unknown)+' without reliable GPS</small>':'')+
 (t.lifts.length?'<small>Red dotted line · estimated lift rides</small><details><summary>Each lift ride</summary>'+t.lifts.map(([a,b],i)=>'<p>Lift '+(i+1)+' · '+clock(q.data[b].t-q.data[a-1].t)+'</p>').join('')+'</details>':'')
}
function profile(q,t){
 if(!q.eligible||q.clear.length<4||q.timeline.lift)return ''
 const speeds=q.clear.map(a=>a.length/a.seconds)
 const sections=[[],[],[]]
 if(t)q.clear.forEach((turn,i)=>{
  const loc=project(t,q.data[Math.floor((turn.a+turn.b)/2)])
  if(loc.offset<35)sections[Math.min(2,Math.floor(3*loc.along/t.length))].push(speeds[i])
 })
 const bands=sections.map((a,i)=>{
  a.sort((a,b)=>a-b)
  return '<div class="row"><span>'+['Upper','Middle','Lower'][i]+'</span><b>'+(a.length<4?'—':mph(a[Math.floor(a.length/4)])+'–'+mph(a[Math.floor((a.length-1)*.75)])+' mph')+'</b></div>'
 })
 return '<section class="card"><h2>Your turn speeds</h2><p>'+mph(mean(speeds))+' mph average across clear turns</p>'+(t?bands.join(''):'')+'<small>Middle half of your speeds, with at least four measured turns per section. These are observations only.</small></section>'
}
const sessions=new WeakMap()
function dayOf(session){
 if(!sessions.has(session))sessions.set(session,breakdown(session,trails))
 return sessions.get(session)
}
function dayRow({session:r,parts,hasLift},scores){
 const places=new Set(parts.map(p=>trailOf(p)?.resort).filter(Boolean))
 const title=places.size===1?[...places][0]:'Ski day'
 const count=parts.length?' · '+parts.length+(parts.length===1?' descent':' descents'):''
 return row('run:'+runs.indexOf(r),hasLift?title+count:name(r),date(r)+' · '+clock(r.stopped-r.started)+(complete(r)?'':' · Incomplete'),hasLift||!complete(r)?'›':fmt(scores.get(r)))
}
function openRun(session,comparison=null,index=null){
 const {parts,hasLift}=dayOf(session)
 index??=0
 const r=parts[index-1]||(hasLift?{...session,trailID:null}:session)
 const selector=parts.length?'<select id="descent" aria-label="View session or descent">'+opt(0,'Full session · '+clock(session.stopped-session.started),index===0)+parts.map((p,i)=>opt(i+1,'Descent '+(i+1)+' · '+name(p)+' · '+clock(p.stopped-p.started),index===i+1)).join('')+'</select><small>Estimated from elevation. The full session includes lifts.</small>':''
 current=r;report=review(r);other=comparison?{run:comparison,report:review(comparison)}:null
 const q=report,t=trailOf(r),duration=r.stopped-r.started
 q.sections=hasLift&&!index?replaySections(r).map(s=>({...s,part:parts[s.pass]})):[]
 selected=0;head=0;range=[0,duration];playbackSpeed=4
 const options=r.sample&&t?[{...sample(t,4),goal:r.goal}]:t&&q.eligible?comparisons(r,runs.flatMap(x=>dayOf(x).records)):[]
 const result=!q.eligible?'Partial recording. Import a complete ArcLine backup or scan this run again to recover missing points.':
   q.timeline.lift?'Select a descent to compare ski time against the target.':
   q.breaks?'GPS gaps prevent a continuous pace comparison.':
   (Math.round(q.timeline.ski)===r.goal?'Finished on target':clock(Math.abs(q.timeline.ski-r.goal))+(q.timeline.ski<r.goal?' under':' over')+' the target')+'. Compare only equivalent routes.'
 const comparisonUI=options.length?'<select id="compare" aria-label="Compare runs">'+opt('',other?'Solo replay':'Compare runs…',!other)+options.map((x,i)=>opt(i,x.sample?'Compare shorter turns':date(x)+' · '+clock(x.stopped-x.started),other?.run.id===x.id&&other.run.started===x.started)).join('')+'</select>':''
 show(selector+'<div class="row"><span class="eyebrow">'+date(r)+'</span>'+button('import','Import +')+'</div><h1>'+text(hasLift&&!index?'Your ski day':name(r))+'</h1><p>'+(t?text(marker(t)+' · '+t.resort):'GPS track')+'</p>'+
 '<section class="card">'+stats(['Turns',q.turns.length],['Duration',clock(duration)],['Distance',miles(q.meters),'mi'])+sessionStats(q)+
 comparisonUI+jumpMenu(q.sections)+'<div class="row" id="clip"></div><div class="row"><button id="play" class="primary" data-action="play">Play</button><input aria-label="Replay position" type="range" id="progress" min="0" step="any" max="'+duration+'" value="0"><button id="rate" data-action="rate">4×</button></div>'+
 (other?'<div class="split"><b>A · This run</b><b>B · Comparison</b>'+laneHTML('A')+laneHTML('B')+'</div><small>Aligned by elapsed percentage. Each run has its own clock.</small>'+stats(['Rhythm A / B',fmt(q.score)+' / '+fmt(other.report.score)],['Turns A / B',q.turns.length+' / '+other.report.turns.length],['Avg. s A / B',fmt(q.avg,1)+' / '+fmt(other.report.avg,1)]):laneHTML('A'))+
 '<small><span class="accent">● On rhythm</span> &nbsp; <span class="warn">● Varied</span> &nbsp; <span class="blue">● Unscored</span></small><details><summary>How to read the replay</summary><p>Mint marks turns within 20% of average time. Pitch is from mapped terrain. Pace compares distance along this recording with an even target. Finish pace projects the average so far.'+(q.breaks?' GPS gaps are left blank.':'')+'</p></details></section>'+
 '<details class="card"><summary>My replay marker</summary><p>Choose a photo to keep on this device.</p><input id="avatar" type="file" accept="image/*"><button id="clearAvatar">Use skier icon</button></details>'+profile(q,t)+
 '<section class="card"><h2>Turn coaching</h2>'+coach(q)+'</section>'+compareTempo(q)+
 (q.turns.length?'<section class="card"><div class="row"><button id="prev" data-action="prev" class="circle" aria-label="Previous turn">‹</button><h2 id="which"></h2><button id="next" data-action="next" class="circle" aria-label="Next turn">›</button></div><canvas id="detail" aria-label="Selected turn highlighted"></canvas><input id="turn" aria-label="Turn number" type="range" min="0" value="0" max="'+(q.turns.length-1)+'"><div id="metrics" class="stack"></div></section>':'<p>No clear turns. GPS may have been too sparse.</p>')+
 '<section class="card">'+stats(['Top speed',mph(q.peak),'mph'],['Mean pulse',fmt(q.pulse),'bpm'],['Time goal',clock(r.goal)])+'<small>'+result+'</small></section>'+button('scan','Scan watch replay')+(r.sample?button('closeSample','Close sample','link'):''))
 $('#avatar').onchange=e=>savePhoto(e.target.files[0])
 $('#clearAvatar').onclick=()=>{try{localStorage.removeItem('arcline-avatar')}catch{}face.removeAttribute('src');$('#avatar').value='';draw()}
 $('#progress').oninput=e=>{pause();head=+e.target.value;resetClip();paint()}
 if($('#jump')){
  $('#jump').onchange=e=>jumpTo(+e.target.value)
  $('#backSection').onclick=()=>jumpTo(q.sectionIndex-1)
  $('#nextSection').onclick=()=>jumpTo(q.sectionIndex+1)
 }
 if($('#descent'))$('#descent').onchange=e=>openRun(session,null,+e.target.value)
 if($('#compare'))$('#compare').onchange=e=>openRun(session,e.target.value===''?null:options[+e.target.value],index)
 if($('#turn'))$('#turn').oninput=e=>selectTurn(+e.target.value)
 draw=()=>{paint();selectTurn(selected,false)};draw()
}
let mapHits=[],z=1,pan=[0,0]
function browse(){
 show('<div class="eyebrow">Offline mountain guide</div><h1>Trail atlas</h1><div class="row"><select id="mountain" aria-label="Mountain">'+[...new Set(trails.map(t=>t.resort))].map(v=>opt(v,v,v===resort)).join('')+'</select><select aria-label="Difficulty" id="level">'+opt('','All ratings',!level)+Object.entries(levels).map(([k,v])=>opt(k,v[0],k===level)).join('')+'</select></div>'+
 '<section class="card"><canvas id="atlas" data-map aria-label="Trail map"></canvas><div class="tools">'+button('in','Zoom +')+button('out','Zoom −')+button('fit','Fit all')+'</div><div id="chosen" class="stack"></div></section>'+
 '<div class="row">Time target<input type="range" id="goal" aria-label="Target time in seconds" min="60" max="1800" step="30" value="'+goal+'"><b id="clock">'+clock(goal)+'</b></div><p class="sub">Mapped segments only. Targets are for comparison. Always check posted signs and closures.</p>'+
 '<input type="search" id="search" placeholder="Find a trail" aria-label="Find a trail"><div id="results" class="list"></div>','trails')
 const el=$('#atlas')
 $('#mountain').onchange=e=>{resort=e.target.value;level='';query='';chosen=null;z=1;pan=[0,0];browse()}
 $('#level').onchange=e=>{level=e.target.value;chosen=null;z=1;pan=[0,0];draw()}
 $('#goal').oninput=e=>{goal=+e.target.value;try{localStorage.setItem('arcline-goal-seconds',String(goal))}catch{notice('Target applies until you close this page.')}$('#clock').textContent=clock(goal);draw()}
 $('#search').value=query
 $('#search').oninput=e=>{query=e.target.value;list()}
 const all=trails.filter(t=>t.resort===resort)
 function list(){
  const rows=all.filter(t=>(!level||t.level===level)&&t.name.toLowerCase().includes(query.toLowerCase()))
  $('#results').innerHTML='<span class="eyebrow">'+rows.length+' segments</span>'+rows.map(t=>row('pick:'+trails.indexOf(t),t.name,marker(t)+' · '+miles(t.length)+' mi · '+fmt(t.drop*3.28)+' ft drop')).join('')
 }
 draw=()=>{
  const lines=all.map(t=>({pts:t.points,trail:t,color:level&&t.level!==level?'#263c4c':levels[t.level]?.[1]||blue,width:2}))
  if(chosen)lines.push({pts:chosen.points,color:orange,width:5,trail:chosen})
  mapHits=strokeMap(el,lines,(c,xy)=>{
   if(chosen)for(const [p,s] of [[chosen.points[0],'Start'],[chosen.points.at(-1),'End']]){
    const a=xy(p);dot(c,a,'white');c.fillStyle='white';c.fillText(s,Math.max(3,Math.min(c.canvas.clientWidth-32,a[0]-12)),a[1]-10)
   }
  },z,pan)
  const t=chosen
  $('#chosen').innerHTML=t?'<h2>'+text(t.name)+'</h2><span class="sub">'+marker(t)+'</span>'+stats(['Distance',miles(t.length),'mi'],['Drop',fmt(t.drop*3.28084),'ft'],['Pitch',fmt(t.pitch),'°'])+'<canvas class="profile" id="height" aria-label="Elevation profile"></canvas><p>Trail average for '+clock(goal)+' · '+mph(t.length/goal)+' mph</p>':'<p>Tap a trail or choose one below. Drag the map to pan after zooming.</p>'
  if(t){
   const {c,w,h}=canvas($('#height')),alt=t.points.map(p=>p.alt),hi=Math.max(...alt),lo=Math.min(...alt)
   let prev
   t.points.forEach((p,i)=>{const a=[10+t.s[i]/t.length*(w-20),13+(hi-p.alt)/Math.max(1,hi-lo)*(h-26)];if(prev)line(c,prev,a,mint,3);prev=a})
  }
  list()
 }
 let origin
 el.onpointerdown=e=>{origin=[e.clientX,e.clientY,...pan];el.setPointerCapture(e.pointerId)}
 el.onpointermove=e=>{if(!origin||z===1)return;pan=[Math.max(-el.clientWidth*z/2,Math.min(el.clientWidth*z/2,origin[2]+e.clientX-origin[0])),Math.max(-el.clientHeight*z/2,Math.min(el.clientHeight*z/2,origin[3]+e.clientY-origin[1]))];draw()}
 el.onpointercancel=()=>origin=null
 el.onpointerup=e=>{
  const drag=origin&&Math.hypot(e.clientX-origin[0],e.clientY-origin[1])>8;origin=null
  if(drag)return
  const box=el.getBoundingClientRect(),x=e.clientX-box.left,y=e.clientY-box.top
  let near=16;chosen=null
  for(const {a,b,trail} of mapHits){
   if(level&&level!==trail.level)continue
   const dx=b[0]-a[0],dy=b[1]-a[1],u=x-a[0],v=y-a[1],k=Math.min(1,Math.max(0,(u*dx+v*dy)/Math.max(.001,dx*dx+dy*dy)))
   const d=Math.hypot(u-k*dx,v-k*dy)
   if(d<near){near=d;chosen=trail}
  }
  draw()
 }
 draw()
}
function historyView(){
 const years=[...new Set(runs.map(season))].sort((a,b)=>b-a)
 if(!years.includes(+year))year=years[0]
 const days=runs.filter(r=>season(r)===+year).map(dayOf),all=days.flatMap(d=>d.records)
 const ids=new Set(all.map(r=>r.trailID)),mapped=trails.filter(t=>ids.has(t.id))
 if(!ids.has(filter))filter=''
 const shown=days.filter(d=>!filter||d.records.some(r=>r.trailID===filter))
 const entries=all.filter(r=>!filter||r.trailID===filter).sort((a,b)=>b.started-a.started),reports=entries.map(review)
 const byRun=new Map(entries.map((r,i)=>[r,reports[i].score]))
 const rated=reports.filter(r=>r.score!=null),scores=rated.map(r=>r.score),sym=reports.map(r=>r.symmetry).filter(Number.isFinite)
 show('<div class="eyebrow">July to June · Eastern time</div><h1>Your season</h1>'+
 (runs.length?'<div class="row"><select id="year" aria-label="Season">'+years.map(y=>opt(y,y+'–'+(y+1),y===+year)).join('')+'</select><select id="filter" aria-label="Trail">'+opt('','All trails',!filter)+mapped.map(t=>opt(t.id,mapped.some(x=>x.name===t.name&&x.id!==t.id)?t.name+' · '+t.resort:t.name,t.id===filter)).join('')+'</select></div>'+
 '<section class="card"><h2>Season bests</h2><small>'+entries.length+(entries.length===1?' run':' runs')+' · Lift rides excluded</small>'+stats(['Rhythm',scores.length?Math.max(...scores):'—','/100'],['Symmetry',sym.length?Math.max(...sym):'—','%'],['Longest',miles(Math.max(0,...reports.filter(q=>q.eligible).map(q=>q.meters))),'mi'])+
 (rated.length>1?'<canvas class="profile" id="trend" aria-label="Rhythm over time"></canvas><small>'+fmt(scores.at(-1))+' → '+fmt(scores[0])+' rhythm points from first to latest scored run</small>':'<small>Two scored runs unlock your rhythm trend.</small>')+'</section>'+
 '<div class="list">'+shown.map(day=>dayRow(day,byRun)).join('')+'</div>'+button('backup','Save a private backup'):'<section class="card"><h2>Start with one descent</h2><p>Import a saved run to track timing, symmetry and distance here. Sample runs stay separate.</p></section>')+
 button('import','Import a run or backup','primary')+button('scan','Scan watch replay')+'<small>Stored only in this browser or Home Screen app. Back up before clearing data, removing the app or switching browsers.</small>','season')
 if($('#year'))$('#year').onchange=e=>{year=+e.target.value;filter='';historyView()}
 if($('#filter'))$('#filter').onchange=e=>{filter=e.target.value;historyView()}
 if($('#trend')){draw=()=>{const {c,w,h}=canvas($('#trend'));let prev
 scores.slice().reverse().forEach((s,i)=>{const a=[10+(w-20)*i/(scores.length-1),10+(h-20)*(100-s)/100];if(prev)line(c,prev,a,mint,2);dot(c,a,mint,4);prev=a})};draw()}
}
function popup(html){
 dialog.innerHTML='<div class="stack"><div class="row"><h2>ArcLine</h2>'+button('close','×','circle')+'</div>'+html+'</div>'
 if(!dialog.open)dialog.showModal()
}
function syncHelp(){
 popup('<h3>My run is missing</h3><p>1. Leave ArcLine recording on your Garmin if your ski day is still in progress. Open Garmin Connect on your phone; turn on Bluetooth and reconnect to internet.</p><p>2. Reopen Replay. Tap View live run if shown, or check Season after saving the day.</p><p>3. If it still does not appear, keep the original Garmin activity. Open the activity on <a href="https://connect.garmin.com/modern/activities" target="_blank" rel="noopener">Garmin Connect’s website</a>, use the gear menu and Export Original. Save the ZIP or FIT to Files (use a computer if necessary).</p><p>4. Open Season, then Import a run or backup. If ArcLine on the watch will not open, use the watch’s built-in Ski activity and export it afterwards.</p><p>Do not uninstall either app or clear app data. Use your original private setup code only if you have not paired yet.</p>'+button('close','Done','primary'))
}
function guide(){
 const title='<h3>Scan a saved run</h3><p>Press the top watch button to save. If “Tap to scan GPS + HR” appears, tap it before starting a new recording. For a longer day, import the Garmin activity below. Keep the codes private. Scan them here until the run opens.</p>'+button('scan','Scan watch replay','primary')
 popup('<h3>Automatic sync</h3><p>One-time private setup. When your watch and phone have internet, open View live run during a lift ride for the latest completed descent and a next-run cue. The watch keeps recording.</p>'+button('syncPair','Set up private sync')+title+'<h3>Add to your iPhone</h3><p>Open this page in Safari. Choose Share → Add to Home Screen → Open as Web App. Open it once while online before leaving for the mountain.</p><h3>Import without a scan</h3><ol><li>Tap Start once on the watch. Keep recording through lift rides. Press the top button to save when you finish, then sync with Garmin Connect.</li><li>In Safari open the activity on <a href="https://connect.garmin.com/modern/activities" target="_blank" rel="noopener">Garmin Connect</a>. Use the gear menu and Export Original or Export to GPX. Request the desktop website if needed.</li><li>Open this app and choose Import. Select the downloaded ZIP, FIT, GPX, TCX or ArcLine backup in Files.</li></ol><p>Original FIT preserves the most sensor data. GPS estimates path change, not ski-edge angle. This web app has no direct Bluetooth connection. Automatic sync needs internet and an explicitly paired watch.</p><h3>Privacy</h3><p>Files and camera frames are processed here. When private automatic sync is enabled, the watch transmits encrypted GPS and heart-rate packets through Garmin Connect to a private Cloudflare relay. The encryption key is provisioned locally during setup; the relay does not receive it. The relay is a temporary inbox, not a backup; packets are removed after durable phone save or expire after 48 hours. Files and photos are not uploaded by the Replay app. GitHub Pages serves the app files. A replay photo stays on this device and is excluded from backups. Use Season to save a private backup. It contains unencrypted location and pulse data.</p>'+button('syncHelp','My run is missing')+button('update','Check for updates'))
}
function database(){
 return new Promise((resolve,reject)=>{
  const op=indexedDB.open('arcline-ski-v1',1)
  op.onupgradeneeded=()=>op.result.createObjectStore('runs',{keyPath:'id'})
  op.onsuccess=()=>resolve(op.result);op.onerror=()=>reject(op.error)
 })
}
async function save(batch,quiet=false){
 if(!db)throw Error('Device storage unavailable. Open in Safari with storage enabled.')
 for(const r of batch){
  if(!trailOf(r))r.trailID=match(trails,r.data)?.id||null
  if(!r.goal)r.goal=goal
 }
 // Read and write together so an older open tab cannot undo a repaired run.
 const changed=await new Promise((resolve,reject)=>{
  const tx=db.transaction('runs','readwrite')
  const store=tx.objectStore('runs'),request=store.getAll()
  let plan
  tx.oncomplete=()=>resolve(plan)
  tx.onabort=()=>reject(Error('Storage full or unavailable. Keep your original file.'))
  request.onsuccess=()=>{
   plan=restoreRuns(request.result,batch)
   for(const id of plan.remove)store.delete(id)
   for(const run of plan.writes)store.put(run)
  }
 })
 runs=await readRuns()
 if(quiet)return changed
 openRun(runs.find(x=>x.id===changed.first)||runs[0])
 const {added,repaired,conflicts}=changed
 const summary=[]
 if(added)summary.push('Saved on this device · '+added+' new recording'+(added>1?'s':''))
 if(repaired)summary.push('Recovered '+repaired+' partial run'+(repaired>1?'s':''))
 if(conflicts)summary.push('Conflicting data skipped. Keep the original file.')
 notice(summary.join(' · ')||'Already saved. No duplicate added.')
}
function readRuns(){
 return new Promise((resolve,reject)=>{
  const op=db.transaction('runs').objectStore('runs').getAll()
  op.onsuccess=()=>resolve(op.result.sort((a,b)=>b.started-a.started));op.onerror=()=>reject(op.error)
 })
}
$('#file').onchange=async e=>{
 const files=Array.from(e.target.files);e.target.value='';if(!files.length)return
 pendingImports++
 try{
  notice('Reading files on this device…')
  const batch=[]
  if(files.reduce((a,b)=>a+b.size,0)>64*1024*1024)throw Error('Select up to 64 MB at a time.')
  for(const file of files){
   const imported=await parseFile(file.name,await file.arrayBuffer())
   for(const r of imported){if(!/\.json$/i.test(file.name))r.goal=goal;batch.push(r)}
  }
  await save(batch)
 }catch(e){notice('Could not import. Choose one recorded activity with timed GPS or a valid ArcLine backup. '+String(e.message).slice(0,105))}
 finally{pendingImports--;finishUpdate()}
}
function backup(){
 const blob=new Blob([JSON.stringify({format:'ArcLineWeb/1',runs})],{type:'application/json'})
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='ArcLine-Web-'+new Date().toISOString().slice(0,10)+'.json'
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
let scanSession=0
async function scan(){
 const id=++scanSession
 popup('<h3>Scan watch replay</h3><p>After saving, tap “Tap to scan GPS + HR” on the watch before starting another run or closing ArcLine. Hold the watch in the center until all codes arrive. Keep them private. If the watch has no scan option, use a Garmin export.</p><video autoplay muted playsinline></video><div id="read" role="status">Opening camera…</div>'+button('import','Import a file instead'))
 let stream,timer
 stopCamera=()=>{scanSession++;clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop())}
 try{
  stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false})
  if(id!==scanSession){stream.getTracks().forEach(t=>t.stop());return}
  const v=$('video'),status=$('#read'),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true}),frames=new Frames()
  v.srcObject=stream;await v.play();status.textContent='Waiting for ArcLine codes…'
  canvas.width=canvas.height=600
  async function tick(){
   if(id!==scanSession)return
   if(v.readyState>=2){
    const d=Math.min(v.videoWidth,v.videoHeight)
    ctx.drawImage(v,(v.videoWidth-d)/2,(v.videoHeight-d)/2,d,d,0,0,600,600)
    const qr=readQR(ctx.getImageData(0,0,600,600).data,600,600,{inversionAttempts:'dontInvert'})
    if(qr)try{
     const result=frames.add(qr.binaryData)
     if(result)status.textContent=result.received+' / '+result.count+' frames received'
     if(result?.run){
      pendingImports++
      try{result.run.goal=goal;dialog.close();await save([result.run])}
      finally{pendingImports--;finishUpdate()}
      return
     }
    }catch(err){dialog.close();notice('Scan incomplete. Keep the original and import its FIT file.');return}
   }
   timer=setTimeout(tick,70)
  }
  tick()
 }catch(e){stopCamera();if($('#read'))$('#read').textContent='Camera unavailable. Allow camera access or import a file instead.'}
}
dialog.onclose=()=>{stopCamera?.();stopCamera=null;finishUpdate()}
document.onvisibilitychange=()=>{if(document.hidden){pause();if(stopCamera)dialog.close()}}
window.onresize=()=>draw()
const actions={
 home,trails:browse,season:historyView,history:historyView,syncPair:privatePairDialog,syncPairSave:privateSavePair,syncLive:liveSyncView,syncHelp,guide,close:()=>dialog.close(),backup,scan,play,
 import:()=>{dialog.close();$('#file').click()},
 sample:()=>openRun({...sample(trails.find(t=>t.resort==='Bear Creek'&&t.name==='Broadway')),goal}),
 closeSample:home,prev:()=>selectTurn(selected-1),next:()=>selectTurn(selected+1),
 rate:()=>{playbackSpeed=playbackSpeed>=(report.sections?.length?64:16)?1:playbackSpeed*2;$('#rate').textContent=playbackSpeed+'×'},
 best:()=>replayClip(report.best,'Steadiest'),steady:()=>replayClip(report.pair.steady,'Longer'),quick:()=>replayClip(report.pair.quick,'Quicker'),
 full:()=>{pause();head=0;resetClip();paint()},
 in:()=>{z=Math.min(16,z*1.7);draw()},out:()=>{z=Math.max(1,z/1.7);pan=pan.map(a=>a/1.7);if(z===1)pan=[0,0];draw()},fit:()=>{z=1;pan=[0,0];draw()},
 pick:i=>{chosen=trails[i];pan=[0,0];z=1;draw();window.scrollTo(0,0)},run:i=>openRun(runs[i]),
 update:async()=>{dialog.close();try{
  const reg=await navigator.serviceWorker.getRegistration()
  if(!reg?.waiting)await reg.update()
  notice(reg.waiting?'Update ready. Tap Reload ArcLine above.':reg.installing?'Downloading the update…':'You have the current release.')
 }catch{notice('Could not check for updates. Reconnect and try again.')}},
 refresh:()=>navigator.serviceWorker.getRegistration().then(r=>r.waiting?.postMessage('activate'))
}
document.addEventListener('click',e=>{const key=e.target.closest('[data-action]')?.dataset.action;if(key){const [a,i]=key.split(':');actions[a]?.(+i)}})
async function boot(){
 if('serviceWorker' in navigator){
  let controlled=!!navigator.serviceWorker.controller
  navigator.serviceWorker.oncontrollerchange=()=>{if(controlled){reloadPending=true;finishUpdate()}else controlled=true}
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>{
   const check=()=>{
    if(reg.waiting&&navigator.serviceWorker.controller){
     $('#updates').innerHTML=button('refresh','Update available · Reload ArcLine','wide')
     if($('#notice').textContent==='Downloading the update…')notice('')
    }
   }
   const watch=()=>{
    const worker=reg.installing
    if(worker)worker.onstatechange=()=>{
     if(worker.state==='redundant'&&!reg.waiting&&$('#notice').textContent==='Downloading the update…')notice('Update interrupted. Your saved version is still available.')
     check()
    }
    check()
   }
   reg.onupdatefound=watch;watch()
   navigator.serviceWorker.ready.then(()=>$('#status').textContent='Offline ready · Web 1.6.0')
   let checked=Date.now()
   const refresh=()=>{
    checked=Date.now()
    if(!reg.installing&&!reg.waiting)reg.update().catch(()=>{})
    check()
   }
   window.addEventListener('online',refresh)
   document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&Date.now()-checked>3600000)refresh()
   })
  }).catch(()=>$('#status').textContent='Offline cache unavailable')
 }
 try{
  const res=await fetch('./trails.json');trails=(await res.json()).map(prepare)
  try{db=await database();runs=await readRuns()}catch{db=null}
  home()
  if(db)await privateBoot();
  if(!db)notice('Local storage unavailable. Use Safari with storage enabled to save activities.')
 }catch{notice('Open ArcLine online once to load mountain data.');app.innerHTML=button('retry','Retry');actions.retry=()=>location.reload()}
}
boot()
