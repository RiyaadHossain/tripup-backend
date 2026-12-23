import { Injectable } from '@nestjs/common';
import { Prisma, TaskStatus, TaskPriority } from 'generated/src/prisma/client';
import { PrismaService } from 'src/database/prisma/prisma.service';
import {
  MILESTONE_CODE_PREFIX,
  parseCodeNumber,
  TASK_CODE_PREFIX,
} from '../utils/task-access.util';

/** Default include shape — used consistently across find operations. */
const TASK_INCLUDE = {
  assignees: {
    include: {
      user: { select: { id: true, name: true, email: true } },
    },
  },
  milestone: { select: { id: true, number: true, name: true } },
  department: { select: { id: true, name: true, icon: true } },
  parent: { select: { id: true, number: true, title: true } },
  children: {
    select: {
      id: true,
      number: true,
      title: true,
      status: true,
      priority: true,
      deadline: true,
    },
  },
  addedBy: { select: { id: true, name: true, email: true } },
} satisfies Prisma.TaskInclude;

export interface TaskQueryFilter {
  search?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  milestoneId?: string;
  departmentId?: string;
  assigneeId?: string;
  assigneeIds?: string[];
  addedById?: string;
  /** null means top-level tasks only. */
  parentId?: string | null;
}

@Injectable()
export class TaskRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: Prisma.TaskCreateInput) {
    return this.prisma.task.create({ data, include: TASK_INCLUDE });
  }

  /** Creates every task, or none if one fails. */
  async createMany(list: Prisma.TaskCreateInput[]) {
    return this.prisma.$transaction(
      list.map((data) =>
        this.prisma.task.create({ data, include: TASK_INCLUDE }),
      ),
    );
  }

  async findMany(filter: TaskQueryFilter, skip: number, take: number) {
    const where = this.buildWhere(filter);

    const [data, total] = await Promise.all([
      this.prisma.task.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: TASK_INCLUDE,
      }),
      this.prisma.task.count({ where }),
    ]);

    return { data, total };
  }

  async findById(id: string) {
    return this.prisma.task.findUnique({
      where: { id },
      include: TASK_INCLUDE,
    });
  }

  async findListing() {
    return this.prisma.task.findMany({
      orderBy: { number: 'asc' },
      select: { id: true, number: true, title: true },
    });
  }

  async update(id: string, data: Prisma.TaskUpdateInput) {
    return this.prisma.task.update({
      where: { id },
      data,
      include: TASK_INCLUDE,
    });
  }

  async delete(id: string) {
    return this.prisma.task.delete({ where: { id } });
  }

  // ---------------------------------------------------------------------------
  // Comments
  // ---------------------------------------------------------------------------

  async createComment(data: Prisma.TaskCommentCreateInput) {
    return this.prisma.taskComment.create({
      data,
      include: {
        author: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async findComments(taskId: string, skip: number, take: number) {
    const where: Prisma.TaskCommentWhereInput = { taskId };
    const [items, total] = await Promise.all([
      this.prisma.taskComment.findMany({
        where,
        skip,
        take,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          author: { select: { id: true, name: true, email: true } },
        },
      }),
      this.prisma.taskComment.count({ where }),
    ]);

    return { items, total };
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private buildWhere(filter: TaskQueryFilter): Prisma.TaskWhereInput {
    const where: Prisma.TaskWhereInput = {};

    if (filter.search) {
      where.OR = [
        { title: { contains: filter.search, mode: 'insensitive' } },
        { description: { contains: filter.search, mode: 'insensitive' } },
      ];
      // "TASK-42" finds that task; "MS-7" finds the tasks in that milestone.
      const taskNo = parseCodeNumber(filter.search, TASK_CODE_PREFIX);
      if (taskNo) where.OR.push({ number: taskNo });
      const msMatch = /^ms[-\s]?\d+$/i.test(filter.search.trim());
      const msNo = msMatch
        ? parseCodeNumber(filter.search, MILESTONE_CODE_PREFIX)
        : null;
      if (msNo) where.OR.push({ milestone: { number: msNo } });
    }
    if (filter.status) where.status = filter.status;
    if (filter.priority) where.priority = filter.priority;
    if (filter.milestoneId) where.milestoneId = filter.milestoneId;
    if (filter.departmentId) where.departmentId = filter.departmentId;
    if (filter.parentId !== undefined) where.parentId = filter.parentId ?? null;
    if (filter.addedById) where.addedById = filter.addedById;

    // Each assignee condition is its own AND clause so they combine.
    const and: Prisma.TaskWhereInput[] = [];
    if (filter.assigneeId) {
      and.push({ assignees: { some: { userId: filter.assigneeId } } });
    }
    if (filter.assigneeIds) {
      and.push({ assignees: { some: { userId: { in: filter.assigneeIds } } } });
    }
    if (and.length) where.AND = and;

    return where;
  }
}
