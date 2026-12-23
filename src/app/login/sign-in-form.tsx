'use client';
import {FormEvent,useState} from 'react';
import {signIn} from 'next-auth/react';
import { notify } from '@/lib/toast';
import { PasswordInput } from '../password-input';

export function SignInForm(){
 const[destination,setDestination]=useState(''),[busy,setBusy]=useState(false),[opening,setOpening]=useState(false);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);const fields=new FormData(e.currentTarget);
  try{
   const result=await signIn('credentials',{login:fields.get('login'),password:fields.get('password'),redirect:false});
   if(!result||result.error)throw new Error('Check your credentials and try again.');
   const response=await fetch('/api/profile');if(!response.ok)throw new Error('Your profile could not be loaded.');const user=await response.json();
   const name=user.name||user.email||user.employeeId||'your account';notify(`Sign-in successful. Signed in as ${name}.`);
   const requested=new URLSearchParams(window.location.search).get('callbackUrl');
   const requiresProfile=user.role==='employee'&&!user.profileComplete;
   let next=requiresProfile?'/my-profile':user.role==='employee'?'/my-attendance':user.role==='admin'?'/dashboard':'/';
   if(requested&&!requiresProfile){try{const target=new URL(requested,window.location.origin);if(target.origin===window.location.origin&&target.pathname!=='/login')next=`${target.pathname}${target.search}${target.hash}`}catch{}}
   setDestination(next);
  }catch(err){notify(err instanceof Error?err.message:'Unable to sign in.','error');setBusy(false)}
 }
 if(destination)return <section style={{display:'grid',gap:14}}><button type="button" className="button" disabled={opening} onClick={()=>{setOpening(true);window.location.assign(destination)}}>{opening?'Opening your workspace...':'Continue to your workspace'}</button></section>;
 return <form onSubmit={submit} style={{display:'grid',gap:14}}>
  <label className="metric-label">Employee ID or Admin Email
   <input className="input" name="login" autoComplete="username" required style={{width:'100%',display:'block',marginTop:7}}/>
  </label>
  <label className="metric-label">Password
   <PasswordInput name="password" autoComplete="current-password" required style={{width:'100%',display:'block',marginTop:7}}/>
  </label>
  <button disabled={busy} className="button" style={{marginTop:7}}>{busy?'Signing in...':'Sign in'}</button>
 </form>;
}
