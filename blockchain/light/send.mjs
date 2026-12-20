import loader from '@grpc/proto-loader';
import {fileURLToPath} from 'node:url';
const codec=loader.loadSync(fileURLToPath(new URL('./proposal.proto', import.meta.url)),{longs:Number,defaults:true})['cash.z.wallet.sdk.ffi.Proposal'];
export function validate(bytes,address,c){
 const p=codec.deserialize(bytes),s=p.steps[0];
 const memo=Buffer.from('MEDSEC1:'+c).toString('base64url');
 if(!/^[a-f0-9]{64}$/.test(c)||!address.startsWith('utest1')||
   p.steps.length!==1||s.isShielding||!s.anchorHeight||
   s.transactionRequest!=='zcash:'+address+'?amount=0.0001&memo='+memo||
   s.paymentOutputPools.length!==1||s.paymentOutputPools[0].valuePool!==4||
   !s.inputs.length||s.inputs.some(i=>i.receivedOutput?.valuePool!==4)||
   s.balance.feeRequired!==10000||s.balance.proposedChange.some(x=>x.valuePool!==4||x.isEphemeral||x.memo)||
   s.inputs.reduce((n,i)=>n+i.receivedOutput.value,0)!==20000+s.balance.proposedChange.reduce((n,i)=>n+i.value,0))
    throw Error('Unexpected proposal');
}
export function sender({run,call,address,approval,rawTx}){
 let consumed=false;
 return async (method,args)=>{
  if(method==='z_getoperationstatus'){
    const op=args[0][0];
    if(!/^opid-[a-f0-9]{64}$/.test(op))throw Error('operation');
    return [{id:op,status:'success',result:{txid:op.slice(5)}}];
  }
  if(method!=='z_sendmany'||!approval||consumed)throw Error('disabled');
  const [src,outputs,min,fee,privacy]=args;
  const [out]=outputs;
  const memo=Buffer.from(out.memo,'hex').toString('latin1');
  if(src!==address||outputs.length!==1||out.address!==address||out.amount!==0.0001||
    min!==1||fee!==null||privacy!=='FullPrivacy'||!/^MEDSEC1:[a-f0-9]{64}$/.test(memo))throw Error('request');
  const c=memo.slice(8);
  const info=await call('getLightdInfo');
  if(info.chainName!=='test'||info.consensusBranchId!==run(['branch',String(info.blockHeight)])||info.blockHeight!==JSON.parse(run(['status'])).height)throw Error('sync');
  const bytes=Buffer.from(run(['quote',c]),'hex');
  validate(bytes,address,c);
  consumed=true;
  const txid=run(['sign',c],bytes);
  if(!/^[a-f0-9]{64}$/.test(txid))throw Error('sign');
  const data=rawTx(txid);
  if(!data?.length)throw Error('transaction unavailable');
  const response=await call('sendTransaction',{data});
  if(response.errorCode!==0)throw Error('broadcast');
  return 'opid-'+txid;
 };
}
