import {BadRequestException} from '@nestjs/common';
import {Type} from 'class-transformer';
import {IsISO8601,IsInt,IsOptional,IsString,Max,MaxLength,Min,Matches,isISO8601,isUUID} from 'class-validator';
export class HistoryQuery {
 @IsISO8601({strict:true}) @MaxLength(64) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/i) from!:string;
 @IsISO8601({strict:true}) @MaxLength(64) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/i) to!:string;
 @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(200) limit?:number;
 @IsOptional() @IsString() @MaxLength(256) before?:string;
}
export function historyParameters(query:HistoryQuery){
 const from=Date.parse(query.from),to=Date.parse(query.to);
 if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>7*86400000)throw new BadRequestException('History requires a positive time range of at most seven days');
 let cursor:{at:string;id:string}|null=null;
 if(query.before)try{
  const value=JSON.parse(Buffer.from(query.before,'base64url').toString('utf8'));
  if(typeof value.at!=='string'||!isISO8601(value.at.replace(' ','T').replace(/([+-]\d{2})$/,'$1:00'),{strict:true,strictSeparator:true})||!Number.isFinite(Date.parse(value.at))||!isUUID(value.id))throw new Error();
  cursor=value;
 }catch{throw new BadRequestException('Invalid history cursor');}
 return {from:query.from,to:query.to,limit:query.limit??100,cursor};
}
export async function readHistory(db:{query:(sql:string,values:unknown[])=>Promise<{rows:any[]}>},table:'trip_locations'|'user_locations',id:string,query:HistoryQuery){
 const parameters=historyParameters(query),key=table==='trip_locations'?'trip_id':'user_id';
 const rows=(await db.query(`SELECT id,${key},latitude,longitude,accuracy_meters,recorded_at::text AS recorded_at
  FROM ${table} WHERE ${key}=$1 AND recorded_at>=$2 AND recorded_at<$3
  AND ($4::timestamptz IS NULL OR (recorded_at,id)<($4::timestamptz,$5::uuid))
  ORDER BY recorded_at DESC,id DESC LIMIT $6`,[id,parameters.from,parameters.to,parameters.cursor?.at??null,parameters.cursor?.id??null,parameters.limit+1])).rows;
 const more=rows.length>parameters.limit,items=rows.slice(0,parameters.limit),last=items[items.length-1];
 return {items,nextCursor:more?Buffer.from(JSON.stringify({at:last.recorded_at,id:last.id})).toString('base64url'):null};
}
