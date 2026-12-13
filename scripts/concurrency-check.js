// Concurrency probe: plan limits and unique constraints under simultaneous requests, plus read latency.
// Needs the app running with the starter Free plan as default. Usage: node scripts/concurrency-check.js
const BASE='http://localhost:3100/api/v1';
(async()=>{
  const email=`load${Date.now()}@example.test`;
  const r=await fetch(`${BASE}/auth/register`,{method:'POST',headers:{origin:'http://localhost:3100','content-type':'application/json'},body:JSON.stringify({name:'Load',email,password:'Correct-Horse-42'})});
  const cookie=r.headers.get('set-cookie').split(';')[0];
  const h={cookie,origin:'http://localhost:3100','content-type':'application/json'};
  // 12 parallel list creations on a plan that allows 3
  const made=await Promise.all(Array.from({length:12},(_,i)=>fetch(`${BASE}/keywords/lists`,{method:'POST',headers:h,body:JSON.stringify({name:`L${i}`})}).then(x=>x.status)));
  console.log('parallel list creates (plan allows 3):', made.filter(s=>s===201).length,'created;', made.filter(s=>s===429).length,'refused');
  // 15 parallel new searches on a plan that allows 10/day
  const s=await Promise.all(Array.from({length:15},(_,i)=>fetch(`${BASE}/keywords/ideas/dataset?q=${encodeURIComponent('load seed '+i)}&country=US`,{headers:h}).then(x=>x.status)));
  console.log('parallel searches (plan allows 10/day):', s.filter(x=>x===200).length,'served;', s.filter(x=>x===429).length,'refused');
  const dupe=`dupe${Date.now()}@example.test`;
  const regs=await Promise.all(Array.from({length:6},()=>fetch(`${BASE}/auth/register`,{method:'POST',headers:{origin:'http://localhost:3100','content-type':'application/json','x-forwarded-for':'10.9.'+Math.floor(Math.random()*250)+'.7'},body:JSON.stringify({name:'Dupe',email:dupe,password:'Correct-Horse-42'})}).then(x=>x.status)));
  console.log('6 parallel registrations of one email:', JSON.stringify(regs.sort()));
  const ex=await Promise.all(Array.from({length:9},()=>fetch(`${BASE}/keywords/exports`,{method:'POST',headers:h,body:JSON.stringify({format:'csv',source:{type:'ideas',q:'load seed 1',country:'US'}})}).then(x=>x.status)));
  console.log('9 parallel exports (plan allows 5/day):', ex.filter(x=>x===202).length,'accepted;', ex.filter(x=>x===429).length,'refused');
  const t=[]; const t0=Date.now();
  await Promise.all(Array.from({length:10},async()=>{ for(let i=0;i<20;i++){ const a=performance.now(); const x=await fetch(`${BASE}/keywords/lists`,{headers:h}); await x.text(); t.push(performance.now()-a); if(x.status!==200) console.log('status',x.status);} }));
  t.sort((a,b)=>a-b); console.log(`200 reads, 10 at a time: ${(200/((Date.now()-t0)/1000)).toFixed(0)} req/s, median ${t[100].toFixed(0)} ms, p95 ${t[190].toFixed(0)} ms`);
})();
