const {call,client,encode}=require('./net.cjs'),fs=require('fs'),path=require('path');
const dir=path.join(require('os').homedir(),'Library/Application Support/MedSec-Testnet');
const run=(args,input)=>require('child_process').execFileSync(__dirname+'/.build/client',args,{cwd:dir,stdio:['pipe','pipe','inherit'],input,encoding:'utf8'}).trim();
async function sync(init=false){
 const info=await call('getLightdInfo');
 if(info.chainName!=='test'||!(info.blockHeight>1))throw Error('wrong network');
 const tip=info.blockHeight;
 if(info.consensusBranchId!==run(['branch',String(tip)]))throw Error('unsupported network upgrade');
 const state=async height=>{
   const s=await call('getTreeState',{height});
   if(s.height!==height||s.network!=='test')throw Error('invalid state '+s.network);
   return encode('TreeState',s);
 };
 if(init){
  const birth=tip-3, raw=await state(birth);
  fs.mkdirSync(dir,{mode:0o700});
  fs.writeFileSync(dir+'/birthday',String(birth));
  fs.mkdirSync(dir+'/blocks');
  run(['init'],raw);
 }
 let status=JSON.parse(run(['status']));
 let last=Math.max(status.height,Number(fs.readFileSync(dir+'/birthday')));
 for(let height=last+1;height<=Math.min(last+60,tip);height++){
  const [raw,b]=await Promise.all([state(height-1),call('getBlock',{height})]);
  if(b.height!==height||b.hash.length!==32)throw Error('invalid block');
  const file=dir+'/blocks/'+height+'-'+Buffer.from(b.hash).reverse().toString('hex')+'-compactblock';
  fs.writeFileSync(file,encode('CompactBlock',b));
  const count=k=>b.vtx.reduce((n,t)=>n+t[k].length,0);
  status=JSON.parse(run(['scan',height,b.hash.toString('hex'),b.time,count('outputs'),count('actions'),tip].map(String),raw));
  if(status.height!==height)throw Error('scan incomplete '+status.height);
 }
 return {...status,tip,synced:status.height===tip};
}
module.exports={sync,run,dir};
if(require.main===module)sync(process.argv[2]==='init').then(console.log).catch(e=>{console.error(e.signal,e.status,e.message.slice(0,320));process.exitCode=1}).finally(()=>client.close());
