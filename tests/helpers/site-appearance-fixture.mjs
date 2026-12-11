import {deflateSync} from 'node:zlib';
import {onRequestGet as siteIcon} from '../../functions/api/site-icon.js';
import {onRequestGet as siteCopy} from '../../functions/api/site-copy.js';

function chunk(kind,data){
  const payload=Buffer.concat([Buffer.from(kind),data]);
  let crc=0xffffffff;
  for(const byte of payload){
    crc^=byte;
    for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  const size=Buffer.alloc(4),hash=Buffer.alloc(4);
  size.writeUInt32BE(data.length);hash.writeUInt32BE((crc^0xffffffff)>>>0);
  return Buffer.concat([size,payload,hash]);
}
export function solidPng(color=[51,66,82,255],size=64){
  const ihdr=Buffer.alloc(13),raster=Buffer.alloc(size*(size*4+1));
  ihdr.writeUInt32BE(size,0);ihdr.writeUInt32BE(size,4);ihdr[8]=8;ihdr[9]=6;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)raster.set(color,y*(size*4+1)+1+x*4);
  return Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]),
    chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raster)),chunk('IEND',Buffer.alloc(0))
  ]);
}
export const appearanceGet=env=>request=>(
  new URL(request.url).pathname==='/api/site-icon'?siteIcon:siteCopy
)({request,env});
