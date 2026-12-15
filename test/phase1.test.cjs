const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
require('reflect-metadata');
const { ConfigService } = require('@nestjs/config');
const { BadRequestException, ForbiddenException, ServiceUnavailableException, Logger } = require('@nestjs/common');
const { JwtStrategy } = require('../dist/auth/jwt.strategy');
const { ApiExceptionFilter } = require('../dist/api-exception.filter');
const { jwtSecret, allowedOrigin } = require('../dist/security-config');
const valid = {sub:'11111111-1111-4111-8111-111111111111',role:'driver',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+7200};
function strategy(rows=[{id:valid.sub}]) {
 let calls=0;
 const instance=new JwtStrategy(new ConfigService({JWT_SECRET:randomBytes(32).toString('hex')}),{query:async()=>{calls++;return {rows};}});
 return {instance,calls:()=>calls};
}
for(const [name,claims] of Object.entries({missingExpiry:{...valid,exp:undefined},missingIssuedAt:{...valid,iat:undefined},fractionalExpiry:{...valid,exp:valid.exp+.5},expired:{...valid,exp:1},futureIssuedAt:{...valid,iat:valid.iat+3600},badUuid:{...valid,sub:'not-a-uuid'},unknownRole:{...valid,role:'root'},empty:null})) {
 test(`JWT claim validation rejects ${name} before querying PostgreSQL`,async()=>{
  const subject=strategy();await assert.rejects(subject.instance.validateIdentity(claims, "test-hash"),/Invalid token/);assert.equal(subject.calls(),0);
 });
}
test('valid token still requires an active matching account',async()=>{
 const denied=strategy([]);await assert.rejects(denied.instance.validateIdentity(valid, "test-hash"),/no longer active/);
 const allowed=strategy();assert.equal((await allowed.instance.validateIdentity(valid, "test-hash")).id,valid.sub);
});
test('strong random JWT secrets accepted; weak and descriptive values rejected',()=>{
 for(let i=0;i<10;i++) assert.equal(jwtSecret(new ConfigService({JWT_SECRET:randomBytes(32).toString('hex')})).length,64);
 for(const value of ['password'.repeat(10),'abc'.repeat(30),'0123456789abcdef'.repeat(4),'This-is-an-example-secret-used-for-testing-1234','\n'+randomBytes(32).toString('hex')]) assert.throws(()=>jwtSecret(new ConfigService({JWT_SECRET:value})));
});
function render(exception) {
 let status,body;
 const response={headersSent:false,status(value){status=value;return this;},json(value){body=value;}};
 new ApiExceptionFilter().catch(exception,{switchToHttp:()=>({getResponse:()=>response})});
 return {status,body};
}
test('API errors preserve validation arrays and authorization statuses',()=>{
 assert.deepEqual(render(new BadRequestException(['invalid capacity'])),{status:400,body:{statusCode:400,message:['invalid capacity'],error:'Bad Request'}});
 assert.equal(render(new ForbiddenException('Not your trip')).status,403);
});
test('unknown/database/server errors never serialize credentials or stack traces',()=>{
 const prior=Logger.prototype.error;Logger.prototype.error=()=>{};
 try {
  for(const error of [new Error('postgresql://internal:DO_NOT_LEAK@host/db'),{code:'23505',detail:'DO_NOT_LEAK',stack:'DO_NOT_LEAK'},new ServiceUnavailableException('DO_NOT_LEAK')]) {
   const result=render(error);assert.ok(!JSON.stringify(result).includes('DO_NOT_LEAK'));assert.equal(result.body.statusCode,result.status);assert.ok(!('stack' in result.body));
  }
 } finally {Logger.prototype.error=prior;}
});
test('parser errors and known database failures map to safe API errors',()=>{
 const prior=Logger.prototype.error;Logger.prototype.error=()=>{};
 try {
  for(const [error,status] of [[{type:'entity.parse.failed'},400],[{type:'entity.too.large'},413],[{code:'23503'},409],[{code:'22P02'},400],[{code:'57014'},503]]) assert.equal(render(error).status,status);
 } finally {Logger.prototype.error=prior;}
});
test('originless is allowed by origin policy but null and deceptive origins are denied',()=>{
 const previous=process.env.ALLOWED_ORIGINS;process.env.ALLOWED_ORIGINS='https://shuttle.example.edu';
 try {assert.equal(allowedOrigin(undefined),true);for(const origin of ['null','https://shuttle.example.edu.evil.test','https://evil.test'])assert.equal(allowedOrigin(origin),false);}
 finally{if(previous===undefined)delete process.env.ALLOWED_ORIGINS;else process.env.ALLOWED_ORIGINS=previous;}
});

test('PDF stream failures cannot become unhandled exceptions or leak paths',()=>{
 const fs=require('node:fs');const { EventEmitter }=require('node:events');
 const { ShuttleController }=require('../dist/shuttle.controller');
 const originalExists=fs.existsSync,originalStream=fs.createReadStream;
 const stream=new EventEmitter();stream.pipe=()=>{};
 fs.existsSync=()=>true;fs.createReadStream=()=>stream;
 let status,body;
 const response={headersSent:false,setHeader(){},removeHeader(){},status(value){status=value;return this;},json(value){body=value;}};
 try {
  new ShuttleController({},{}).getSchedulePdf(response);
  stream.emit('error',new Error('/private/DO_NOT_LEAK'));
  assert.equal(status,503);assert.equal(body.statusCode,503);assert.ok(!JSON.stringify(body).includes('DO_NOT_LEAK'));
 } finally {fs.existsSync=originalExists;fs.createReadStream=originalStream;}
});
