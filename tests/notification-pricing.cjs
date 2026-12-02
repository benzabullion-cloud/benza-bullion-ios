const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('supabase/functions/benza-price-alerts/index.ts','utf8');
const start=source.indexOf('async function fetchAllPrices()');
const end=source.indexOf('async function getPreferences',start);
assert(start>=0&&end>start);
const snippet=source.slice(start,end).replace(': Promise<Record<string, number>>','').replace(': Record<string, number>','');
const metals=['gold','silver','platinum','palladium','copper'];
const symbols=Object.fromEntries(metals.map(m=>[m,m]));
const quote=()=>({success:true,source:'live',stale_metals:[],prices:{gold:3600,silver:43,platinum:1300,palladium:890,copper:0.35},source_updated_at:Object.fromEntries(metals.map(m=>[m,new Date().toISOString()]))});
async function check(payload,status=200){
 const ctx={symbols,SUPABASE_URL:'https://example.invalid',AbortSignal,fetch:async(url)=>{
 assert.equal(url,'https://example.invalid/functions/v1/benza-market-prices');
 return {ok:status===200,status,json:async()=>payload};
 }};
 vm.createContext(ctx);
 vm.runInContext(snippet,ctx);
 return ctx.fetchAllPrices();
}
(async()=>{
 let q=quote();let r=await check(q);assert.equal(r.copper,0.35);assert.equal(r.gold,3600);
 q=quote();q.source='cache';assert.equal((await check(q)).silver,43);
 q=quote();q.source='mixed';q.stale_metals=['silver'];await assert.rejects(check(q));
 q=quote();delete q.prices.gold;await assert.rejects(check(q));
 q=quote();q.prices.copper=0;await assert.rejects(check(q));
 q=quote();q.source_updated_at.platinum='invalid';await assert.rejects(check(q));
 q=quote();q.source_updated_at.gold=new Date(Date.now()+120000).toISOString();await assert.rejects(check(q));
 await assert.rejects(check(quote(),503));
 console.log('Notification pricing regression passed: live/cache, units, incomplete/stale/invalid quotes and endpoint failures');
})().catch(e=>{console.error(e);process.exitCode=1;});
