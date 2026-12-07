'use client';
import {FormEvent,useState} from 'react';
import {signIn} from 'next-auth/react';

export function SignInForm(){
 const[error,setError]=useState(''),[success,setSuccess]=useState(''),[destination,setDestination]=useState(''),[busy,setBusy]=useState(false);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError('');setSuccess('');const fields=new FormData(e.currentTarget);
  try{
   const result=await signIn('credentials',{login:fields.get('login'),password:fields.get('password'),redirect:false});
   if(!result||result.error)throw new Error('Check your credentials and try again.');
   const response=await fetch('/api/profile');if(!response.ok)throw new Error('Your profile could not be loaded.');const user=await response.json();
   const name=user.name||user.email||user.employeeId||'your account';const message=`Sign-in successful. Signed in as ${name}.`;setSuccess(message);
   const requested=new URLSearchParams(window.location.search).get('callbackUrl');let next=user.role==='employee'?'/my-attendance':'/dashboard';
   if(requested){try{const target=new URL(requested,window.location.origin);if(target.origin===window.location.origin&&target.pathname!=='/login')next=`${target.pathname}${target.search}${target.hash}`}catch{}}
   setDestination(next);sessionStorage.setItem('rosterly-signin-message',message);window.setTimeout(()=>setSuccess(''),3000);
  }catch(err){setError(err instanceof Error?err.message:'Unable to sign in.');setBusy(false)}
 }
 if(destination)return <section style={{display:'grid',gap:14}}>{success&&<p role="status" style={{color:'#17814c',fontSize:14}}>{success}</p>}<a className="button" href={destination}>Continue to your workspace</a></section>;
 return <form onSubmit={submit} style={{display:'grid',gap:14}}><label className="metric-label">Email or employee ID<input className="input" name="login" required style={{width:'100%',display:'block',marginTop:7}}/></label><label className="metric-label">Password<input className="input" name="password" type="password" required style={{width:'100%',display:'block',marginTop:7}}/></label>{error&&<p role="alert" style={{color:'#c34040',fontSize:13}}>{error}</p>}<button disabled={busy} className="button" style={{marginTop:7}}>{busy?'Signing in...':'Sign in'}</button></form>
}
