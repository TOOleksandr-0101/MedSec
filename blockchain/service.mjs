import {createServer} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

const hex = /^[a-f0-9]{64}$/;
const network = {mode:'zcash-testnet', network:'testnet'};
const unavailable = () => { throw new Error('Unavailable'); };

export function readMemo(outputs) {
  const matches = [];
  for (const {pool,memo} of outputs) {
    if (!['orchard','sapling','ironwood'].includes(pool) || typeof memo !== 'string' ||
        !/^[0-9a-fA-F]{1024}$/.test(memo)) continue;
    const bytes = Buffer.from(memo,'hex');
    const match = /^MEDSEC1:([a-f0-9]{64})$/.exec(bytes.subarray(0,72).toString('latin1'));
    if (match && bytes.subarray(72).every(b=>b===0)) matches.push(match[1]);
  }
  return matches.length===1 ? matches[0] : null;
}

export function service({db,rpc:adapter,token,address,approval}) {
  if (!token || token.length<32) throw new Error('Set a strong service token');
  const key = Buffer.from(token);
  db.exec(`PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS anchors (
      commitment TEXT PRIMARY KEY, approval TEXT UNIQUE NOT NULL, op TEXT, txid TEXT UNIQUE
    ) STRICT`);
  const lookup = db.prepare('SELECT * FROM anchors WHERE commitment=?');

  // Native RPC replies can omit labels. Never relabel an explicit conflict.
  function checked(reply) {
    if ((reply?.mode!==undefined && reply.mode!==network.mode) ||
        (reply?.network!==undefined && reply.network!==network.network)) unavailable();
    return reply;
  }
  async function rpc(method,args) {
    return checked(await adapter(method,args));
  }

  async function ready() {
    const info = await rpc('getblockchaininfo');
    if (info.chain!=='test' || !Number.isSafeInteger(info.blocks) || info.blocks<1 ||
        info.blocks!==info.estimatedheight || info.initialblockdownload===true) unavailable();
    const [wallet,tip] = await Promise.all([
      rpc('getwalletinfo'),rpc('getblockheader',[info.bestblockhash])
    ]);
    if (!wallet?.walletversion || tip.height!==info.blocks ||
        !(Math.abs(Date.now()/1000-tip.time)<3600)) unavailable();
    return info.blocks;
  }

  async function submit(c) {
    let row = lookup.get(c);
    if (!row) {
      if (!approval || !/^utest1[a-z0-9]+$/.test(address??'')) unavailable();
      // One atomic reservation for both the commitment and owner-approved run.
      const claim = db.prepare('INSERT OR IGNORE INTO anchors(commitment,approval) VALUES(?,?)').run(c,approval);
      if (claim.changes) {
        const memo = Buffer.from('MEDSEC1:'+c).toString('hex');
        const op = await rpc('z_sendmany',[address,[{address,amount:0.0001,memo}],1,null,'FullPrivacy']);
        if (typeof op!=='string' || !op.startsWith('opid-')) unavailable();
        db.prepare('UPDATE anchors SET op=? WHERE commitment=?').run(op,c);
      }
      row = lookup.get(c);
    }
    if (row?.txid) return row.txid;
    if (!row?.op) unavailable();
    const deadline = Date.now()+50000;
    do {
      const [job] = await rpc('z_getoperationstatus',[[row.op]]);
      checked(job);
      if (job?.id!==row.op) unavailable();
      const txid = checked(job.result)?.txid;
      if (job.status==='success' && typeof txid==='string' && hex.test(txid)) {
        db.prepare('UPDATE anchors SET txid=? WHERE commitment=? AND txid IS NULL').run(txid,c);
        return lookup.get(c).txid;
      }
      if (!['queued','executing'].includes(job.status)) unavailable();
      await delay(500);
    } while (Date.now()<deadline);
    unavailable();
  }

  async function read(txid,tipHeight) {
    const result = {txid,status:'not_found',commitment:null,confirmations:0,
      blockTime:null,blockHeight:null,explorerUrl:null};
    let tx;
    try { tx = await rpc('gettransaction',[txid]); }
    catch(e) { if(e.code===-5) return result; throw e; }
    if (tx.txid!==txid || !Number.isSafeInteger(tx.confirmations)) unavailable();
    if (tx.confirmations<0) return result;
    const view = await rpc('z_viewtransaction',[txid]);
    if (view.txid!==txid) unavailable();
    result.commitment = readMemo(view.outputs);
    result.status = 'pending';
    if (tx.confirmations>0) {
      if (typeof tx.blockhash!=='string' || !tx.blockhash) unavailable();
      const block = await rpc('getblockheader',[tx.blockhash]);
      if (block.hash!==tx.blockhash || !Number.isSafeInteger(block.confirmations) ||
          block.confirmations<1 || !Number.isSafeInteger(block.time) || block.time<1 ||
          !Number.isSafeInteger(block.height) || block.height<1 || block.height>tipHeight) unavailable();
      Object.assign(result,{status:'confirmed', confirmations:Math.min(tx.confirmations,block.confirmations),
        blockHeight:block.height,blockTime:new Date(block.time*1000).toISOString()});
    }
    return result;
  }

  return createServer(async(req,res)=>{
    function send(status,data) {
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify({...network,...data}));
    }
    const fail = (status,code)=>send(status,{error:{code,message:code}});
    const given = Buffer.from(req.headers['x-service-token']??'');
    if (given.length!==key.length || !timingSafeEqual(key,given)) return fail(401,'UNAUTHORIZED');
    try {
      if (req.method==='GET' && req.url==='/health')
        return send(200,{status:'ok',synced:true,blockHeight:await ready()});
      if (req.method==='POST' && req.url==='/anchors') {
        let body='';
        for await (const chunk of req) {
          body+=chunk;
          if (body.length>256) return fail(400,'INVALID_COMMITMENT');
        }
        let data;
        try { data=JSON.parse(body); } catch {}
        if (typeof data?.commitment!=='string' || !hex.test(data.commitment) ||
            Object.keys(data).length!==1) return fail(400,'INVALID_COMMITMENT');
        await ready();
        return send(202,{txid:await submit(data.commitment),status:'submitted',explorerUrl:null});
      }
      const path = /^\/anchors\/([0-9a-f]{64})$/.exec(req.url);
      if (req.method==='GET' && path) {
        return send(200,await read(path[1],await ready()));
      }
      return fail(404,'NOT_FOUND');
    } catch { return fail(503,'WALLET_UNAVAILABLE'); }
  });
}
