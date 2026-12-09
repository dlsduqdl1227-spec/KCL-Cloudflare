import {createRpcFixture} from './rpc-fixture.mjs';
import {totpAt} from '../../lib/totp.mjs';
export async function createMfaFixture(options={}){
  const api=await createRpcFixture(options);api.env.KCL_SECURITY_MASTER_SECRET='synthetic-tests-only-master-key-318-not-a-live-secret';
  api.env.KCL_ENABLE_AUTHENTICATOR_ENROLLMENT='true';
  api.env.KCL_OPERATOR_MFA_ENROLLMENT='enabled';
  let cookie='';
  async function call(action,...args){
    const response=await api.handle({action,args},{headers:cookie?{Cookie:cookie}:{}}),body=await response.json();
    const setCookie=response.headers.get('Set-Cookie');if(setCookie)cookie=setCookie.split(';')[0];
    return {body,response};
  }
  async function ok(action,...args){const {body}=await call(action,...args);if(!body.success)throw new Error(action+': '+body.message);return body;}
  async function enroll(actor=api.actor,credentials={password:'local-qa-only',secretCode:'5061'}){
    const setup=await ok('beginMfaEnrollment',credentials,actor),code=await totpAt(setup.secret,Math.floor(Date.now()/30000));
    const result=await ok('completeMfaEnrollment',{challengeToken:setup.challengeToken,code},actor);
    return {setup,...result,code};
  }
  return {...api,call,ok,enroll,cookie:()=>cookie,clearCookie:()=>{cookie='';}};
}
