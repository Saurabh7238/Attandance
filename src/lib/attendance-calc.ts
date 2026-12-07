const NO_OT_STATUSES=new Set(['Absent','Leave','Weekly Off','Holiday','Not Marked']);
export function overtimeHours(workplaceHours:number,thresholdHours=9,status='Present'){if(NO_OT_STATUSES.has(status))return 0;return Math.round(Math.max(0,workplaceHours-thresholdHours)*100)/100}
