import {createMfaFixture} from './mfa-fixture.mjs';
// Synthetic SMS transport only. Never contact SOLAPI or send to real phones.
export async function createSmsFixture(options={}){
  const api=await createMfaFixture(options),original=globalThis.fetch,messages=[];let mode='accepted';
  Object.assign(api.env,{SMS_PROVIDER:'solapi',SOLAPI_API_KEY:'synthetic-qa-key',SOLAPI_API_SECRET:'synthetic-qa-secret',SOLAPI_FROM:'01000000001'});
  globalThis.fetch=async(url,init)=>{
    if(url!=='https://api.solapi.com/messages/v4/send-many/detail')throw new Error('External network is forbidden in this fixture');
    const body=JSON.parse(init.body);messages.push(...body.messages);
    if(mode==='network-error')throw new Error('Synthetic timeout');
    return Response.json(mode==='rejected'?{failedMessageList:[{statusCode:'FAKE_REJECTED'}]}:{groupInfo:{count:{registeredSuccess:1,registeredFailed:0}}});
  };
  return {...api,messages,lastCode:()=>messages.at(-1)?.text.match(/\[(\d{6})\]/)?.[1],setMode:value=>{mode=value;},close:()=>{globalThis.fetch=original;api.close();}};
}
