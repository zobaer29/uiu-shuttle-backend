import { ForbiddenException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database.service';
@Injectable()
export class RouteAccessService {
  constructor(private readonly database:DatabaseService) {}
  async requireRoute(user:{id:string;role:string},routeId:string) {
    const result=await this.database.query(`SELECT id FROM routes r WHERE r.id=$1 AND (
      $2='admin' OR ($2='student' AND r.is_active) OR
      ($2='driver' AND EXISTS(SELECT 1 FROM trips t WHERE t.route_id=r.id AND t.driver_id=$3 AND t.status='active')))`,[routeId,user.role,user.id]);
    if(!result.rows[0]) throw new ForbiddenException('Route subscription is not permitted');
  }
  async requireTrip(user:{id:string;role:string},tripId:string) {
    const result=await this.database.query(`SELECT t.id FROM trips t JOIN routes r ON r.id=t.route_id WHERE t.id=$1 AND (
      $2='admin' OR (t.status='active' AND (($2='student' AND r.is_active) OR ($2='driver' AND t.driver_id=$3))))`,[tripId,user.role,user.id]);
    if(!result.rows[0]) throw new ForbiddenException('Trip access is not permitted');
  }
}
