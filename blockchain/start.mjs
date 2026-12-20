import {DatabaseSync} from 'node:sqlite';
import {service} from './service.mjs';
import {isAbsolute} from 'node:path';

process.umask(0o077);
const {ZCASH_RPC_USER:user,ZCASH_RPC_PASSWORD:password,BLOCKCHAIN_SERVICE_TOKEN:token,
  ZCASH_ADDRESS:address,ZCASH_APPROVAL_ID:approval,ZCASH_DB:file}=process.env;
if (!user || !password || !file || !isAbsolute(file) || !token)
  throw new Error('Missing RPC credentials, service token or absolute ZCASH_DB path');
const authorization='Basic '+Buffer.from(user+':'+password).toString('base64');
async function rpc(method,params=[]) {
  const res=await fetch('http://127.0.0.1:18232/',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(3000),
    headers:{authorization,'Content-Type':'application/json'},
    body:JSON.stringify({jsonrpc:'1.0',id:'medsec',method,params})
  });
  const data=await res.json();
  if (data.id!=='medsec' || !res.ok || data.error)
    throw Object.assign(new Error('RPC failed'),{code:data.error?.code});
  return data.result;
}
service({rpc,token,address,approval,db:new DatabaseSync(file)}).listen(4000,'127.0.0.1');
