'use client';
import{useEffect,useState}from'react';
export function PwaStatus(){
 const[offline,setOffline]=useState(false),[updateReady,setUpdateReady]=useState(false),[welcome,setWelcome]=useState('');
 useEffect(()=>{const network=()=>setOffline(!navigator.onLine);network();window.addEventListener('online',network);window.addEventListener('offline',network);let registration:ServiceWorkerRegistration|undefined;let timer:number|undefined;
  if('serviceWorker'in navigator){navigator.serviceWorker.register('/sw.js').then(reg=>{registration=reg;if(reg.waiting)setUpdateReady(true);reg.addEventListener('updatefound',()=>{const worker=reg.installing;if(!worker)return;worker.addEventListener('statechange',()=>{if(worker.state==='installed'&&navigator.serviceWorker.controller)setUpdateReady(true)})});timer=window.setInterval(()=>reg.update().catch(()=>{}),60*60*1000)}).catch(()=>{})}
  return()=>{window.removeEventListener('online',network);window.removeEventListener('offline',network);if(timer)window.clearInterval(timer)}
 },[]);
 useEffect(()=>{const message=sessionStorage.getItem('rosterly-signin-message');if(message){setWelcome(message);sessionStorage.removeItem('rosterly-signin-message');const timer=window.setTimeout(()=>setWelcome(''),3000);return()=>window.clearTimeout(timer)}},[]);
 return <>{welcome&&<div role="status" style={{position:'fixed',zIndex:30,top:16,left:'50%',transform:'translateX(-50%)',background:'#e7f7ee',color:'#176b43',padding:'12px 18px',border:'1px solid #b7e4c9',borderRadius:10,fontSize:14,boxShadow:'0 4px 18px #0002'}}>{welcome}</div>}{offline&&<div role="status" style={{position:'fixed',zIndex:20,bottom:75,left:'50%',transform:'translateX(-50%)',background:'#7b4f00',color:'white',padding:'10px 16px',borderRadius:9,fontSize:13,boxShadow:'0 3px 14px #0002'}}>Offline. Changes need a server connection to save.</div>}{updateReady&&<button onClick={()=>location.reload()} style={{position:'fixed',zIndex:20,top:12,right:12,background:'#172b4d',color:'white',padding:'10px 16px',border:0,borderRadius:9}}>App update ready - reload</button>}</>
}
