'use client';
import {signOut} from 'next-auth/react';
import { clearDeviceApiCache } from '@/lib/api-session-cache';
export function LogoutButton(){return <button className="button secondary" onClick={async()=>{await clearDeviceApiCache();return signOut({redirectTo:'/login'})}}>Sign out</button>}
