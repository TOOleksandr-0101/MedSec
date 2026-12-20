import {sender} from './send.mjs';
import {service} from '../service.mjs';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import wallet from './sync.cjs';
import net from './net.cjs';
const {sync,dir,run}=wallet;
process.umask(0o077);
const file=dir+'/service.env';
if(!existsSync(file)){
 const token=randomBytes(32).toString('hex');
 writeFileSync(file,['BLOCKCHAIN_SERVICE_TOKEN='+token,'ZCASH_SERVICE_TOKEN='+token,
 'BLOCKCHAIN_SERVICE_URL=http://127.0.0.1:4000','ZCASH_SERVICE_URL=http://127.0.0.1:4000',''].join('\n'),{flag:'wx',mode:0o600});
}
const token=readFileSync(file,'utf8').split('\n')[0].split('=')[1];
const db=new DatabaseSync(dir+'/wallet.sqlite',{readOnly:true});
const get=(sql,...args)=>db.prepare(sql).get(...args);
let status,updated=0;
async function refresh(){
 try {
   const s=await sync();
   const tip=await net.call('getTreeState',{height:s.height});
   const row=get('select hash from blocks where height=?',s.height);
   if(tip.network!=='test'||Buffer.from(row.hash).reverse().toString('hex')!==tip.hash)throw Error('tip mismatch');
   status=s;updated=Date.now();
   console.log('Testnet',s.height,'/',s.tip,'spendable zats',s.spendableZat);
 } catch(e){updated=0;console.error('Sync unavailable',e.code??'check network or chain');}
 setTimeout(refresh,status&&!status.synced?1000:30000);
}
const address=run(['address']);
const approval=process.env.MEDSEC_TESTNET_APPROVAL;
if(approval&&!/^[a-zA-Z0-9_-]{16,80}$/.test(approval))throw Error('invalid approval');
const send=sender({run,call:net.call,address,approval,rawTx:txid=>get('select raw from transactions where txid=? and fee=10000',Buffer.from(txid,'hex').reverse())?.raw});
async function rpc(method,args=[]){
 const [arg]=args;
 if(!status?.synced||Date.now()-updated>90000)throw Error('sync');
 const height=status.height;
 if(method==='getblockchaininfo')return {chain:'test',blocks:height,estimatedheight:status.tip,bestblockhash:get('select hex(hash) h from blocks where height=?',height).h};
 if(method==='getwalletinfo')return {walletversion:get('pragma schema_version').schema_version};
 if(method==='getblockheader'){
   const b=get('select height,time from blocks where hex(hash)=?',arg);
   return {...b,hash:arg,confirmations:height-b.height+1};
 }
 if(['z_sendmany','z_getoperationstatus'].includes(method))return send(method,args);
 if(!['gettransaction','z_viewtransaction'].includes(method))throw Error('read only');
 const hash=Buffer.from(arg,'hex').reverse();
 const tx=get('select t.id_tx id,t.block h,hex(b.hash) bh from transactions t left join blocks b on t.block=b.height where txid=?',hash);
 if(!tx)throw Object.assign(Error('unknown'),{code:-5});
 if(method==='gettransaction')return {txid:arg,confirmations:tx.h?height-tx.h+1:0,blockhash:tx.bh};
 if(tx.h){
   const wire=await net.call('getTransaction',{hash});
   if(wire.height!==tx.h||run(['decrypt',String(tx.h)],wire.data)!==arg)throw Error('wrong transaction');
 }
 const outputs=['orchard','sapling','ironwood'].flatMap(pool=>db.prepare('select memo from '+pool+'_received_notes where transaction_id=? and memo is not null').all(tx.id).map(n=>({pool,memo:Buffer.from(n.memo).toString('hex').padEnd(1024,'0')})));
 return {txid:arg,outputs};
}
await refresh();
service({db:new DatabaseSync(dir+'/anchors.sqlite'),rpc,token,address,approval}).listen(4000,'127.0.0.1',()=>console.log(approval?'MedSec one approval':'MedSec read-only on 127.0.0.1:4000'));
