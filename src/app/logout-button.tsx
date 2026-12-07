'use client';
import {signOut} from 'next-auth/react';
export function LogoutButton(){return <button className="button secondary" onClick={()=>signOut({redirectTo:'/login'})}>Sign out</button>}
