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
  if (!cache.indexPromise) cache.indexPromise = (async()=>{const models=await import('./models');await Promise.all([models.Admin.init(),models.Employee.init(),models.Attendance.init(),models.Payroll.init(),models.SalaryTransaction.init(),models.Setting.init()])})().then(()=>undefined);
  await cache.indexPromise;
  return cache.conn;
}
