import {BadRequestException,PayloadTooLargeException} from '@nestjs/common';
import {Type} from 'class-transformer';
import {IsInt,IsOptional,IsUUID,Max,Min} from 'class-validator';
import type {Response} from 'express';
export class ListQuery {
 @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(200) limit?:number;
 @IsOptional() @IsUUID() after?:string;
}
export async function listPage(query:(sql:string,values:unknown[])=>Promise<{rows:any[]}>,sql:string,values:unknown[],page:ListQuery,response?:Response){
 if(page.after&&!page.limit)throw new BadRequestException('A cursor requires an explicit page limit');
 const limit=page.limit??1000;
 const rows=(await query(`SELECT * FROM (${sql}) listing WHERE ($${values.length+1}::uuid IS NULL OR listing.id>$${values.length+1}) ORDER BY listing.id LIMIT $${values.length+2}`,[...values,page.after??null,limit+1])).rows;
 if(!page.limit&&rows.length>limit)throw new PayloadTooLargeException('Directory exceeds legacy response limit; use limit (1-200) and after cursor pagination');
 const more=rows.length>limit,next=more?rows[limit-1].id:null;
 if(response&&page.limit){response.setHeader('X-Next-Cursor',next??'');response.setHeader('Cache-Control','no-store');}
 return more?rows.slice(0,limit):rows;
}
