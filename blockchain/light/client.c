#include <libzcashlc/zcashlc.h>
#include <stdio.h>
#include <string.h>
#include <fcntl.h>
#include <unistd.h>
#include <sys/stat.h>
#define DB (const uint8_t*)"wallet.sqlite",13
#define ROOT (const uint8_t*)".",1
#define check(x) if(!(x)){char err[1024]={0}; zcashlc_error_message_utf8(err,sizeof err);fprintf(stderr,"failure line %d %.250s\n",__LINE__,err);exit(1);}
int main(int argc,char**v){
 umask(077);zcashlc_init_on_load("off");
 uint8_t seed[64],state[65536];
 check(argc>=2);
 if(!strcmp(v[1],"branch")){check(argc==3);printf("%08x\n",zcashlc_branch_id_for_height(atoi(v[2]),0));return 0;}
 if(!strcmp(v[1],"upgrade")){check(zcashlc_init_data_database(DB,NULL,0,0)==0);}
 if(!strcmp(v[1],"init")){
   size_t n=fread(state,1,sizeof state,stdin);check(n>0&&n<sizeof state);
   int fd=open("testnet.seed",O_CREAT|O_EXCL|O_WRONLY,0600);check(fd>=0);
   arc4random_buf(seed,sizeof seed);check(write(fd,seed,64)==64&&fsync(fd)==0);close(fd);
   check(zcashlc_init_data_database(DB,seed,64,0)==0);
   check(zcashlc_create_account(DB,seed,64,state,n,-1,0,"MedSec Testnet",NULL));
   memset_s(seed,64,0,64);
 }
 FfiAccounts *a=zcashlc_list_accounts(DB,0);check(a&&a->len==1);
 uint8_t *id=a->ptr->uuid_bytes;
 char *address=zcashlc_get_current_address(DB,id,0); check(address&&!strncmp(address,"utest1",6));
 if(!strcmp(v[1],"address")){puts(address);return 0;}
 if(!strcmp(v[1],"quote")||!strcmp(v[1],"sign")){
   check(argc==3&&strlen(v[2])==64&&strspn(v[2],"0123456789abcdef")==64);
   uint8_t memo[512]={0}; memcpy(memo,"MEDSEC1:",8);memcpy(memo+8,v[2],64);
   FfiBoxedSlice *p=zcashlc_propose_transfer(DB,id,address,10000,memo,0,(ConfirmationsPolicy){3,3,false},(FfiTransactionSizeBound){100000,4,0,0,4,0,0,1});
   check(p&&p->ptr&&p->len&&p->len<sizeof state);
   if(!strcmp(v[1],"quote")){
     for(size_t i=0;i<p->len;i++)printf("%02x",p->ptr[i]);
     return 0;
   }
   check(fread(state,1,sizeof state,stdin)==p->len&&!memcmp(state,p->ptr,p->len));
   int fd=open("testnet.seed",O_RDONLY|O_NOFOLLOW);struct stat st;
   check(fd>=0&&fstat(fd,&st)==0&&st.st_size==64&&!(st.st_mode&077)&&read(fd,seed,64)==64); close(fd);
   FfiBoxedSlice *k=zcashlc_derive_spending_key(seed,64,0,0);
   memset_s(seed,64,0,64);check(k&&k->ptr);
   const char *sp="sapling-spend.params",*op="sapling-output.params";
   FfiTxIds *ids=zcashlc_create_proposed_transactions(DB,p->ptr,p->len,k->ptr,k->len,(const uint8_t*)sp,strlen(sp),(const uint8_t*)op,strlen(op),0,0,(FfiTransactionSizeBound){100000,4,0,0,4,0,0,1});
   memset_s(k->ptr,k->len,0,k->len);
   check(ids&&ids->len==1);
   for(int i=31;i>=0;i--)printf("%02x",ids->ptr[0][i]);
   return 0;
 }
 if(!strcmp(v[1],"decrypt")){
   check(argc==3);
   uint8_t *raw=malloc(4000000),txid[32]={0};
   size_t n=fread(raw,1,4000000,stdin);check(n>0&&n<4000000);
   check(zcashlc_decrypt_and_store_transaction(DB,raw,n,atoi(v[2]),0,txid)==1);
   for(int i=31;i>=0;i--)printf("%02x",txid[i]);
   return 0;
 }
 if(!strcmp(v[1],"scan")){
   size_t n=fread(state,1,sizeof state,stdin);check(n>0&&n<sizeof state&&argc==8);
   uint8_t h[32];for(int i=0;i<32;i++){check(sscanf(v[3]+2*i,"%2hhx",&h[i])==1);}
   FFIBlockMeta m={atoi(v[2]),h,32,atoi(v[4]),atoi(v[5]),atoi(v[6])};
   FFIBlocksMeta *ms=malloc(sizeof *ms); ms->len=1; ms->ptr=malloc(sizeof m); *ms->ptr=m; ms->ptr->block_hash_ptr=malloc(32); memcpy(ms->ptr->block_hash_ptr,h,32);
   check(zcashlc_init_block_metadata_db(ROOT));
   check(zcashlc_write_block_metadata(ROOT,ms));
   check(zcashlc_update_chain_tip(DB,atoi(v[7]),0));
   check(zcashlc_scan_blocks(ROOT,DB,m.height,state,n,1,0));
 }
 int64_t height=zcashlc_fully_scanned_height(DB,0);
 FfiWalletSummary *s=zcashlc_get_wallet_summary(DB,0,(ConfirmationsPolicy){3,3,false});
 printf("{\"height\":%lld,\"spendableZat\":%lld}\n",height,s&&s->account_balances_len?s->account_balances[0].ironwood_balance.spendable_value+s->account_balances[0].orchard_balance.spendable_value+s->account_balances[0].sapling_balance.spendable_value:0LL);
}
