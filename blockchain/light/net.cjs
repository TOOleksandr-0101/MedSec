const grpc=require('@grpc/grpc-js'),loader=require('@grpc/proto-loader');
const def=loader.loadSync(__dirname+'/service.proto',{longs:Number,defaults:true});
const ns='cash.z.wallet.sdk.rpc.';
const C=grpc.loadPackageDefinition(def).cash.z.wallet.sdk.rpc.CompactTxStreamer;
const client=new C('testnet.zec.rocks:443',grpc.credentials.createSsl());
const call=(m,b={})=>new Promise((yes,no)=>client[m](b,{deadline:Date.now()+9000},(e,r)=>e?no(e):yes(r)));
const encode=(t,b)=>def[ns+t].serialize(b);
module.exports={client,call,encode};
if(require.main===module) call('getLightdInfo').then(x=>console.log(x.chainName,x.blockHeight,x.estimatedHeight)).catch(e=>console.log(e.details)).finally(()=>client.close());
