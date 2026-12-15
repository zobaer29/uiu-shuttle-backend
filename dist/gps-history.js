"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.HistoryQuery = void 0;
exports.historyParameters = historyParameters;
exports.readHistory = readHistory;
const common_1 = require("@nestjs/common");
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
class HistoryQuery {
    from;
    to;
    limit;
    before;
}
exports.HistoryQuery = HistoryQuery;
__decorate([
    (0, class_validator_1.IsISO8601)({ strict: true }),
    (0, class_validator_1.MaxLength)(64),
    (0, class_validator_1.Matches)(/T.*(?:Z|[+-]\d{2}:\d{2})$/i),
    __metadata("design:type", String)
], HistoryQuery.prototype, "from", void 0);
__decorate([
    (0, class_validator_1.IsISO8601)({ strict: true }),
    (0, class_validator_1.MaxLength)(64),
    (0, class_validator_1.Matches)(/T.*(?:Z|[+-]\d{2}:\d{2})$/i),
    __metadata("design:type", String)
], HistoryQuery.prototype, "to", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Type)(() => Number),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(200),
    __metadata("design:type", Number)
], HistoryQuery.prototype, "limit", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(256),
    __metadata("design:type", String)
], HistoryQuery.prototype, "before", void 0);
function historyParameters(query) {
    const from = Date.parse(query.from), to = Date.parse(query.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 7 * 86400000)
        throw new common_1.BadRequestException('History requires a positive time range of at most seven days');
    let cursor = null;
    if (query.before)
        try {
            const value = JSON.parse(Buffer.from(query.before, 'base64url').toString('utf8'));
            if (typeof value.at !== 'string' || !(0, class_validator_1.isISO8601)(value.at.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'), { strict: true, strictSeparator: true }) || !Number.isFinite(Date.parse(value.at)) || !(0, class_validator_1.isUUID)(value.id))
                throw new Error();
            cursor = value;
        }
        catch {
            throw new common_1.BadRequestException('Invalid history cursor');
        }
    return { from: query.from, to: query.to, limit: query.limit ?? 100, cursor };
}
async function readHistory(db, table, id, query) {
    const parameters = historyParameters(query), key = table === 'trip_locations' ? 'trip_id' : 'user_id';
    const rows = (await db.query(`SELECT id,${key},latitude,longitude,accuracy_meters,recorded_at::text AS recorded_at
  FROM ${table} WHERE ${key}=$1 AND recorded_at>=$2 AND recorded_at<$3
  AND ($4::timestamptz IS NULL OR (recorded_at,id)<($4::timestamptz,$5::uuid))
  ORDER BY recorded_at DESC,id DESC LIMIT $6`, [id, parameters.from, parameters.to, parameters.cursor?.at ?? null, parameters.cursor?.id ?? null, parameters.limit + 1])).rows;
    const more = rows.length > parameters.limit, items = rows.slice(0, parameters.limit), last = items[items.length - 1];
    return { items, nextCursor: more ? Buffer.from(JSON.stringify({ at: last.recorded_at, id: last.id })).toString('base64url') : null };
}
//# sourceMappingURL=gps-history.js.map