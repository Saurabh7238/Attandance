'use client';
import {signOut} from 'next-auth/react';
import { LogOut } from 'lucide-react';
import { clearDeviceApiCache } from '@/lib/api-session-cache';
export function LogoutButton({compact=false}:{compact?:boolean}){return <button type="button" aria-label="Sign out" title="Sign out" className={`button secondary${compact?' logout-button-compact':''}`} onClick={async()=>{await clearDeviceApiCache();return signOut({redirectTo:'/login'})}}><LogOut size={16} aria-hidden="true"/><span className="logout-button-label">Sign out</span></button>}
