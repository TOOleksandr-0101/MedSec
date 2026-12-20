import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {service, readMemo} from './service.mjs';

const commitment = 'a'.repeat(64), txid = 'b'.repeat(64), path = '/anchors/'+txid;
const payload = JSON.stringify({commitment});
const note = (text='MEDSEC1:'+commitment) => ({
  pool:'ironwood', memo:Buffer.from(text).toString('hex').padEnd(1024,'0')
});

async function fixture(t, approval='one') {
  const dir = mkdtempSync(join(tmpdir(),'medsec-fixture-'));
  const token = randomBytes(32).toString('hex');
  const calls = [];
  const now = Math.floor(Date.now()/1000);
  const replies = {
    getblockchaininfo: {chain:'test',blocks:10,estimatedheight:10,bestblockhash:'tip'},
    getwalletinfo: {walletversion:1},
    getblockheader: ([hash]) => hash==='tip' ? {height:10,time:now} : replies.block,
    block: {hash:'mined',height:9,time:now-75,confirmations:2},
    gettransaction: {txid,confirmations:2,blockhash:'mined'},
    z_viewtransaction: {txid,outputs:[note()]},
    z_sendmany: 'opid-fixture',
    z_getoperationstatus: [{id:'opid-fixture',status:'success',result:{txid}}]
  };
  async function rpc(method,args) {
    calls.push(method);
    const reply = replies[method];
    return typeof reply==='function' ? reply(args) : reply;
  }
  let server,db;
  async function close() {
    if (server) await new Promise(resolve=>server.close(resolve));
    db?.close();
  }
  t.after(async()=>{await close(); rmSync(dir,{recursive:true});});
  async function restart(id) {
    await close();
    db = new DatabaseSync(join(dir,'fake.db'));
    server = service({db,rpc,token,address:'utest1fixture',approval:id});
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
  }
  await restart(approval);
  async function request(url,body,key=token) {
    const res = await fetch('http://127.0.0.1:'+server.address().port+url,{
      method:body===undefined?'GET':'POST', body, headers:key===null?{}:{'X-Service-Token':key}
    });
    assert.equal(res.headers.get('cache-control'),'no-store');
    return {code:res.status,data:await res.json()};
  }
  return {request,restart,replies,calls,post:()=>request('/anchors',payload),
    sends:()=>calls.filter(x=>x==='z_sendmany').length};
}

test('authentication precedes every endpoint and wallet call',async t=>{
  const {request,calls}=await fixture(t);
  for (const [url,body] of [['/health'],[path],['/anchors',payload]])
    for (const key of [null,'x'.repeat(64)])
      assert.equal((await request(url,body,key)).code,401);
  assert.deepEqual(calls,[]);
});

test('bad input and extra data never reach the wallet',async t=>{
  const {request,calls}=await fixture(t);
  for (const body of ['{','null','x'.repeat(257),...[commitment.slice(1),commitment.toUpperCase(),
    [commitment],null].map(commitment=>JSON.stringify({commitment})),JSON.stringify({commitment,extra:1})])
    assert.equal((await request('/anchors',body)).code,400);
  for (const id of [txid.slice(1),txid.toUpperCase(),txid+'0'])
    assert.equal((await request('/anchors/'+id)).code,404);
  assert.deepEqual(calls,[]);
});

test('wrong prefix, pool, length, padding or missing memo cannot match',()=>{
  for (const outputs of [[],[note('MEDSEC2:'+commitment)],[note('MEDSEC1:'+commitment.slice(1))],
    [note('MEDSEC1:'+commitment+'0')],[{...note(),pool:'transparent'}],
    [{...note(),memo:note().memo.slice(0,-2)}],[note(),note()]])
    assert.equal(readMemo(outputs),null);
});

test('unknown, pending and confirmed are distinct, with live memo independent of registration',async t=>{
  const {request,replies,post}=await fixture(t);
  assert.equal((await post()).code,202);
  const tx=replies.gettransaction;
  replies.gettransaction=()=>{throw Object.assign(Error(),{code:-5});};
  assert.equal((await request(path)).data.status,'not_found');
  replies.gettransaction={txid,confirmations:0};
  replies.z_viewtransaction.outputs=[];
  const pending=(await request(path)).data;
  assert.equal(pending.status,'pending');
  assert.equal(pending.blockHeight,null);
  replies.gettransaction=tx;
  assert.equal((await request(path)).data.commitment,null);
  replies.z_viewtransaction.outputs=[note('MEDSEC1:'+txid)];
  assert.equal((await request(path)).data.commitment,txid);
});

test('in-flight reservation blocks overlap and survives restart in read-only mode',async t=>{
  const {post,request,replies,restart,sends}=await fixture(t);
  const entered=Promise.withResolvers(), release=Promise.withResolvers();
  replies.z_sendmany=()=>{entered.resolve(); return release.promise;};
  const first=post();
  await Promise.race([entered.promise,first.then(()=>assert.fail('send skipped'))]);
  try { assert.equal((await post()).code,503); }
  finally { release.resolve('opid-fixture'); }
  assert.equal((await first).data.txid,txid);
  await restart();
  assert.equal((await post()).data.txid,txid);
  const {data}=await request(path);
  assert.equal(data.status,'confirmed');
  assert.equal(data.confirmations,2);
  assert.equal(data.commitment,commitment);
  assert.equal(sends(),1);
});

for (const stage of ['z_sendmany','z_getoperationstatus']) {
  test('ambiguous timeout during '+stage+' never resends',async t=>{
    const {post,replies,restart,sends}=await fixture(t);
    const original=replies[stage];
    replies[stage]=()=>{throw Error('private timeout detail');};
    assert.equal((await post()).code,503);
    replies[stage]=original;
    await restart('two');
    for (const result of await Promise.all([post(),post()])) {
      if (stage==='z_sendmany') assert.equal(result.code,503);
      else assert.equal(result.data.txid,txid);
    }
    assert.equal(sends(),1);
  });
}

test('read-only startup rejects new registrations',async t=>{
  const {post,sends}=await fixture(t,null);
  assert.equal((await post()).code,503);
  assert.equal(sends(),0);
});

test('failed job cannot persist a txid even if the response includes one',async t=>{
  const {post,replies,restart,sends}=await fixture(t);
  replies.z_getoperationstatus[0].status='failed';
  assert.equal((await post()).code,503);
  await restart('two');
  assert.equal((await post()).code,503);
  assert.equal(sends(),1);
});

test('wallet failures are redacted and wrong chain blocks submission',async t=>{
  const {request,replies,post,sends}=await fixture(t);
  replies.gettransaction=()=>{throw Error('private fixture detail');};
  assert.deepEqual(await request(path),{code:503,data:{mode:'zcash-testnet',network:'testnet',
    error:{code:'WALLET_UNAVAILABLE',message:'WALLET_UNAVAILABLE'}}});
  replies.getblockchaininfo.chain='main';
  assert.equal((await post()).code,503);
  assert.equal(sends(),0);
});

for (const [name,key,patch] of [
  ['simulation','getblockchaininfo',{mode:'simulation'}],
  ['wrong network','z_viewtransaction',{network:'mainnet'}],
  ['wrong txid','gettransaction',{txid:commitment}],
  ['missing hash','block',{hash:undefined}],
  ['fractional confirmations','block',{confirmations:1.5}],
  ['impossible height','block',{height:11}],
  ['missing time','block',{time:null}]
]) test('reject '+name+' as evidence',async t=>{
  const {request,replies}=await fixture(t);
  Object.assign(replies[key],patch);
  if (name==='missing hash') delete replies.gettransaction.blockhash;
  assert.equal((await request(path)).code,503);
});

test('a simulated operation result cannot be cached as submitted',async t=>{
  const {post,replies,restart,sends}=await fixture(t);
  replies.z_getoperationstatus[0].result.mode='simulation';
  assert.equal((await post()).code,503);
  await restart('two');
  assert.equal((await post()).code,503);
  assert.equal(sends(),1);
});
