import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {service,readMemo} from './service.mjs';

const c='a'.repeat(64), txid='b'.repeat(64);
const memo = value=>Buffer.from('MEDSEC1:'+value).toString('hex').padEnd(1024,'0');
const note = value=>({pool:'orchard',memo:memo(value)});
test('memo must be exact and unambiguous',()=>{
  assert.equal(readMemo([note(c)]),c);
  for(const value of [c+'x',c.toUpperCase(),c.slice(1)]) assert.equal(readMemo([note(value)]),null);
  assert.equal(readMemo([note(c),note(c)]),null);
});
test('authenticated HTTP, persistence and failure handling',async t=>{
  const dir=mkdtempSync(tmpdir()+'/medsec-');
  const token=randomBytes(32).toString('hex');
  let chain='main', sends=0, lost=false, confirmations=0, synced=true;
  async function rpc(method,args) {
    switch(method) {
      case 'getblockchaininfo': return {chain,blocks:10,estimatedheight:synced?10:11,bestblockhash:'tip'};
      case 'getwalletinfo': return {walletversion:1};
      case 'getblockheader': return {height:10,time:Math.floor(Date.now()/1000),hash:args[0],confirmations};
      case 'z_sendmany':
        sends++;
        if(lost) throw Error('lost');
        assert.equal(args[4],'FullPrivacy');
        assert.equal(args[1][0].memo,memo(c).slice(0,144));
        return 'opid-example';
      case 'z_getoperationstatus':return [{id:'opid-example',status:'success',result:{txid}}];
      case 'gettransaction':return {txid,confirmations,blockhash:'tip'};
      case 'z_viewtransaction':return {txid,outputs:[note('d'.repeat(64))]};
      default:throw Error(method);
    }
  }
  let server,db;
  function close(){server?.close(); db?.close();}
  t.after(()=>{close();rmSync(dir,{recursive:true});});
  async function start(approval) {
    db=new DatabaseSync(dir+'/test.db');
    server=service({db,rpc,token,address:'utest1fixture',approval});
    await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  }
  const call=(path,body,key=token)=>fetch('http://127.0.0.1:'+server.address().port+path,{
    method:body?'POST':'GET',body:JSON.stringify(body),headers:{'X-Service-Token':key}
  });
  const submit=(commitment=c)=>call('/anchors',{commitment});
  await start('one');
  assert.equal((await call('/health',undefined,'wrong')).status,401);
  assert.equal((await submit()).status,503);
  chain='test'; synced=false;
  assert.equal((await submit()).status,503);
  synced=true;
  assert.equal((await call('/health').then(r=>r.json())).synced,true);
  assert.equal((await call('/anchors',{commitment:c,extra:true})).status,400);
  assert.equal(sends,0);
  const results=await Promise.all([submit(),submit()]);
  assert.ok(results.some(r=>r.status===202));
  assert.equal((await submit(txid)).status,503);
  close(); await start('two');
  assert.equal((await submit().then(r=>r.json())).txid,txid);
  assert.equal(sends,1);
  const read=()=>call('/anchors/'+txid).then(r=>r.json());
  assert.equal((await read()).status,'pending');
  confirmations=1;
  const result=await read();
  assert.equal(result.status,'confirmed');
  assert.equal(result.commitment,'d'.repeat(64));
  lost=true;
  assert.equal((await submit(txid)).status,503);
  close(); await start('three');
  assert.equal((await submit(txid)).status,503);
  assert.equal(sends,2);
});
