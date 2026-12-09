// A readiness probe and the next RPC can hit different Pages isolates during
// rollout. Retry only an intact response carrying an older source fingerprint.
export async function readAuditAtRelease(request,source,pause=()=>new Promise(r=>setTimeout(r,3000))){
  for(let attempt=1;;attempt++){
    const result=await request(),data=await result.json();
    const actual=data.release?.sourceId;
    if(!result.ok||data.success!==true||typeof actual!=='string'||!actual||actual===source||attempt>=5)return {result,data};
    await pause();
  }
}
