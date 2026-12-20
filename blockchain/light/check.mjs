import {validate,sender} from './send.mjs';
import wallet from './sync.cjs';
import assert from 'node:assert/strict';
import {readMemo} from '../service.mjs';
const {run}=wallet,c='a'.repeat(64),address=run(['address']),memo=Buffer.from('MEDSEC1:'+c).toString('hex');
const bytes=Buffer.from(run(['quote',c]),'hex');
validate(bytes,address,c);
assert.throws(()=>validate(bytes,address+'x',c));
assert.throws(()=>validate(bytes,address,'b'.repeat(64)));
assert.equal(readMemo([{pool:'ironwood',memo:memo.padEnd(1024,'0')}]),c);
const args=[address,[{address,amount:0.0001,memo}],1,null,'FullPrivacy'];
await assert.rejects(sender({address})('z_sendmany',args));
let broadcasts=0;
const fake=sender({address,approval:'mock',run:([cmd],b)=>{
 if(cmd==='branch')return '42e13092';
 if(cmd==='status')return '{"height":10}';
 if(cmd==='quote')return bytes.toString('hex');
 assert.equal(cmd,'sign');assert.deepEqual(b,bytes);return 'b'.repeat(64);
},rawTx:()=>Buffer.from('mock'),call:async m=>{
 if(m==='getLightdInfo')return {blockHeight:10,chainName:'test',consensusBranchId:'42e13092'};
 assert.equal(m,'sendTransaction');broadcasts++;return {errorCode:0};
}});
const op=await fake('z_sendmany',args);
assert.equal((await fake('z_getoperationstatus',[[op]]))[0].result.txid,'b'.repeat(64));
await assert.rejects(fake('z_sendmany',args));
assert.equal(broadcasts,1);
console.log('PASS: live unsigned proposal, validation, Ironwood memo, mock broadcast and duplicate guard');
