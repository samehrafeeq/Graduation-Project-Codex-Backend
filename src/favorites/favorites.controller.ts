import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  UseGuards,
  Request,
  ParseIntPipe,
} from '@nestjs/common';
import { FavoritesService } from './favorites.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';

@Controller('favorites')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.BUYER, Role.SELLER)
export class FavoritesController {
  constructor(private readonly favoritesService: FavoritesService) {}

  /** POST /api/favorites/:serviceId — toggle favorite */
  @Post(':serviceId')
  async toggle(
    @Request() req,
    @Param('serviceId', ParseIntPipe) serviceId: number,
  ) {
    return this.favoritesService.toggle(req.user.id, serviceId);
  }

  /** GET /api/favorites — list user favorites */
  @Get()
  async findAll(@Request() req) {
    return this.favoritesService.findAllByUser(req.user.id);
  }

  /** GET /api/favorites/check/:serviceId — check single */
  @Get('check/:serviceId')
  async check(
    @Request() req,
    @Param('serviceId', ParseIntPipe) serviceId: number,
  ) {
    const favorited = await this.favoritesService.isFavorited(
      req.user.id,
      serviceId,
    );
    return { favorited };
  }

  /** POST /api/favorites/check-many — check multiple serviceIds */
  @Post('check-many')
  async checkMany(@Request() req, @Body() body: { serviceIds: number[] }) {
    const ids = await this.favoritesService.checkMany(
      req.user.id,
      body.serviceIds || [],
    );
    return { favoritedIds: ids };
  }
}
