// A narrow compatibility boundary. Business stock/invoice algorithms remain untouched.
import * as raw from 'firebase/firestore';
import { callAuth } from './client.js';
import {
 isLocalOnlyStorageMode,
 readLocalDoc,
 readLocalCollection,
 writeLocalDoc,
 updateLocalDoc,
 deleteLocalDoc
} from '../utils/localOnlyStore.js';
const safeSettings=new Set(['systemSettings','staffZones','staffJobTitles','recentActivity','favoriteMenus','dashboardConfig','licenseData','inventory','physicalInventory','cashBookData','receivablesConfig','payablesConfig','mobileSettingsPresets']);
function bridged(ref){
 const p=ref?.path?.split('/');
 if(!p||p[0]!=='companies')return null;
 if(p.length===2||['staffList','partners','bundles','metadata','userDashboardConfig'].includes(p[2])||(p[2]==='settings'&&safeSettings.has(p[3])))return {companyId:p[1],path:ref.path};
 return null;
}
function snapshot(ref,value){
 return {id:value.id||ref.id,ref,metadata:{fromCache:false,hasPendingWrites:false},exists:()=>value.exists!==false,data:()=>value.data,
 get:field=>String(field).split('.').reduce((v,k)=>v?.[k],value.data)};
}
export async function getDoc(ref){
 const target=bridged(ref);
 if(isLocalOnlyStorageMode()&&ref?.path)return snapshot(ref,readLocalDoc(ref.path));
 if(!target)return raw.getDoc(ref);
 return snapshot(ref,await callAuth('tenantRead',target));
}
export async function getDocsByRefs(refs){
 const list=Array.isArray(refs)?refs:[];
 if(list.length===0)return [];
 if(isLocalOnlyStorageMode()){
  return list.map(r=>snapshot(r,r?.path?readLocalDoc(r.path):{exists:false,id:r?.id||''}));
 }
 const bridgedTargets=list.map(r=>({ref:r,target:bridged(r)}));
 const companyId=bridgedTargets.find(x=>x.target?.companyId)?.target?.companyId;
 const allSameCompany=Boolean(companyId)&&bridgedTargets.every(x=>x.target&&x.target.companyId===companyId);
 if(allSameCompany&&list.length>1){
  const result=await callAuth('tenantReadBatch',{companyId,paths:bridgedTargets.map(x=>x.target.path)});
  const docsMap=result?.docs||{};
  return bridgedTargets.map(({ref,target})=>snapshot(ref,docsMap[target.path]||{exists:false,id:ref.id}));
 }
 return Promise.all(list.map(r=>getDoc(r)));
}
export async function getDocs(ref){
 if(isLocalOnlyStorageMode()&&ref?.path){
  const docs=readLocalCollection(ref.path).map(d=>snapshot(raw.doc(ref,d.id),{...d,exists:true}));
  return {docs,size:docs.length,empty:docs.length===0,metadata:{fromCache:true,hasPendingWrites:false},forEach:callback=>docs.forEach(callback)};
 }
 const target=bridged(ref);if(!target)return raw.getDocs(ref);
 if(ref.type!=='collection')throw new Error('보호된 직원·거래처 조회는 승인 관리 화면을 사용해 주세요.');
 const result=await callAuth('tenantRead',target),docs=result.docs.map(d=>snapshot(raw.doc(ref,d.id),{...d,exists:true}));
 return {docs,size:docs.length,empty:docs.length===0,metadata:{fromCache:false,hasPendingWrites:false},forEach:callback=>docs.forEach(callback)};
}
export async function setDoc(ref,data,options={}){
 if(isLocalOnlyStorageMode()&&ref?.path){writeLocalDoc(ref.path,data,options?.merge===true);return;}
 const target=bridged(ref);if(!target)return raw.setDoc(ref,data,options);if(options.mergeFields)throw new Error('보호된 문서의 mergeFields는 지원하지 않습니다.');await callAuth('tenantWrite',{...target,operation:'set',data,merge:options.merge===true});
}
export async function writeDocsBatch(entries){
 const list=Array.isArray(entries)?entries:[];
 if(list.length===0)return;
 if(isLocalOnlyStorageMode()){
  for(const item of list){
   if(item?.ref?.path)writeLocalDoc(item.ref.path,item.data,item.options?.merge===true);
  }
  return;
 }
 const mapped=list.map(item=>({item,target:bridged(item.ref)}));
 const companyId=mapped.find(x=>x.target?.companyId)?.target?.companyId;
 const allSameCompany=Boolean(companyId)&&mapped.every(x=>x.target&&x.target.companyId===companyId);
 if(allSameCompany&&list.length>1){
  await callAuth('tenantWriteBatch',{
   companyId,
   writes:mapped.map(({item,target})=>({
    path:target.path,
    operation:item.operation||'set',
    data:item.data,
    merge:item.options?.merge===true
   }))
  });
  return;
 }
 for(const item of list){
  await setDoc(item.ref,item.data,item.options||{});
 }
}
export async function updateDoc(ref,data,...rest){
 if(isLocalOnlyStorageMode()&&ref?.path){updateLocalDoc(ref.path,data);return;}
 const target=bridged(ref);if(!target)return raw.updateDoc(ref,data,...rest);if(rest.length||!data||typeof data!=='object')throw new Error('보호된 문서는 객체 형식으로 수정해 주세요.');await callAuth('tenantWrite',{...target,operation:'update',data});
}
export async function deleteDoc(ref){
 if(isLocalOnlyStorageMode()&&ref?.path){deleteLocalDoc(ref.path);return;}
 const target=bridged(ref);
 if(target){
  if(target.path&&/_chunk_\d+$/.test(target.path)){
   await callAuth('tenantDelete',target);
   return;
  }
  throw new Error('보호된 계정·번들 삭제는 승인된 서버 작업이 필요합니다.');
 }
 return raw.deleteDoc(ref);
}
