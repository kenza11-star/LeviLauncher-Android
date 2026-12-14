import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
/** Single-process state file; use a private persistent volume. Never store credentials. */
export function fileStorage(file){
 if(!file)return {};
 const target=path.resolve(file);
 return {
 load(){try{const st=fs.lstatSync(target);if(!st.isFile()||st.size>1048576)throw Error('Invalid ledger file');return JSON.parse(fs.readFileSync(target,'utf8'))}catch(e){if(e.code==='ENOENT')return null;throw e}},
 save(value){const dir=path.dirname(target);fs.mkdirSync(dir,{recursive:true,mode:0o700});const tmp=target+'.'+crypto.randomUUID()+'.tmp';let fd;
 try{fd=fs.openSync(tmp,'wx',0o600);fs.writeFileSync(fd,JSON.stringify(value));fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(tmp,target)}finally{if(fd!==undefined)fs.closeSync(fd);try{fs.unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e}}
 }
 };
}
