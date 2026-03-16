import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { MissingServiceRequestsService } from './missing-service-requests.service';
import {
  AddMissingServiceRequestCommentDto,
  CreateMissingServiceRequestDto,
  GetMissingServiceRequestsQueryDto,
  UpdateMissingServiceRequestFoundStatusDto,
} from './dto/missing-service-request.dto';

@Controller('missing-service-requests')
@UseGuards(JwtAuthGuard)
export class MissingServiceRequestsController {
  constructor(private readonly missingServiceRequestsService: MissingServiceRequestsService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.BUYER)
  create(@CurrentUser() user: User, @Body() dto: CreateMissingServiceRequestDto) {
    return this.missingServiceRequestsService.create(user.id, dto);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.BUYER, Role.SELLER)
  getAllForUsers(@Query() query: GetMissingServiceRequestsQueryDto) {
    return this.missingServiceRequestsService.getAllForUsers(query);
  }

  @Get('my')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.BUYER)
  getMy(@CurrentUser() user: User) {
    return this.missingServiceRequestsService.getMyRequests(user.id);
  }

  @Get('admin/all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  getAdminAll(@Query() query: GetMissingServiceRequestsQueryDto) {
    return this.missingServiceRequestsService.getAdminAll(query);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.BUYER, Role.SELLER, Role.ADMIN)
  getOne(@Param('id', ParseIntPipe) id: number) {
    return this.missingServiceRequestsService.getById(id);
  }

  @Patch(':id/found-status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.BUYER)
  updateFoundStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateMissingServiceRequestFoundStatusDto,
    @CurrentUser() user: User,
  ) {
    return this.missingServiceRequestsService.updateFoundStatus(id, dto, user);
  }

  @Post(':id/comments')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER)
  addSellerComment(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AddMissingServiceRequestCommentDto,
    @CurrentUser() user: User,
  ) {
    return this.missingServiceRequestsService.addSellerComment(id, dto, user);
  }
}
