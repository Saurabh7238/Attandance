import { revalidateTag } from 'next/cache';

export const REPORT_CACHE_TAG = 'reports';

export function invalidateReportCache() {
  revalidateTag(REPORT_CACHE_TAG, { expire: 0 });
}
