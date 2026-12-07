import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { connectDB } from '@/lib/db';
import { Admin } from '@/lib/models';
export async function POST(req:Request){const secret=process.env.SETUP_SECRET;if(!secret)return NextResponse.json({error:'One-time setup is disabled until SETUP_SECRET is configured.'},{status:503});const parsed=z.object({setupSecret:z.string(),email:z.string().email(),password:z.string().min(14).max(128)}).safeParse(await req.json());if(!parsed.success||parsed.data.setupSecret!==secret)return NextResponse.json({error:'Invalid setup request'},{status:401});await connectDB();if(await Admin.countDocuments())return NextResponse.json({error:'An administrator already exists'},{status:409});const admin=await Admin.create({email:parsed.data.email.toLowerCase(),passwordHash:await bcrypt.hash(parsed.data.password,12)});return NextResponse.json({created:true,id:String(admin._id)},{status:201})}
