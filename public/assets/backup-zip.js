// Minimal ZIP (stored entries) with UTF-8 names. Blob parts avoid one giant copy
// of photo/signature data. This is also used by the offline verification tool.
const encoder=new TextEncoder(),decoder=new TextDecoder();
const crcTable=Uint32Array.from({length:256},(_,index)=>{let crc=index;for(let i=0;i<8;i++)crc=(crc&1)?0xedb88320^(crc>>>1):crc>>>1;return crc>>>0;});
export function crc32(bytes){let crc=0xffffffff;for(const value of bytes)crc=crcTable[(crc^value)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
export function validZipPath(name){return typeof name==='string'&&name.length>0&&!/[\\\x00-\x1f]/.test(name)&&!name.startsWith('/')&&!name.includes(':')&&name.split('/').every(part=>part&&part!=='.'&&part!=='..');}
export async function prepareZipEntry(name,content){
  if(!validZipPath(name))throw new Error('안전하지 않은 백업 파일 경로입니다.');
  const bytes=typeof content==='string'?encoder.encode(content):content instanceof Uint8Array?content:new Uint8Array(await content.arrayBuffer());
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return {name,size:bytes.byteLength,crc:crc32(bytes),sha256:Array.from(digest,b=>b.toString(16).padStart(2,'0')).join(''),blob:new Blob([bytes])};
}
function header(size){const bytes=new Uint8Array(size);return {bytes,view:new DataView(bytes.buffer)};}
export function createStoredZip(entries,date=new Date()){
  if(entries.length>65535||new Set(entries.map(entry=>entry.name)).size!==entries.length)throw new Error('백업 파일 개수 또는 중복 경로를 확인해주세요.');
  const parts=[],central=[];let offset=0,centralSize=0;
  const dosTime=(date.getUTCHours()<<11)|(date.getUTCMinutes()<<5)|Math.floor(date.getUTCSeconds()/2),dosDate=((Math.max(1980,date.getUTCFullYear())-1980)<<9)|((date.getUTCMonth()+1)<<5)|date.getUTCDate();
  for(const entry of entries){
    if(!validZipPath(entry.name)||entry.size>0xffffffff||offset>0xffffffff)throw new Error('웹 ZIP으로 처리할 수 없는 백업 크기입니다.');
    const name=encoder.encode(entry.name),local=header(30),directory=header(46);
    if(name.length>65535)throw new Error('백업 파일명이 너무 깁니다.');
    local.view.setUint32(0,0x04034b50,true);local.view.setUint16(4,20,true);local.view.setUint16(6,0x800,true);local.view.setUint16(10,dosTime,true);local.view.setUint16(12,dosDate,true);local.view.setUint32(14,entry.crc,true);local.view.setUint32(18,entry.size,true);local.view.setUint32(22,entry.size,true);local.view.setUint16(26,name.length,true);
    directory.view.setUint32(0,0x02014b50,true);directory.view.setUint16(4,20,true);directory.view.setUint16(6,20,true);directory.view.setUint16(8,0x800,true);directory.view.setUint16(12,dosTime,true);directory.view.setUint16(14,dosDate,true);directory.view.setUint32(16,entry.crc,true);directory.view.setUint32(20,entry.size,true);directory.view.setUint32(24,entry.size,true);directory.view.setUint16(28,name.length,true);directory.view.setUint32(42,offset,true);
    parts.push(local.bytes,name,entry.blob);central.push(directory.bytes,name);offset+=30+name.length+entry.size;centralSize+=46+name.length;
  }
  if(offset+centralSize+22>0xffffffff)throw new Error('웹 ZIP으로 처리할 수 없는 백업 크기입니다.');
  const end=header(22);end.view.setUint32(0,0x06054b50,true);end.view.setUint16(8,entries.length,true);end.view.setUint16(10,entries.length,true);end.view.setUint32(12,centralSize,true);end.view.setUint32(16,offset,true);
  return new Blob([...parts,...central,end.bytes],{type:'application/zip'});
}
export function readStoredZip(bytes){
  bytes=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  if(bytes.length<22)throw new Error('INVALID_ZIP');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),end=bytes.length-22;
  if(view.getUint32(end,true)!==0x06054b50||view.getUint16(end+20,true)!==0)throw new Error('INVALID_ZIP_END');
  const count=view.getUint16(end+10,true),centralSize=view.getUint32(end+12,true),centralStart=view.getUint32(end+16,true),out=new Map();
  if(centralStart+centralSize!==end||view.getUint16(end+8,true)!==count)throw new Error('INVALID_ZIP_DIRECTORY');
  let cursor=centralStart;
  for(let i=0;i<count;i++){
    if(cursor+46>end||view.getUint32(cursor,true)!==0x02014b50)throw new Error('INVALID_ZIP_ENTRY');
    const flags=view.getUint16(cursor+8,true),method=view.getUint16(cursor+10,true),crc=view.getUint32(cursor+16,true),size=view.getUint32(cursor+24,true),nameLength=view.getUint16(cursor+28,true),extra=view.getUint16(cursor+30,true),comment=view.getUint16(cursor+32,true),local=view.getUint32(cursor+42,true);
    if(flags!==0x800||method!==0||size!==view.getUint32(cursor+20,true)||cursor+46+nameLength+extra+comment>end||local+30>centralStart)throw new Error('UNSUPPORTED_ZIP_ENTRY');
    const name=decoder.decode(bytes.subarray(cursor+46,cursor+46+nameLength));
    if(!validZipPath(name)||out.has(name)||view.getUint32(local,true)!==0x04034b50||view.getUint32(local+22,true)!==size||view.getUint32(local+14,true)!==crc)throw new Error('INVALID_ZIP_PATH_OR_HEADER');
    const localName=view.getUint16(local+26,true),start=local+30+localName+view.getUint16(local+28,true);
    if(decoder.decode(bytes.subarray(local+30,local+30+localName))!==name||start+size>centralStart)throw new Error('INVALID_ZIP_BOUNDS');
    const data=bytes.subarray(start,start+size);if(crc32(data)!==crc)throw new Error('ZIP_CRC_MISMATCH');out.set(name,data);cursor+=46+nameLength+extra+comment;
  }
  if(cursor!==end)throw new Error('INVALID_ZIP_DIRECTORY');return out;
}
