const {test}=require('node:test');
const assert=require('node:assert/strict');
const proxyaddr=require('proxy-addr');
const {trustedProxies}=require('../dist/security-config');
test('proxy trust is explicit, narrow, and stops at the nearest untrusted hop',()=>{
 const old=process.env.TRUSTED_PROXIES;
 try{
  delete process.env.TRUSTED_PROXIES;assert.equal(trustedProxies(),false);
  for(const value of ['true','1','loopback','0.0.0.0/0','10.0.0.0/8','::/0','2001:db8::/32','127.0.0.1,','127.0.0.1/33']){
   process.env.TRUSTED_PROXIES=value;assert.throws(()=>trustedProxies());
  }
  process.env.TRUSTED_PROXIES='127.0.0.1/32,2001:db8:1::/64';
  const trust=proxyaddr.compile(trustedProxies());
  const request={socket:{remoteAddress:'127.0.0.1'},headers:{'x-forwarded-for':'192.0.2.66, 198.51.100.2'}};
  assert.equal(proxyaddr(request,trust),'198.51.100.2');
  request.socket.remoteAddress='203.0.113.3';assert.equal(proxyaddr(request,trust),'203.0.113.3');
 }finally{if(old===undefined)delete process.env.TRUSTED_PROXIES;else process.env.TRUSTED_PROXIES=old;}
});
