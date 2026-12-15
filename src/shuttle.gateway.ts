import { ConnectedSocket, MessageBody, OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { OnModuleDestroy } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { createHash } from 'node:crypto';
import { Namespace, Socket } from 'socket.io';
import { allowedOrigin } from './security-config';
import { JwtStrategy } from './auth/jwt.strategy';
import { RouteAccessService } from './auth/route-access.service';
import { PgRateLimitStore } from './auth/rate-limit.store';

type Identity=Awaited<ReturnType<JwtStrategy['authenticateToken']>>;
@WebSocketGateway({
  cors:{origin:(origin,callback)=>callback(null,allowedOrigin(origin))},
  allowRequest:(req,callback)=>callback(null,allowedOrigin(req.headers.origin)),
  maxHttpBufferSize:16384,namespace:'/shuttle-stream',
})
export class ShuttleGateway implements OnGatewayInit,OnGatewayConnection,OnGatewayDisconnect,OnModuleDestroy {
  @WebSocketServer() server!:Namespace;
  private sweep?:ReturnType<typeof setInterval>;
  constructor(private readonly identity:JwtStrategy,private readonly access:RouteAccessService,private readonly rates:PgRateLimitStore) {}
  afterInit(server:Namespace) {
    server.use(async(socket,next)=>{
      try {
        // Never accept query-string credentials or infer identity from Origin/IP.
        const user=await this.identity.authenticateToken(socket.handshake.auth?.token);
        const key=createHash('sha256').update(`socket-connect:${user.id}`).digest('hex');
        if((await this.rates.increment(key,60000,60,60000)).isBlocked) throw new Error();
        socket.data.identity=user;
        next();
      } catch { next(new Error('Unauthorized or temporarily unavailable')); }
    });
    this.sweep=setInterval(()=>{void this.revalidateConnections();},5000);
    this.sweep.unref();
  }
  handleConnection(client:Socket) {
    const user=client.data.identity as Identity|undefined;
    if(!user){client.disconnect(true);return;}
    client.data.expiryTimer=setTimeout(()=>client.disconnect(true),Math.max(1,user.exp*1000-Date.now()));
    client.use(async(_packet,next)=>{
      try {
        const key=createHash('sha256').update(`socket-messages:${user.id}`).digest('hex');
        if((await this.rates.increment(key,60000,120,60000)).isBlocked) throw new Error();
        await this.identity.validateIdentity(user.claims,user.tokenHash);
        next();
      } catch { client.disconnect(true);next(new Error('Unauthorized or rate limited')); }
    });
  }
  handleDisconnect(client:Socket) {clearTimeout(client.data.expiryTimer);}
  onModuleDestroy() {if(this.sweep)clearInterval(this.sweep);}
  private entries(clients:Socket[]) {
    return clients.filter(client=>client.data.identity).map(client=>({key:client.id,claims:client.data.identity.claims,tokenHash:client.data.identity.tokenHash}));
  }
  private async revalidateConnections() {
    if(!this.server)return;
    const clients=[...this.server.sockets.values()];
    try {
      const valid=await this.identity.authorizedRecipients(this.entries(clients));
      for(const client of clients)if(!valid.has(client.id))client.disconnect(true);
    } catch {for(const client of clients)client.disconnect(true);}
  }
  @SubscribeMessage('joinRoute')
  async handleJoinRoute(@ConnectedSocket() client:Socket,@MessageBody() routeId:string) {
    try {
      if(typeof routeId!=='string'||!isUUID(routeId)||client.rooms.size>=10)throw new Error();
      await this.access.requireRoute(client.data.identity,routeId);
      await client.join(`route_${routeId}`);
      return {status:'joined',room:`route_${routeId}`};
    } catch {return {status:'error',message:'Route subscription is not permitted'};}
  }
  @SubscribeMessage('leaveRoute')
  async handleLeaveRoute(@ConnectedSocket() client:Socket,@MessageBody() routeId:string) {
    if(typeof routeId==='string'&&isUUID(routeId)) {await client.leave(`route_${routeId}`);return {status:'left',room:`route_${routeId}`};}
    return {status:'error',message:'Invalid route'};
  }
  @SubscribeMessage('joinAllRoutes')
  async handleJoinAll(@ConnectedSocket() client:Socket) {
    if(client.data.identity?.role!=='admin')return {status:'error',message:'Administrator role required'};
    await client.join('admin:all-routes');return {status:'joined',room:'admin:all-routes'};
  }
  private async deliver(event:string,payload:{routeId?:string},volatile:boolean) {
    if(!this.server||!payload.routeId)return;
    const clients=[...this.server.sockets.values()].filter(client=>client.rooms.has(`route_${payload.routeId}`)||
      (client.data.identity?.role==='admin'&&client.rooms.has('admin:all-routes')));
    try {
      // A connected/subscribed socket is NOT proof of current account/session/route access.
      // Recheck all recipients in one SQL query immediately before each sensitive event.
      const valid=await this.identity.authorizedRecipients(this.entries(clients),payload.routeId);
      for(const client of clients) {
        if(!valid.has(client.id)){client.leave(`route_${payload.routeId}`);continue;}
        if(volatile)client.volatile.emit(event,payload);else client.emit(event,payload);
      }
    } catch { /* Database failure fails closed: no sensitive delivery. */ }
  }
  async broadcastLocationUpdate(payload:{tripId:string;routeId?:string;latitude:number;longitude:number;accuracyMeters?:number|null;recordedAt:string}) {
    await this.deliver('shuttle:locationUpdate',payload,true);
  }
  async broadcastTripStatus(payload:{tripId:string;routeId?:string;status:'active'|'completed'|'cancelled'}) {
    await this.deliver('shuttle:statusUpdate',payload,false);
  }
}
