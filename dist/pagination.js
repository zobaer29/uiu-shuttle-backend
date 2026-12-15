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
exports.ListQuery = void 0;
exports.listPage = listPage;
const common_1 = require("@nestjs/common");
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
class ListQuery {
    limit;
    after;
}
exports.ListQuery = ListQuery;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Type)(() => Number),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(200),
    __metadata("design:type", Number)
], ListQuery.prototype, "limit", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsUUID)(),
    __metadata("design:type", String)
], ListQuery.prototype, "after", void 0);
async function listPage(query, sql, values, page, response) {
    if (page.after && !page.limit)
        throw new common_1.BadRequestException('A cursor requires an explicit page limit');
    const limit = page.limit ?? 1000;
    const rows = (await query(`SELECT * FROM (${sql}) listing WHERE ($${values.length + 1}::uuid IS NULL OR listing.id>$${values.length + 1}) ORDER BY listing.id LIMIT $${values.length + 2}`, [...values, page.after ?? null, limit + 1])).rows;
    if (!page.limit && rows.length > limit)
        throw new common_1.PayloadTooLargeException('Directory exceeds legacy response limit; use limit (1-200) and after cursor pagination');
    const more = rows.length > limit, next = more ? rows[limit - 1].id : null;
    if (response && page.limit) {
        response.setHeader('X-Next-Cursor', next ?? '');
        response.setHeader('Cache-Control', 'no-store');
    }
    return more ? rows.slice(0, limit) : rows;
}
//# sourceMappingURL=pagination.js.map