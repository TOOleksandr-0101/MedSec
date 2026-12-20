// Prepared Mac only. No bridge imports, login, refresh, signing or POST.
import {canonicalBytes} from '../backend/src/crypto/canonical.ts';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {parseEnv} from 'node:util';
import {readMemo} from './service.mjs';

const base = homedir()+'/Library/Application Support/';
const demo = base+'MedSec-Persistent-Demo/';
const wallet = base+'MedSec-Testnet/';
const txid = '9184a74472f75d3df0f0f9c2ae0f3a9e574c6dc7fd315da32ade880e87a00673';
const height = 4765836;
const env = file => parseEnv(readFileSync(file,'utf8'));
function check(ok) { if (!ok) throw Error(); }
function query(file,sql,...args) {
  const db = new DatabaseSync(file,{readOnly:true});
  try { return db.prepare(sql).all(...args); }
  finally { db.close(); }
}
function owner(port,file) {
  const lsof = (...args)=>execFileSync('/usr/sbin/lsof',args,{
    encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:5000
  }).trim();
  const pid = lsof('-nP','-t','-iTCP:'+port,'-sTCP:LISTEN');
  check(/^\d+$/.test(pid) && lsof('-a','-p',pid,'-t',file)===pid);
}
async function health(url,headers={}) {
  const res = await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(5000)});
  check(res.ok);
  const data = await res.json();
  const status = data.data ?? data;
  const chain = status.blockchain ?? status;
  check(status.status==='ok' && chain.mode==='zcash-testnet' && chain.network==='testnet');
  return chain;
}

let stage='local process ownership';
try {
  owner(3001,demo+'demo.sqlite');
  owner(4000,wallet+'anchors.sqlite');
  stage='authenticated wallet health';
  const token=env(wallet+'service.env').BLOCKCHAIN_SERVICE_TOKEN;
  check(token?.length>=32);
  const chain=await health('http://127.0.0.1:4000/health',{'X-Service-Token':token});
  check(chain.synced===true && Number.isSafeInteger(chain.blockHeight) && chain.blockHeight>=height);
  for (const host of ['127.0.0.1:3001','localhost:5173']) {
    stage='API health via '+host;
    check((await health('http://'+host+'/api/health')).reachable===true);
  }
  stage='persistent credential and anchor';
  const id=env(demo+'credential.env').MEDSEC_REAL_CREDENTIAL_ID;
  check(!!id);
  const [row]=query(demo+'demo.sqlite',`
    SELECT c.payload_json,c.commitment FROM credentials c
    JOIN blockchain_records b ON b.credential_id=c.id AND b.commitment=c.commitment
    WHERE c.id=? AND c.revoked_at IS NULL AND datetime(c.expires_at)>datetime('now')
    AND b.status='confirmed' AND b.mode='zcash-testnet' AND b.network='testnet'
    AND b.confirmations>=1 AND b.txid=? AND b.block_height=?`,id,txid,height);
  check(row && createHash('sha256').update(canonicalBytes(JSON.parse(row.payload_json))).digest('hex')===row.commitment);
  stage='registration and cached authorized memo';
  check(query(wallet+'anchors.sqlite','SELECT 1 FROM anchors WHERE txid=? AND commitment=?',
    txid,row.commitment).length===1);
  const outputs=[];
  for (const pool of ['ironwood','sapling','orchard']) {
    const notes=query(wallet+'wallet.sqlite',`
      SELECT n.memo FROM transactions t JOIN ${pool}_received_notes n ON n.transaction_id=t.id_tx
      WHERE t.txid=? AND t.block=? AND n.memo IS NOT NULL`,Buffer.from(txid,'hex').reverse(),height);
    for (const {memo} of notes) outputs.push({pool,memo:Buffer.from(memo).toString('hex').padEnd(1024,'0')});
  }
  check(readMemo(outputs)===row.commitment);
  stage='active demo grant';
  const grants=query(demo+'demo.sqlite',`
    SELECT 1 FROM access_grants g JOIN organizations o ON o.id=g.university_org_id
    WHERE credential_id=? AND o.name='Demo Technical University'
    AND g.revoked_at IS NULL AND datetime(g.expires_at)>datetime('now')`,id);
  console.log(new Date().toISOString(),'PASS testnet health, persistent anchor and cached memo');
  console.log(grants.length?'Active demo grant found':'Student grant required before verification');
} catch {
  console.error('STOP. Check '+stage+' privately.');
  process.exitCode=1;
}
