import { Injectable, NotFoundException } from '@nestjs/common';
import { PostViewDto } from '../../dto/post/post-view.dto';
import { LikeStatus } from '../../domain/like/like.entity';
import { GetPostsQueryParams } from '../../dto/post/get-posts-query-params.input-dto';
import { PaginatedViewDto } from '../../../../core/dto/base.paginated.view-dto';
import { DataSource, Repository } from 'typeorm';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Post } from '../../domain/post/post.entity';

@Injectable()
export class PostsQueryRepository {
  constructor(
    @InjectDataSource() private dataSource: DataSource,

    @InjectRepository(Post)
    private readonly postRepo: Repository<Post>,
  ) {}

  async findByIdOrNotFoundFail(id: string): Promise<PostViewDto> {
    const post = await this.postRepo
      .createQueryBuilder('p')
      .leftJoin('p.blog', 'b')
      .select('p.id', 'id')
      .addSelect('p.title', 'title')
      .addSelect('p.shortDescription', 'shortDescription')
      .addSelect('p.content', 'content')
      .addSelect('p.blogId', 'blogId')
      .addSelect('p.createdAt', 'createdAt')
      .addSelect('b.name', 'blogName')
      .where('p.id = :id', { id: Number(id) })
      .getRawOne();

    if (!post) {
      throw new NotFoundException('blog not found');
    }

    // const [likes] = await this.dataSource.query(
    //   `
    //   SELECT
    //   COUNT(*) FILTER (WHERE status = 'Like')::int AS likes_count,
    //   COUNT(*) FILTER (WHERE status = 'Dislike')::int AS dislikes_count
    //   FROM likes
    //   WHERE parent_id = $1 AND parent_type = 'post';`,
    //   [Number(id)],
    // );

    // const newest_likes = await this.dataSource.query(
    //   `
    //   SELECT
    //   l.created_at AS "addedAt",
    //   l.user_id::text AS "userId",
    //   u.login AS "login"
    //   FROM likes l
    //   JOIN users u ON l.user_id = u.id
    //   WHERE l.parent_id = $1 AND l.parent_type = 'post' AND l.status = 'Like'
    //   ORDER BY l.created_at DESC
    //   LIMIT 3;`,
    //   [Number(id)],
    // );

    return {
      id: post.id.toString(),
      title: post.title,
      shortDescription: post.shortDescription,
      content: post.content,
      blogId: post.blogId.toString(),
      blogName: post.blogName,
      createdAt: post.createdAt,
      extendedLikesInfo: {
        likesCount: 0,
        dislikesCount: 0,
        newestLikes: [],
        myStatus: LikeStatus.None,
        // likesCount: likes.likes_count,
        // dislikesCount: likes.dislikes_count,
        // newestLikes: newest_likes,
        // myStatus: LikeStatus.None,
      },
    };
  }

  async getAll(
    query: GetPostsQueryParams,
    blogId?: string,
  ): Promise<PaginatedViewDto<PostViewDto[]>> {
    // 1. Создаем QueryBuilder и джоиним блог для получения имени
    const qb = this.dataSource
      .getRepository(Post)
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.blog', 'b');

    // 2. Фильтрация только по blogId, если он передан
    if (blogId) {
      qb.andWhere('p.blogId = :blogId', { blogId: Number(blogId) });
    }

    // 3. Настройка сортировки
    const sortFieldMap: Record<string, string> = {
      title: 'p.title',
      blogName: 'b.name',
      createdAt: 'p.createdAt',
    };

    const sortBy = sortFieldMap[query.sortBy] ?? 'p.createdAt';
    const direction = query.sortDirection.toUpperCase() as 'ASC' | 'DESC';

    // Используем чистые пути p.title или b.name, чтобы не ломать парсер TypeORM
    qb.orderBy(sortBy, direction);
    qb.addOrderBy('p.id', 'ASC'); // Для стабильности пагинации

    // 4. Пагинация
    qb.skip(query.calculateSkip());
    qb.take(query.pageSize);

    // 5. Получаем данные и общее количество
    const [posts, totalCount] = await qb.getManyAndCount();

    // 6. Маппинг под твой PostViewDto.mapToView
    const items = posts.map((post) => {
      return PostViewDto.mapToView({
        id: post.id,
        title: post.title,
        shortDescription: post.shortDescription,
        content: post.content,
        blogId: post.blogId,
        blogName: post.blog?.name || '', // Маппер ждет это поле здесь
        createdAt: post.createdAt,
        likesCount: 0,
        dislikesCount: 0,
        newestLikes: [],
      });
    });

    // 7. Формируем итоговый объект пагинации
    return PaginatedViewDto.mapToView({
      items,
      totalCount,
      page: query.pageNumber,
      size: query.pageSize,
    });
  }
}
