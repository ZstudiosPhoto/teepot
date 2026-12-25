(()=>{
// Teepot money engine. Pure function: round in, payouts out. No Google, no network, no page.
// rules default to SGF's; every one can be changed per group.
const SGF={closiesPct:25,skinsPct:45,lowNetSecondShare:1/3,skinStrokeCap:1,unclaimedClosies:'share',tie:'cardoff'};
// Budget from entries. Overridable: a round may carry its own setup.
function budget(full,closieOnly,fee,cFee,par3s,rules=SGF){
  const fp=full*fee,pot=fp+closieOnly*cFee,closies=Math.round(fp*rules.closiesPct/100)+closieOnly*cFee,skins=Math.round(fp*rules.skinsPct/100);
  const low=pot-closies-skins,second=Math.round(low*rules.lowNetSecondShare);
  return{pot,closies,skins,second};
}
const strokes=(h,si)=>h>0?Math.floor(h/18)+(h%18>=si?1:0):0;
// players:[{id,hcp,games:'all'|'closies'|'none',wd,noShow}], scores:{id:[18 or null]}, closies:{holeNo:id}
function settle({par,si,players,scores,closies,money},rules=SGF){
  const P=players.filter(p=>!p.noShow),out={};P.forEach(p=>out[p.id]={skins:[],closies:[],lowNet:0,place:0,total:0});
  const F=P.filter(p=>p.games==='all'),s=(p,k)=>scores[p.id]?.[k]??null,on=F.filter(p=>scores[p.id]?.some(v=>v!=null));
  const holes=[...Array(18).keys()],H=holes.map(()=>({s:'wait',c:0}));
  holes.forEach(k=>{const f=on.filter(p=>!p.wd||s(p,k)!=null);H[k].c=f.filter(p=>s(p,k)!=null).length;if(f.length<2||f.some(p=>s(p,k)==null))return;
    const n=f.map(p=>[p,s(p,k)-Math.min(rules.skinStrokeCap,strokes(p.hcp,si[k]))]),m=Math.min(...n.map(x=>x[1])),w=n.filter(x=>x[1]===m);
    H[k]={s:'tie'};if(w.length===1){H[k]={s:'win',id:w[0][0].id};out[w[0][0].id].skins.push(k+1)}});
  const won=F.reduce((a,p)=>a+out[p.id].skins.length,0),skin=won?Math.round(money.skins/won):0;
  const p3=holes.filter(k=>par[k]===3),cw=p3.filter(k=>out[closies[k+1]]);cw.forEach(k=>out[closies[k+1]].closies.push(k+1));
  // While a par 3 is still being played, assume somebody will win it, so the amount doesn't jump around mid-round.
  const open=p3.filter(k=>!cw.includes(k)&&(!on.length||on.some(p=>!p.wd&&s(p,k)==null))).length,ways=rules.unclaimedClosies==='share'?cw.length+open:p3.length;
  const closie=ways?Math.round(money.closies/ways):0;
  const pool=money.pot-skin*won-closie*cw.length;
  const R=on.filter(p=>!p.wd).map(p=>{let d=0,h=0;holes.forEach(k=>{const v=s(p,k);if(v!=null){h++;d+=v-par[k]-strokes(p.hcp,si[k])}});return{p,d,h}});
  const hard=holes.slice().sort((a,b)=>si[a]-si[b]);
  R.sort((a,b)=>a.d-b.d||b.h-a.h||hard.reduce((r,k)=>r||(s(a.p,k)??999)-(s(b.p,k)??999),0));
  if(R.length&&pool>0){const second=R.length<2?0:pool>money.second&&money.second>0?money.second:Math.round(pool*rules.lowNetSecondShare);
    out[R[0].p.id].lowNet=pool-second;out[R[0].p.id].place=1;if(R[1]){out[R[1].p.id].lowNet=second;out[R[1].p.id].place=2}}
  Object.values(out).forEach(o=>o.total=o.skins.length*skin+o.closies.length*closie+o.lowNet);
  return{players:out,skin,closie,pool,holes:H,skinsWon:won,closiesWon:cw.length,closiesMissed:p3.length-cw.length-open,tied:R.length>1&&(R[0].d===R[1].d||R[2]?.d===R[1].d)};
}
// Low Gross: separate side pot, one buy-in each, winner takes all. Ties go to the lowest gross on the #1 handicap hole, then #2...
// Someone who left early stays in the pot but can't win. Two identical cards split it.
function lowGross({par,si,players,scores,fee}){
  const hard=[...Array(18).keys()].sort((a,b)=>si[a]-si[b]),s=(p,k)=>scores[p.id]?.[k]??null;
  const off=(a,b)=>{for(const k of hard){const d=(s(a,k)??999)-(s(b,k)??999);if(d)return{d,hole:k+1}}return{d:0,hole:null}};
  const rows=players.map(p=>{let d=0,h=0,t=0;for(let k=0;k<18;k++){const v=s(p,k);if(v!=null){h++;t+=v;d+=v-par[k]}}return{id:p.id,p,d,h,gross:t,wd:!!p.wd}})
    .sort((a,b)=>a.wd-b.wd||(!a.h)-(!b.h)||a.d-b.d||b.h-a.h||off(a.p,b.p).d);
  const run=rows.filter(r=>r.h&&!r.wd),top=run[0],same=r=>r.h===top.h&&r.d===top.d,w=top?run.filter(r=>same(r)&&off(top.p,r.p).d===0):[];
  const next=top&&run.find(r=>same(r)&&!w.includes(r)),pot=Math.round(players.length*fee*100)/100;
  return{rows:rows.map(({p,...r})=>r),winners:w.map(r=>r.id),pot,each:w.length?Math.floor(pot/w.length*100)/100:0,tieHole:next?off(top.p,next.p).hole:null,final:rows.length>0&&rows.every(r=>r.wd||r.h===18)};
}
// Fewest payments: exact matches first, then the biggest debtor pays the biggest winner.
function payments(bal){
  const c=v=>Math.round(v*100)/100,cr=[],dr=[],out=[];Object.entries(bal).forEach(([id,v])=>{v=c(v);if(v>0)cr.push({id,v});else if(v<0)dr.push({id,v:-v})});
  const pay=(d,w,a)=>{out.push({from:d.id,to:w.id,amt:a});d.v=c(d.v-a);w.v=c(w.v-a)};
  dr.forEach(d=>{const w=cr.find(w=>w.v>0&&w.v===d.v);if(w)pay(d,w,d.v)});
  const D=dr.filter(x=>x.v>0).sort((a,b)=>b.v-a.v),W=cr.filter(x=>x.v>0).sort((a,b)=>b.v-a.v);
  for(let i=0,j=0;i<D.length&&j<W.length;){pay(D[i],W[j],Math.min(D[i].v,W[j].v));if(!D[i].v)i++;if(!W[j].v)j++}
  return out;
}
// Dots: a game inside one foursome. Four in = teams (partners change every 6 holes, or a captain picks each hole). Two or three = net skins.
// Winning Low and Total = 2 dots, one of them with the other tied = 1. A push carries a dot. Net, 18 strokes at most.
// Personal dots are gross: birdie (automatic), closie, sandy and pwap with par or better.
function dots({ids,hcp,par,si,scores,junk={},order,format='rotate',value=1,captain,picks={},start=1}){
  const n=ids.length,mode=n===4?'teams':n>1?'skins':'off',R={mode,format,value,start,ids,holes:[],bal:{},team:{},own:{},through:0,carry:0};
  ids.forEach(i=>R.bal[i]=R.team[i]=R.own[i]=0);if(mode==='off')return{...R,final:false,pay:[]};
  const o=order&&order.length===n&&ids.every(i=>order.includes(i))?order:ids,cap=mode==='teams'&&format==='captain',c0=Math.max(0,ids.indexOf(captain));
  const pairs=cap||n<4?null:[[1,2,3],[2,1,3],[3,1,2]].map(([a,b,c])=>[[o[0],o[a]],[o[b],o[c]]]);R.pairs=pairs;
  const cmp=(a,b)=>a<b?0:b<a?1:-1;let carry=0,stall=false;
  for(let pos=0;pos<18;pos++){
    const k=(start-1+pos)%18,h=k+1,g={},net={},row={hole:h,gross:g,net,own:[],carryIn:carry,type:'wait'};R.holes.push(row);
    ids.forEach(i=>{const v=scores[i]?.[k]??null;g[i]=v;if(v!=null)net[i]=v-strokes(Math.min(hcp[i]||0,18),si[k])});
    if(pairs)row.teams=pairs[Math.floor(pos/6)];
    if(cap){const c=row.captain=ids[(c0+pos)%4],p=picks[h];if(p==='pig'){row.pig=true;row.teams=[[c],ids.filter(i=>i!==c)]}else if(ids.includes(p)&&p!==c){row.partner=p;row.teams=[[c,p],ids.filter(i=>i!==c&&i!==p)]}}
    ids.forEach(i=>{if(g[i]==null)return;const j=junk[h]?.[i]||{},d=g[i]-par[k];
      [d<0&&'birdie',d<=0&&par[k]===3&&j.closie&&'closie',d<=0&&j.sandy&&'sandy',d<=0&&j.pwap&&'pwap'].filter(Boolean).forEach(t=>{row.own.push({id:i,t});R.own[i]++;ids.forEach(x=>R.bal[x]+=x===i?(n-1)*value:-value)})});
    // The team side waits for every score, and so does every later hole, because the carry isn't known yet.
    if(stall||ids.some(i=>g[i]==null)||cap&&!row.teams){stall=true;continue}
    R.through=pos+1;let W=null,L,pts=1;
    if(mode==='teams'){const[A,B]=row.teams,low=t=>Math.min(...t.map(i=>net[i])),tot=t=>t.reduce((a,i)=>a+net[i],0);row.low=[low(A),low(B)];const l=cmp(...row.low);let w=l;
      if(row.pig)pts=2;else{row.total=[tot(A),tot(B)];const t=cmp(...row.total);w=l<0?t:t<0||t===l?l:-1;pts=l===t?2:1}
      if(w>=0){W=row.teams[w];L=row.teams[1-w]}}
    else{const m=Math.min(...ids.map(i=>net[i])),b=ids.filter(i=>net[i]===m);if(b.length===1){W=b;L=ids.filter(i=>i!==b[0])}}
    if(W){const pot=carry+pts;Object.assign(row,{type:'win',win:W,pot,pts});W.forEach(i=>{R.team[i]+=row.pig?pot*L.length:pot;R.bal[i]+=pot*L.length*value});L.forEach(i=>R.bal[i]-=pot*W.length*value);carry=0}
    else{carry++;Object.assign(row,{type:'push',carry})}
  }
  ids.forEach(i=>R.bal[i]=Math.round(R.bal[i]*100)/100);
  return{...R,carry,final:R.through===18,pay:payments(R.bal)};
}
if(typeof module!=='undefined')module.exports={settle,budget,strokes,lowGross,dots,payments,SGF};
else window.Teepot={settle,budget,strokes,lowGross,dots,payments,SGF};
})();
