import mongoose from 'mongoose';

type Cached = { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null; indexPromise?: Promise<void> };
const cache = (globalThis as typeof globalThis & { mongooseCache?: Cached }).mongooseCache ?? { conn: null, promise: null, indexPromise: undefined };
(globalThis as typeof globalThis & { mongooseCache?: Cached }).mongooseCache = cache;
export async function connectDB() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not configured');
  if (!cache.conn) {
    if (!cache.promise) cache.promise = mongoose.connect(uri, { bufferCommands: false });
    cache.conn = await cache.promise;
  }
  if (!cache.indexPromise) cache.indexPromise = (async()=>{
    const models=await import('./models');
    const payrollCollection=mongoose.connection.db!.collection(models.Payroll.collection.name);
    const collectionExists=await mongoose.connection.db!.listCollections({name:models.Payroll.collection.name},{nameOnly:true}).hasNext();
    if(collectionExists){
      const indexes=await payrollCollection.indexes();
      const legacyUniqueIndex=indexes.find(index=>
        index.unique
        && Object.keys(index.key).sort().join(',')==='employee,month',
      );
      if(legacyUniqueIndex?.name){
        try{
          await payrollCollection.dropIndex(legacyUniqueIndex.name);
        }catch(error){
          if(!(error&&typeof error==='object'&&'code'in error&&error.code===27))throw error;
        }
      }
    }
    await Promise.all([models.Admin.init(),models.Employee.init(),models.Attendance.init(),models.Payroll.init(),models.SalaryTransaction.init(),models.PushSubscription.init(),models.Setting.init()]);
  })().then(()=>undefined);
  await cache.indexPromise;
  return cache.conn;
}
