import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Favorite } from './entities/favorite.entity';

@Injectable()
export class FavoritesService {
  constructor(
    @InjectRepository(Favorite)
    private favoritesRepo: Repository<Favorite>,
  ) {}

  /** Toggle favorite: add if not exists, remove if exists. Returns { favorited: boolean } */
  async toggle(userId: number, serviceId: number): Promise<{ favorited: boolean }> {
    const existing = await this.favoritesRepo.findOne({
      where: { userId, serviceId },
    });

    if (existing) {
      await this.favoritesRepo.remove(existing);
      return { favorited: false };
    }

    const fav = this.favoritesRepo.create({ userId, serviceId });
    await this.favoritesRepo.save(fav);
    return { favorited: true };
  }

  /** Get all favorites for a user (with service + seller populated) */
  async findAllByUser(userId: number): Promise<Favorite[]> {
    return this.favoritesRepo.find({
      where: { userId },
      relations: ['service', 'service.seller', 'service.category'],
      order: { createdAt: 'DESC' },
    });
  }

  /** Check if a specific service is favorited by user */
  async isFavorited(userId: number, serviceId: number): Promise<boolean> {
    const count = await this.favoritesRepo.count({
      where: { userId, serviceId },
    });
    return count > 0;
  }

  /** Check multiple services at once (returns set of favorited serviceIds) */
  async checkMany(userId: number, serviceIds: number[]): Promise<number[]> {
    if (!serviceIds.length) return [];
    const favs = await this.favoritesRepo.find({
      where: serviceIds.map((sid) => ({ userId, serviceId: sid })),
      select: ['serviceId'],
    });
    return favs.map((f) => f.serviceId);
  }
}
