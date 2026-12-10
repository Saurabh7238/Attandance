import {NextResponse} from 'next/server';
import {createCipheriv,createDecipheriv,createHash,randomBytes,scryptSync} from 'node:crypto';
import {ObjectId} from 'mongodb';
import {z} from 'zod';
import {auth} from '@/lib/auth';
import {connectDB} from '@/lib/db';
import {BackupMetadata,AuditLog} from '@/lib/models';
import {invalidateReportCache} from '@/lib/report-cache';

const names=['employees','attendances','payrolls','salarytransactions','correctionrequests','settings','sites','auditlogs','counters'];
const requiredNames=names.filter(name=>name!=='sites');
function serial(value:any):any{if(value instanceof Date)return{$date:value.toISOString()};if(value&&typeof value==='object'&&value._bsontype==='ObjectId')return{$oid:value.toHexString()};if(Array.isArray(value))return value.map(serial);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,serial(v)]));return value}
function revive(value:any):any{if(Array.isArray(value))return value.map(revive);if(value&&typeof value==='object'){if(typeof value.$oid==='string'&&Object.keys(value).length===1)return new ObjectId(value.$oid);if(typeof value.$date==='string'&&Object.keys(value).length===1)return new Date(value.$date);return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,revive(v)]))}return value}
function encrypt(plain:string,passphrase:string){const salt=randomBytes(16),iv=randomBytes(12),key=scryptSync(passphrase,salt,32),cipher=createCipheriv('aes-256-gcm',key,iv);const ciphertext=Buffer.concat([cipher.update(plain,'utf8'),cipher.final()]);return{version:1,algorithm:'AES-256-GCM',salt:salt.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')}}
function decrypt(envelope:any,passphrase:string){if(envelope?.version!==1||envelope?.algorithm!=='AES-256-GCM')throw new Error('Unsupported backup format');const key=scryptSync(passphrase,Buffer.from(envelope.salt,'base64'),32),decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(envelope.iv,'base64'));decipher.setAuthTag(Buffer.from(envelope.tag,'base64'));return Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext,'base64')),decipher.final()]).toString('utf8')}

export async function GET(){const session=await auth();if(session?.user?.role!=='admin')return NextResponse.json({error:'Unauthorized'},{status:401});await connectDB();return NextResponse.json(await BackupMetadata.find().sort({createdAt:-1}).limit(50).lean())}
export async function POST(req:Request){
  const session=await auth();if(session?.user?.role!=='admin')return NextResponse.json({error:'Unauthorized'},{status:401});
  const parsed=z.object({action:z.enum(['export','restore']),passphrase:z.string().min(16).max(200),confirmation:z.string().optional(),backup:z.any().optional()}).safeParse(await req.json());if(!parsed.success)return NextResponse.json({error:'Use a passphrase with at least 16 characters'},{status:400});await connectDB();
  if(parsed.data.action==='export'){
    const db=await import('@/lib/db').then(x=>x.connectDB());const raw:any={version:1,createdAt:new Date().toISOString(),collections:{}};for(const name of names)raw.collections[name]=await db.connection.db!.collection(name).find({}).toArray();const safe=serial(raw),envelope=encrypt(JSON.stringify(safe),parsed.data.passphrase),text=JSON.stringify(envelope),hash=createHash('sha256').update(text).digest('hex'),filename=`register-backup-${new Date().toISOString().slice(0,10)}.encrypted.json`;await BackupMetadata.create({filename,collections:names,sha256:hash,sizeBytes:Buffer.byteLength(text),createdBy:session.user.email||session.user.id});await AuditLog.create({actor:session.user.email||session.user.id,action:'backup.export',entity:'Backup',changes:{filename,sha256:hash}});return new NextResponse(text,{headers:{'Content-Type':'application/json','Content-Disposition':`attachment; filename="${filename}"`,'Cache-Control':'no-store'}})
  }
  if(parsed.data.confirmation!=='RESTORE WORKFORCE DATA'||!parsed.data.backup)return NextResponse.json({error:'Type RESTORE WORKFORCE DATA and upload a valid encrypted backup'},{status:400});
  let restoreCommitted=false;
  try{
    const decoded=JSON.parse(decrypt(parsed.data.backup,parsed.data.passphrase));const data=revive(decoded);if(data?.version!==1||!data.collections||requiredNames.some(n=>!Array.isArray(data.collections[n]))||(data.collections.sites!==undefined&&!Array.isArray(data.collections.sites)))return NextResponse.json({error:'Backup file is incomplete or unsupported'},{status:400});data.collections.sites=data.collections.sites||[];
    const mongoose=await import('mongoose');const sessionDb=await mongoose.default.startSession();const database=mongoose.default.connection.db!;const currentCounter=await database.collection('counters').findOne({key:'employee'});const currentEmployee=await database.collection('employees').find().sort({sequence:-1}).limit(1).next();const restoredMax=(data.collections.employees as any[]).reduce((n,e)=>Math.max(n,e.sequence||0),0);const restoredCounter=(data.collections.counters as any[]).find(x=>x.key==='employee')?.value||0;const highWater=Math.max(1000,currentCounter?.value||0,currentEmployee?.sequence||0,restoredMax,restoredCounter);
    try{await sessionDb.withTransaction(async()=>{for(const name of names){const col=database.collection(name);await col.deleteMany({}, {session:sessionDb});const docs=data.collections[name];if(docs.length)await col.insertMany(docs,{session:sessionDb,ordered:true})}await database.collection('counters').updateOne({key:'employee'},{$max:{value:highWater}},{upsert:true,session:sessionDb})});restoreCommitted=true}finally{await sessionDb.endSession()}
    await AuditLog.create({actor:session.user.email||session.user.id,action:'backup.restore',entity:'Backup',changes:{collections:names,sourceDate:data.createdAt}});
    invalidateReportCache();
    return NextResponse.json({restored:true,collections:names})
  }catch{
    if(restoreCommitted)invalidateReportCache();
    return restoreCommitted?NextResponse.json({restored:true,warning:'Data was restored but the audit event could not be recorded.'},{status:500}):NextResponse.json({error:'Backup could not be decrypted or restored. No backup records were changed.'},{status:400})
  }
}
