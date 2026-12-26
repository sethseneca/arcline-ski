import {Fit,unzipSync} from './codecs.mjs'
const rad=Math.PI/180
const valid=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b
const check=(ok,s='Invalid file or incomplete GPS data.')=>{if(!ok)throw Error(s)}
export const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null
export const vector=(p,q)=>[(q.lon-p.lon)*111320*Math.cos(p.lat*rad),(q.lat-p.lat)*111320]
export const distance=(p,q)=>Math.hypot(...vector(p,q))
export const step=(p,q)=>q.t>p.t&&q.t-p.t<=3.5&&distance(p,q)<50*(q.t-p.t)
export function prepare(t){
 const points=t.path.map(([lon,lat,alt])=>({lon,lat,alt})),s=[0]
 for(let i=1;i<points.length;i++)s.push(s[i-1]+distance(points[i-1],points[i]))
 const length=s.at(-1),drop=points[0].alt-points.at(-1).alt
 return {...t,points,s,length,drop,pitch:Math.atan2(drop,length)/rad}
}
export function project(trail,p){
 let offset=Infinity,along=0
 for(let i=1;i<trail.points.length;i++){
  const a=trail.points[i-1],[x,y]=vector(a,trail.points[i]),[u,v]=vector(a,p)
  const f=Math.min(1,Math.max(0,(u*x+v*y)/Math.max(.001,x*x+y*y))),d=Math.hypot(u-x*f,v-y*f)
  if(d<offset){offset=d;along=trail.s[i-1]+f*(trail.s[i]-trail.s[i-1])}
 }
 return {offset,along}
}
export function match(trails,points){
 const sample=points.filter((p,i)=>i%Math.ceil(points.length/18)===0)
 const scores=[]
 for(const trail of trails){
  if(distance(trail.points[0],sample[0])>trail.length+100)continue
  const hits=sample.map(p=>project(trail,p)).filter(q=>q.offset<40)
  if(hits.length<sample.length*.75||hits.at(-1).along-hits[0].along<25)continue
  scores.push({trail,score:mean(hits.map(q=>q.offset))+50*(1-hits.length/sample.length)})
 }
 scores.sort((a,b)=>a.score-b.score)
 return scores.length>1&&scores[1].score-scores[0].score<4?null:scores[0]?.trail
}
export function pitch(t,p){
 if(!t)return null
 const {offset,along}=project(t,p)
 if(offset>40)return null
 let a=0,b=t.s.length-1
 while(a<b-1&&t.s[a+1]<=along-25)a++
 while(b>a+1&&t.s[b-1]>=along+25)b--
 return Math.atan2(t.points[a].alt-t.points[b].alt,t.s[b]-t.s[a])/rad
}
function rhythm(a){const avg=mean(a.map(t=>t.seconds));return Math.round(100*Math.max(0,1-mean(a.map(t=>Math.abs(t.seconds-avg)))/avg))}
export function review(run){
 const data=run.data.map(p=>({...p})),turns=[],timeline=skiTimeline(data)
 let meters=0,peak=0,block=[],breaks=0
 function finish(){
  const group=block;block=[]
  if(group.length<3)return
  let start=0,extreme=0,dir=0
  const h=group.map(x=>x.h)
  function emit(k){
   const a=group[start].i,b=group[k].i,angle=h[k]-h[start],seconds=data[b].t-data[a].t
   if(!valid(seconds,.85,18)||!valid(Math.abs(angle),25,200))return
   let steps=0
   for(let i=start;i<k;i++)if(Math.abs(h[i+1]-h[i])>4)steps++
   if(steps<2){
    let prev=0,reversals=0
    for(let i=Math.max(0,start-3);i<Math.min(h.length-1,k+3);i++){
     const d=h[i+1]-h[i]
     if(Math.abs(d)<=12)continue
     if(d*prev<0)reversals++
     prev=d
    }
    if(Math.abs(angle)<36||reversals<2||group.length<5)return
   }
   const length=data[b].meters-data[a].meters
   if(length<=4||length/seconds<=2.5)return
   const sparse=steps<2||b-a<2||seconds/(b-a)>1.6
   const pulse=mean(data.slice(a,b).map(x=>x.hr).filter(Number.isFinite))
   const index=turns.length
   for(let j=a;j<b;j++)data[j].turn=index
   turns.push({a,b,angle,seconds,sparse,length,pulse,radius:length/Math.abs(angle*rad),index})
  }
  for(let i=1;i<h.length;i++){
   if(!dir){if(Math.abs(h[i]-h[start])>=12){dir=Math.sign(h[i]-h[start]);extreme=i}}
   else if((h[i]-h[extreme])*dir>=0)extreme=i
   else if((h[extreme]-h[i])*dir>=13){emit(extreme);start=extreme;extreme=i;dir=-dir}
  }
  if(extreme>start)emit(extreme)
 }
 data.forEach((p,i)=>{
  const prev=data[i-1];p.meters=meters
  if(prev){
   if(!step(prev,p)){finish();p.gap=true;breaks++;return}
   if(p.phase!=='Skiing'){finish();return}
   const d=distance(prev,p)
   p.speed??=d/(p.t-prev.t)
   if(p.speed>=1)meters+=d
   p.meters=meters
   if(p.course==null&&d>3)p.course=Math.atan2(...vector(prev,p))/rad
  }
  if(p.phase!=='Skiing'){finish();return}
  if(valid(p.speed,0,50))peak=Math.max(peak,p.speed)
  if(p.course==null||!(p.speed>2.5)){finish();return}
  const old=block.at(-1)?.h??p.course,diff=Math.atan2(Math.sin((p.course-old)*rad),Math.cos((p.course-old)*rad))/rad
  if(Math.abs(diff)>95)finish()
  block.push({i,h:block.length?old+diff:p.course})
 })
 finish()
 const clear=turns.filter(x=>!x.sparse),avg=mean(clear.map(x=>x.seconds))
 const side=d=>clear.filter(x=>x.angle*d>0).map(x=>x.seconds)
 const left=side(-1),right=side(1),l=mean(left),r=mean(right)
 const eligible=complete(run)
 const symmetry=eligible&&left.length>=2&&right.length>=2?Math.round(100*Math.min(l,r)/Math.max(l,r)):null
 const score=eligible&&clear.length>=4?rhythm(clear):null
 const {best,pair}=score===null?{best:null,pair:null}:highlights(turns,data)
 const pulse=mean(data.map(p=>p.hr).filter(Number.isFinite))
 return {data,timeline,turns,clear,avg,score,symmetry,l,r,meters,peak,pulse,best,pair,breaks,eligible}
}
// Four alternating turns per clip. Rank by time, independently of speed and pulse.
function highlights(turns,data){
 let best=null,steady=null
 const clips=[]
 for(let i=3;i<turns.length;i++){
  const a=turns.slice(i-3,i+1)
  if(a.some((x,j)=>x.sparse||(j&&(x.a!==a[j-1].b||x.angle*a[j-1].angle>=0))))continue
  const grade=rhythm(a),duration=data[a[3].b].t-data[a[0].a].t
  const clip={start:i-3,end:i,grade,duration,tempo:duration/4,length:mean(a.map(t=>t.length))}
  if(!best||grade>best.grade||(grade===best.grade&&duration>best.duration))best=clip
  // The average sampling interval alone can hide a missing point in a long arc.
  if(a.some(t=>data.slice(t.a,t.b).some((p,j)=>data[t.a+j+1].t-p.t>1.6)))continue
  clips.push(clip)
  if(a.some(t=>Math.abs(t.seconds-clip.tempo)>.2*clip.tempo))continue
  if(!steady||duration>steady.duration||(duration===steady.duration&&grade>steady.grade))steady=clip
 }
 let quick=null
 if(steady)for(const c of clips){
  if(c.end>=steady.start&&c.start<=steady.end)continue
  if(steady.tempo-c.tempo<Math.max(.5,steady.tempo*.1))continue
  if(!quick||c.duration<quick.duration||(c.duration===quick.duration&&c.grade>quick.grade))quick=c
 }
 if(!quick)return {best,pair:null}
 for(const c of [steady,quick]){
  const group=turns.slice(c.start,c.end+1),points=data.slice(group[0].a,group[3].b)
  const pulse=points.map(p=>p.hr).filter(Number.isFinite)
  c.pulse=group.every(t=>t.pulse!=null)&&pulse.length*2>=points.length?mean(pulse):null
 }
 return {best,pair:{steady,quick}}
}
export function sample(t,cadence=6){
 const data=[]
 for(let i=0;i<=Math.floor(t.length/8);i++){
  const s=i*8,k=t.s.findIndex(n=>n>s),j=k<0?t.s.length-1:k
  const a=t.points[j-1],b=t.points[j],[x,y]=vector(a,b),len=Math.hypot(x,y)||1,q=(s-t.s[j-1])/len
  const phase=i*Math.PI/cadence,offset=10*Math.sin(phase)
  data.push({t:i,lat:a.lat+(b.lat-a.lat)*q-offset*x/len/111320,lon:a.lon+(b.lon-a.lon)*q+offset*y/len/84500,
   alt:a.alt+(b.alt-a.alt)*q,speed:8+1.5*Math.abs(Math.cos(phase)),course:(360+(Math.atan2(x,y)+Math.atan(10*Math.PI/(8*cadence)*Math.cos(phase)))/rad)%360,hr:126+Math.trunc(10*Math.sin(phase/4))})
 }
 return {id:'sample',sample:true,started:0,stopped:data.at(-1).t,trailID:t.id,data,goal:300}
}
export function complete(run){
 return !run.interrupted&&(run.expectedSamples==null||run.expectedSamples===run.data.length)
}
// A partial transfer can be missing the first packet, which changes its
// coordinate-based key. Require exact overlap of every saved measurement.
function includesTrack(full,part){
 if(full.started!==part.started||full.stopped<part.stopped||part.data.length>full.data.length)return false
 if(part.expectedSamples!=null&&part.expectedSamples!==full.data.length)return false
 let i=0
 return part.data.every(p=>{
  while(i<full.data.length&&full.data[i].t<p.t)i++
  const q=full.data[i]
  return q&&Object.keys(p).every(k=>p[k]===q[k])
 })
}
export function restoreRuns(saved,batch){
 const runs=new Map(saved.map(r=>[r.id,r])),groups=new Map(),writes=new Map(),remove=new Set()
 function group(r){
  if(!groups.has(r.started))groups.set(r.started,new Set())
  return groups.get(r.started)
 }
 saved.forEach(r=>group(r).add(r.id))
 let first=batch[0].id,repaired=0,added=0,conflicts=0
 for(const r of batch){
  const ids=group(r),prior=runs.get(r.id)
  const matches=Array.from(ids,id=>runs.get(id)).filter(x=>complete(r)?
    !complete(x)&&includesTrack(r,x):complete(x)&&includesTrack(x,r))
  if(matches.length===1&&(!prior||prior===matches[0])){
   const old=matches[0]
   if(!complete(r)){if(first===r.id)first=old.id;continue}
   if(first===old.id)first=r.id
   if(old.id!==r.id){
    runs.delete(old.id);ids.delete(old.id);writes.delete(old.id)
    remove.add(old.id)
   }
   const fixed={...r,goal:old.goal,trailID:old.trailID??r.trailID}
   runs.set(r.id,fixed);ids.add(r.id);writes.set(r.id,fixed)
   repaired++
  }else if(!prior){
   runs.set(r.id,r);ids.add(r.id);writes.set(r.id,r);added++
  }else if(!complete(prior)&&complete(r))conflicts++
 }
 return {first,added,repaired,conflicts,writes:[...writes.values()],remove:[...remove]}
}
export function normalize(x){
 check(Array.isArray(x.data)&&x.data.length>=2&&x.data.length<=86401,'Select a single run with at least two timed GPS points.')
 const data=[]
 for(const p of x.data){
  check(valid(p.t,946684800,4102444800)&&valid(p.lat,-90,90)&&valid(p.lon,-180,180))
  if(data.length&&p.t===data.at(-1).t)continue
  check(!data.length||p.t>data.at(-1).t,'Timestamps are out of order. Choose a single activity.')
  const q={t:p.t,lat:p.lat,lon:p.lon}
  if(p.paused===true)q.paused=true
  for(const [key,a,b] of [['speed',0,50],['course',0,360],['alt',-500,10000],['hr',25,250]])if(valid(p[key],a,b))q[key]=p[key]
  data.push(q)
 }
 const started=x.started??data[0].t,stopped=x.stopped??data.at(-1).t
 check(data.length>=2&&valid(started,946684800,data[0].t)&&valid(stopped,data.at(-1).t-1,started+86400)&&stopped>started)
 const id=[started,Math.round(data[0].lat*1e5),Math.round(data[0].lon*1e5)].join('-')
 return {id,data,started,stopped,goal:valid(x.goal,60,1800)?x.goal:300,trailID:typeof x.trailID==='string'?x.trailID.slice(0,100):null,interrupted:!!x.interrupted,expectedSamples:valid(x.expectedSamples,0,86401)?x.expectedSamples:null}
}
function xml(s){
 check(!/<!doctype|<!entity/i.test(s))
 const doc=new DOMParser().parseFromString(s,'application/xml')
 check(!doc.querySelector('parsererror'))
 const child=(p,key)=>p.getElementsByTagNameNS('*',key)[0]?.textContent.trim()
 const num=v=>v!=null&&v!==''?Number(v):undefined
 const data=[...doc.getElementsByTagNameNS('*','trkpt')].map(p=>({lat:num(p.getAttribute('lat')),lon:num(p.getAttribute('lon')),t:Date.parse(child(p,'time'))/1000,alt:num(child(p,'ele')),hr:num(child(p,'hr')),speed:num(child(p,'speed')),course:num(child(p,'course'))}))
 if(!data.length)for(const p of doc.getElementsByTagNameNS('*','Trackpoint')){
  const lat=num(child(p,'LatitudeDegrees')),lon=num(child(p,'LongitudeDegrees'))
  if(lat==null||lon==null)continue
  data.push({lat,lon,t:Date.parse(child(p,'Time'))/1000,alt:num(child(p,'AltitudeMeters')),speed:num(child(p,'Speed')),hr:num(child(p,'Value'))})
 }
 return normalize({data})
}
export async function parseFile(name,bytes){
 check(bytes.byteLength<=64*1024*1024,'Select a file under 64 MB.')
 if(/\.zip$/i.test(name)){
  let total=0
  const files=unzipSync(new Uint8Array(bytes),{filter:e=>{
   if(!/\.(fit|tcx|gpx)$/i.test(e.name)||e.name.includes('__MACOSX'))return false
   total+=e.originalSize;check(total<=24*1024*1024,'Choose the individual FIT file instead.')
   return true
  }})
  check(Object.keys(files).length===1,'Choose a ZIP with one activity, or unzip and select a single FIT file.')
  const [file,buf]=Object.entries(files)[0]
  return parseFile(file,buf.slice().buffer)
 }
 if(/\.fit$/i.test(name)){
  const fit=await new Fit({force:false,mode:'list'}).parseAsync(bytes)
  const data=(fit.records||[]).filter(p=>Number.isFinite(p.position_lat)&&Number.isFinite(p.position_long)).map(p=>({
   t:new Date(p.timestamp).getTime()/1000,lat:p.position_lat,lon:p.position_long,hr:p.heart_rate,alt:p.enhanced_altitude??p.altitude,speed:p.enhanced_speed??p.speed
  }))
  return [normalize({data})]
 }
 const s=new TextDecoder().decode(bytes)
 if(/^\s*</.test(s))return [xml(s)]
 const json=JSON.parse(s)
 check(['ArcLine/1','ArcLineWeb/1'].includes(json.format)&&Array.isArray(json.runs),'Choose an ArcLine backup or a Garmin activity file.')
 const result=json.runs.filter(r=>r.data?.length>=2).map(normalize)
 check(result.length,'This backup contains no recorded tracks.')
 return result
}

// Frames are grouped by start time, duration and sample count. Accept only complete runs.
export class Frames {
 packets=new Map()
 add(bytes){
  const d=new DataView(Uint8Array.from(bytes).buffer)
  if(d.byteLength<13||d.getUint16(0)!==0x414c||d.getUint8(2)!==49)return
  const started=d.getUint32(3),elapsed=d.getUint16(7),n=d.getUint16(9),idx=d.getUint16(11)
  const key=[started,elapsed,n].join('-'),count=Math.ceil(n/11)
  if(n<2||n>1800||idx>=count||d.byteLength!==13+17*Math.min(11,n-11*idx))return
  if(this.key&&this.key!==key)return
  this.key=key
  const data=[]
  for(let i=13;i<d.byteLength;i+=17){
   const hr=d.getUint8(i+16),course=d.getUint16(i+14),alt=d.getInt16(i+10),speed=d.getUint16(i+12)
   data.push({t:started+d.getUint16(i),lat:d.getInt32(i+2)/1e6,lon:d.getInt32(i+6)/1e6,
     alt:alt===-32768?null:alt/10,paused:speed===65534,speed:speed>=65534?null:speed/100,course:course===65535?null:course,hr:hr||null})
  }
  this.packets.set(idx,data)
  const received=this.packets.size
  if(received<count)return {received,count}
  const points=Array.from({length:count},(_,i)=>this.packets.get(i)).flat()
  const run=normalize({started,stopped:started+elapsed,data:points,expectedSamples:n})
  check(run.data.length===n)
  return {received,count,run}
 }
}

// Evaluate the replay once for both the moving marker and its turn readout.
// Positions between fixes are visual interpolation. Never bridge missing GPS.
export function cursor(q,r,elapsed,endOfClip=false){
 const pts=q.data,now=r.started+elapsed
 let lo=0,hi=pts.length
 while(lo<hi){const k=(hi+lo)>>1;if(pts[k].t<=now)lo=k+1;else hi=k}
 const i=lo-1,p=pts[i],next=pts[i+1]
 if(!p||now-p.t>=3.5||(next?.gap&&now-p.t>=1.5))return null
 const f=next&&!next.gap?(now-p.t)/(next.t-p.t):0
 const blend=k=>f?p[k]+f*(next[k]-p[k]):p[k]
 const marker={lat:blend('lat'),lon:blend('lon')}
 const meters=blend('meters')
 // The boundary fix closes one turn and also starts the next. Hold the
 // closing turn only when the player stops at a highlight endpoint.
 const closing=i>0&&now===p.t&&q.turns[pts[i-1].turn]?.b===i?q.turns[pts[i-1].turn]:null
 const turn=endOfClip&&closing?closing:q.turns[p.turn]??closing
 let pace=null
 if(q.eligible&&!q.breaks&&!q.timeline?.lift&&q.meters>=40&&r.goal>0){
  const active=blend('skiTime')??elapsed
  const fraction=Math.min(1,meters/q.meters),lead=fraction*r.goal-active
  const finish=active>=6&&meters>=30&&meters>active?active/fraction:null
  pace={fraction,lead,finish,remaining:Math.max(0,q.meters-meters)}
 }
 return {marker,p,turn,pace}
}

// A lift starts a new review window only. The original session stays in history.
function windows(d){
 const parts=[],lifts=[]
 let top,bottom,prev,climbing=false,rise=0,fall=0,detected=false
 function keep(a,b){
  if(b<=a||d[b].t-d[a].t<15||d[a].alt-d[b].alt<18||distance(d[a],d[b])<60)return
  parts.push([a,b])
 }
 for(let i=0;i<d.length;i++){
  const z=d[i].alt
  if(!Number.isFinite(z))continue
  if(prev!=null&&d[i].t-d[prev].t>6){
   rise=fall=0
   if(climbing)top=i
   else bottom=i
  }
  prev=i
  if(top==null)top=bottom=i
  if(climbing){
   if(z>=d[top].alt)top=i
   fall=d[top].alt-z>=5?fall+1:0
   if(fall>=3){if(top>bottom)lifts.push([bottom+1,top]);climbing=false;rise=0;bottom=i}
  }else{
   if(z>=d[top].alt&&!rise&&z-d[bottom].alt<10)top=i
   if(z<=d[bottom].alt)bottom=i
   rise=z-d[bottom].alt>=18?rise+1:0
   if(rise>=6&&z-d[bottom].alt>=25&&d[i].t-d[bottom].t>=20&&distance(d[bottom],d[i])>=50){
    keep(top,bottom)
    detected=climbing=true;fall=0;top=i
   }
  }
 }
 // A descent is live-reviewable only after the following climb confirms it ended.
 // Saved-day breakdown still includes the final descent at Stop.
 const confirmedParts=parts.slice()
 if(detected&&!climbing)keep(top,bottom)
 if(climbing&&top>bottom)lifts.push([bottom+1,top])
 return {parts,lifts,confirmedParts,climbing}
}
// Preview the completed descents from the in-progress, contiguous watch stream.
 // No derived run is saved or treated as a completed day. The latest open descent
 // is deliberately excluded until a following lift has been detected.
export function liveDescentReview(session,trails,cache=new Map()){
 const data=session?.data
 if(!Array.isArray(data)||data.length<2)return {count:0,latest:null,previous:null,onLift:false}
 const w=windows(data),parts=w.confirmedParts
 const summarize=(range,index)=>{
  const [a,b]=range,first=data[a],last=data[b]
  const k=[session.started,first.t,last.t,b-a+1].join(':')
  let item=cache.get(k)
  if(!item){
   const points=data.slice(a,b+1)
   const trail=match(trails,points)
   const q=review({started:first.t,stopped:last.t,data:points,expectedSamples:points.length})
   const reliable=q.breaks===0&&q.timeline.unknown===0
   const meanSpeed=reliable&&q.timeline.ski>0?q.meters/q.timeline.ski:null
   item={n:index+1,start:first.t,end:last.t,trailID:trail?.id??null,trailName:trail?.name??null,
    duration:last.t-first.t,turns:reliable?q.clear.length:null,rhythm:reliable?q.score:null,
    symmetry:reliable?q.symmetry:null,avgTurn:reliable?q.avg:null,meanSpeed,
    pulse:reliable?q.pulse:null,reliable}
   cache.set(k,item)
   if(cache.size>64)cache.delete(cache.keys().next().value)
  }
  return item
 }
 if(!parts.length)return {count:0,latest:null,previous:null,onLift:w.climbing}
 const latest=summarize(parts.at(-1),parts.length-1)
 let previous=null
 if(latest.trailID&&latest.reliable){
  for(let i=parts.length-2;i>=0;i--){
   const candidate=summarize(parts[i],i)
   if(candidate.trailID===latest.trailID&&candidate.reliable){previous=candidate;break}
  }
 }
 return {count:parts.length,latest,previous,onLift:w.climbing}
}
export function liftCoaching(latest,previous){
 if(!latest)return 'Keep recording. Your first review will appear after a descent and a detected lift ride.'
 if(!latest.reliable)return 'GPS gaps limit this review. Keep recording and compare a run with a clearer signal.'
 if(latest.rhythm==null||latest.turns<4)return 'Not enough clear turns for a rhythm comparison yet. Try another comfortable run.'
 if(latest.symmetry!=null&&latest.symmetry<90)return 'On similar terrain, aim for even turn timing in both directions rather than chasing speed.'
 if(previous?.rhythm!=null&&latest.rhythm<previous.rhythm-5)return 'Your turn timing was less even than the previous run on this trail. Try returning to a comfortable, steady cadence.'
 if(latest.avgTurn!=null)return 'On similar terrain, aim for a comfortable, consistent cadence around '+latest.avgTurn.toFixed(1)+' seconds per turn.'
 return 'Focus on smooth, consistent turns rather than speed.'
}
// Keep the original session as the only saved item. Derived runs share
// its ID, so comparisons must also identify the start of the descent.
export function breakdown(r,trails){
 const w=windows(r.data),hasLift=w.lifts.length>0
 const parts=complete(r)?w.parts.map(([a,b])=>{
  const data=r.data.slice(a,b+1)
  return {...r,started:data[0].t,stopped:data.at(-1).t,data,expectedSamples:null,trailID:match(trails,data)?.id||null}
 }):[]
 return {session:r,parts,hasLift,records:complete(r)?(hasLift?parts:[r]):[]}
}
// Jump targets use the original session clock. Include the preceding fix
// when drawing each section so the boundary segment stays connected.
export function replaySections(r){
 const {parts,lifts}=windows(r.data)
 if(!lifts.length)return []
 const starts=lifts.map(([a,b],i)=>({first:a===1?0:a,label:'Lift '+(i+1)}))
 const tops=new Set(lifts.map(([a,b])=>b))
 parts.forEach(([a,b],i)=>starts.push({first:tops.has(a)?a+1:a,label:'Descent '+(i+1),pass:i}))
 starts.sort((a,b)=>a.first-b.first)
 if(starts[0].first===1)starts[0].first=0
 if(starts[0].first>0)starts.unshift({first:0,label:'Start of day'})
 return starts.map((s,i)=>({...s,last:(starts[i+1]?.first??r.data.length)-1,offset:r.data[s.first].t-r.started}))
}
export function descents(r,trails){return breakdown(r,trails).parts}
export function comparisons(r,records){
 if(!complete(r)||!r.trailID)return []
 return records.filter(x=>complete(x)&&x.trailID===r.trailID&&(x.id!==r.id||x.started!==r.started))
  .sort((a,b)=>b.started-a.started)
}
function skiTimeline(d){
 const {lifts}=windows(d)
 const totals={ski:0,lift:0,paused:0,unknown:0,lifts}
 for(const [a,b] of lifts)for(let i=a;i<=b;i++)d[i].phase='Lift'
 for(let i=1;i<d.length;i++){
  const p=d[i],a=d[i-1],dt=p.t-a.t
  if(!step(a,p)){p.phase='GPS gap';totals.unknown+=Math.max(0,dt)}
  else if(p.paused||(p.phase!=='Lift'&&(p.speed??distance(a,p)/dt)<1)){p.phase='Stopped';totals.paused+=dt}
  else if(p.phase==='Lift')totals.lift+=dt
  else {p.phase='Skiing';totals.ski+=dt}
  p.skiTime=totals.ski
 }
 if(d.length){d[0].phase=d[1]?.phase||'Skiing';d[0].skiTime=0}
 return totals
}
