import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { NotificationType, Prisma } from 'generated/src/prisma/client';
import { PrismaService } from 'src/database/prisma/prisma.service';
import { UserActivityService } from 'src/modules/user-activity/user-activity.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { MailService } from 'src/modules/mail/mail.service';
import { TaskRepository } from '../repositories/task.repository';
import { CreateSeparateTasksDto, CreateTaskDto } from '../dto/create-task.dto';
import { UpdateTaskDto } from '../dto/update-task.dto';
import { QueryTasksDto } from '../dto/query-tasks.dto';
import { UpdateTaskStatusDto } from '../dto/update-task-status.dto';
import { CreateTaskCommentDto } from '../dto/create-task-comment.dto';
import { QueryTaskCommentsDto } from '../dto/query-task-comments.dto';
import {
  extractMentionsFromHtml,
  hasVisibleContent,
  sanitizeRichContent,
  validateMentionCorrespondence,
} from '../utils/task-html.util';
import {
  milestoneCode,
  taskAccess,
  taskCode,
  type TaskActor,
} from '../utils/task-access.util';

const STATUS_LABELS: Record<string, string> = {
  TO_DO: 'To Do',
  IN_PROGRESS: 'In Progress',
  IN_REVIEW: 'In Review',
  DONE: 'Done',
};

/** Plain names for the fields an edit can change, used in notifications. */
const FIELD_LABELS: Record<string, string> = {
  title: 'title',
  description: 'description',
  priority: 'priority',
  status: 'status',
  deadline: 'due date',
  attachment: 'attachment',
  milestoneId: 'milestone',
  departmentId: 'department',
  parentId: 'parent task',
  assignees: 'assignees',
};

const isoOrNull = (d?: Date | string | null) =>
  d ? new Date(d).toISOString() : null;

/** "title", "title and priority", "title, priority and due date". */
const listOf = (items: string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/**
 * Keeps Task.completedAt in step with status transitions so completion
 * trends reflect when work was actually finished, not a later edit.
 */
function completionPatch(
  from: string,
  to: string | undefined,
): { completedAt?: Date | null } {
  if (!to || to === from) return {};
  if (to === 'DONE') return { completedAt: new Date() };
  if (from === 'DONE') return { completedAt: null };
  return {};
}

@Injectable()
export class TasksService {
  constructor(
    private readonly repository: TaskRepository,
    private readonly activityService: UserActivityService,
    private readonly notificationsService: NotificationsService,
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
  ) {}

  /** Emails people newly assigned to a task (never the person assigning). */
  private emailAssignees(
    task: {
      id: string;
      number?: number | null;
      title: string;
      priority?: string | null;
      deadline?: Date | null;
      milestone?: { name: string } | null;
    },
    userIds: string[],
    actorId?: string | null,
  ) {
    const ids = userIds.filter((id) => id && id !== actorId);
    if (!ids.length) return;
    void (async () => {
      const [users, actor] = await Promise.all([
        this.prisma.user.findMany({
          where: { id: { in: ids } },
          select: { email: true, name: true },
        }),
        actorId
          ? this.prisma.user.findUnique({
              where: { id: actorId },
              select: { name: true },
            })
          : null,
      ]);
      for (const u of users) {
        await this.mailService.sendTaskAssignedEmail(u.email, {
          name: u.name,
          assignerName: actor?.name ?? 'Someone',
          taskId: task.id,
          code: taskCode(task.number),
          title: task.title,
          priority: task.priority,
          deadline: task.deadline,
          milestone: task.milestone?.name ?? null,
        });
      }
    })().catch((err) =>
      console.error('[TasksService] Assignment email error:', err),
    );
  }

  /**
   * Transforms raw database task into standard frontend response shape.
   */
  private formatTaskResponse(task: any, actor?: TaskActor | null) {
    if (!task) return null;

    let assignees: { id: string; name: string; email: string }[] = [];
    if (Array.isArray(task.assignees)) {
      assignees = task.assignees.map((a: any) => {
        if (a && a.user) {
          return {
            id: a.user.id,
            name: a.user.name,
            email: a.user.email,
          };
        }
        return {
          id: a.id || a.userId,
          name: a.name || '',
          email: a.email || '',
        };
      });
    }

    const subTasks = (task.children || []).map((c: any) => ({
      ...c,
      code: taskCode(c.number),
    }));
    const parentTask = task.parent
      ? { ...task.parent, code: taskCode(task.parent.number) }
      : null;
    const milestone = task.milestone
      ? { ...task.milestone, code: milestoneCode(task.milestone.number) }
      : null;
    const createdBy = task.addedBy
      ? {
          id: task.addedBy.id,
          name: task.addedBy.name,
          email: task.addedBy.email,
        }
      : null;

    return {
      id: task.id,
      number: task.number ?? null,
      code: taskCode(task.number),
      title: task.title,
      description: task.description ?? null,
      descriptionFormat: task.descriptionFormat || 'plain',
      mentionedUserIds: task.mentionedUserIds || [],
      status: task.status,
      priority: task.priority,
      deadline: task.deadline ? new Date(task.deadline).toISOString() : null,
      attachment: task.attachment ?? null,
      assignees,
      milestoneId: task.milestoneId ?? null,
      milestone,
      departmentId: task.departmentId ?? null,
      department: task.department ?? null,
      parentId: task.parentId ?? null,
      parentTask,
      subTasks,
      subTaskCount: subTasks.length,
      createdBy,
      createdAt: task.createdAt ? new Date(task.createdAt).toISOString() : null,
      updatedAt: task.updatedAt ? new Date(task.updatedAt).toISOString() : null,
      /** What the signed-in user may do with this task. */
      access: taskAccess(task, actor),
      // Backward-compatible properties
      parent: parentTask,
      children: subTasks,
      addedBy: createdBy,
    };
  }

  // ---------------------------------------------------------------------------
  // Create
  // ---------------------------------------------------------------------------

  async create(dto: CreateTaskDto, userId: string, actor?: TaskActor) {
    const assigneeIds = dto.assigneeIds ?? [];
    const { data, mentionedIds } = await this.buildTask(dto, userId);
    const task = await this.repository.create({
      ...data,
      ...this.assigneesInput(assigneeIds),
    });
    this.announceCreated(task, userId, assigneeIds);
    this.announceMentions(task, userId, mentionedIds, assigneeIds);
    return this.formatTaskResponse(task, actor);
  }

  /** The same task once per assignee, each with only that person on it. */
  async createSeparate(
    dto: CreateSeparateTasksDto,
    userId: string,
    actor?: TaskActor,
  ) {
    const assigneeIds = [...new Set(dto.assigneeIds)];
    const { data, mentionedIds } = await this.buildTask(dto, userId);
    const tasks = await this.repository.createMany(
      assigneeIds.map((id) => ({ ...data, ...this.assigneesInput([id]) })),
    );
    tasks.forEach((task, i) =>
      this.announceCreated(task, userId, [assigneeIds[i]]),
    );
    // Everyone mentioned hears about it once: on their own copy if they have
    // one, otherwise on the first.
    const others = mentionedIds.filter((id) => !assigneeIds.includes(id));
    this.announceMentions(tasks[0], userId, others, []);
    tasks.forEach((task, i) => {
      if (mentionedIds.includes(assigneeIds[i]))
        this.announceMentions(task, userId, [assigneeIds[i]], []);
    });
    return tasks.map((task) => this.formatTaskResponse(task, actor));
  }

  private assigneesInput(
    ids: string[],
  ): Pick<Prisma.TaskCreateInput, 'assignees'> {
    if (!ids.length) return {};
    return {
      assignees: { create: ids.map((id) => ({ user: { connect: { id } } })) },
    };
  }

  /** Checks and cleans a new task's content. Leaves out who it's assigned to. */
  private async buildTask(dto: CreateTaskDto, userId: string) {
    const {
      assigneeIds: _, // eslint-disable-line @typescript-eslint/no-unused-vars
      milestoneId,
      departmentId,
      parentId,
      deadline,
      attachment,
      description,
      descriptionFormat,
      mentionedUserIds,
      ...rest
    } = dto;

    const format = descriptionFormat === 'html' ? 'html' : 'plain';
    let sanitizedDescription = description ?? null;
    let verifiedMentionIds: string[] = [];

    if (format === 'html' && description) {
      sanitizedDescription = sanitizeRichContent(description);
      const htmlMentions = extractMentionsFromHtml(sanitizedDescription);
      verifiedMentionIds = validateMentionCorrespondence(
        mentionedUserIds,
        htmlMentions,
      );

      if (verifiedMentionIds.length > 0) {
        const count = await this.prisma.user.count({
          where: { id: { in: verifiedMentionIds } },
        });
        if (count !== verifiedMentionIds.length) {
          throw new BadRequestException('Invalid mention target');
        }
      }
    }

    const data: Prisma.TaskCreateInput = {
      ...rest,
      ...(rest.status === 'DONE' && { completedAt: new Date() }),
      description: sanitizedDescription,
      descriptionFormat: format,
      mentionedUserIds: verifiedMentionIds,
      ...(deadline && { deadline: new Date(deadline) }),
      ...(attachment && { attachment: attachment as Prisma.InputJsonValue }),
      ...(milestoneId && { milestone: { connect: { id: milestoneId } } }),
      ...(departmentId && { department: { connect: { id: departmentId } } }),
      ...(parentId && { parent: { connect: { id: parentId } } }),
      addedBy: userId ? { connect: { id: userId } } : undefined,
    };

    return { data, mentionedIds: verifiedMentionIds };
  }

  /** Logs a new task and tells the people it's assigned to. */
  private announceCreated(
    task: Awaited<ReturnType<TaskRepository['create']>>,
    userId: string,
    assigneeIds: string[],
  ) {
    this.activityService.log('CREATE', 'tasks', userId, {
      id: task.id,
      name: task.title,
    });

    // Notify assignees (excluding creator)
    if (assigneeIds.length) {
      this.notificationsService
        .notifyTaskAssigned({
          taskId: task.id,
          taskTitle: this.label(task),
          assignerId: userId,
          assigneeIds,
        })
        .catch((err) =>
          console.error('[TasksService] Notification error:', err),
        );
    }

    if (assigneeIds.length) this.emailAssignees(task, assigneeIds, userId);
  }

  private announceMentions(
    task: { id: string; number?: number | null; title: string },
    userId: string,
    mentionedIds: string[],
    assigneeIds: string[],
  ) {
    if (mentionedIds.length > 0) {
      this.notificationsService
        .notifyTaskMention({
          taskId: task.id,
          taskTitle: this.label(task),
          actorId: userId,
          commentId: null,
          mentionedUserIds: mentionedIds,
          creatorId: userId,
          assigneeIds,
        })
        .catch((err) =>
          console.error('[TasksService] Mention notification error:', err),
        );
    }
  }

  /** "TASK-12 Title", for notification text. */
  private label(task: { number?: number | null; title: string }) {
    const code = taskCode(task.number);
    return code ? `${code} ${task.title}` : task.title;
  }

  /**
   * Everyone involved in a task: its creator, assignees (current and, when
   * given, previous), people mentioned in its description, and everyone who
   * has commented on it.
   */
  private async involvedUserIds(
    task: {
      id: string;
      addedById?: string | null;
      mentionedUserIds?: string[] | null;
      assignees: { user: { id: string } }[];
    },
    extra: string[] = [],
  ) {
    const commenters = await this.prisma.taskComment.findMany({
      where: { taskId: task.id },
      distinct: ['authorId'],
      select: { authorId: true },
    });
    return new Set<string>(
      [
        task.addedById,
        ...task.assignees.map((a) => a.user.id),
        ...(task.mentionedUserIds ?? []),
        ...commenters.map((c) => c.authorId),
        ...extra,
      ].filter((id): id is string => !!id),
    );
  }

  private assertAccess(
    task: Parameters<typeof taskAccess>[0],
    actor: TaskActor | undefined,
    need: 'canEdit' | 'canChangeStatus' | 'canDelete',
  ) {
    if (!actor) return; // internal callers
    if (taskAccess(task, actor)[need]) return;
    const what = {
      canEdit:
        'Only the task creator or someone allowed to manage all tasks can edit this task',
      canChangeStatus:
        'Only the task creator, its assignees or someone allowed to manage all tasks can change its status',
      canDelete:
        'Only the task creator or someone allowed to delete all tasks can delete this task',
    }[need];
    throw new ForbiddenException(what);
  }

  // ---------------------------------------------------------------------------
  // Read
  // ---------------------------------------------------------------------------

  async findAll(query: QueryTasksDto, actor?: TaskActor) {
    const {
      page,
      limit,
      search,
      status,
      priority,
      milestoneId,
      departmentId,
      assigneeId,
      assigneeIds,
      addedById,
      parentId,
    } = query;
    const skip = (page - 1) * limit;

    const { data, total } = await this.repository.findMany(
      {
        search,
        status,
        priority,
        milestoneId,
        departmentId,
        assigneeId,
        assigneeIds,
        addedById,
        parentId,
      },
      skip,
      limit,
    );

    return {
      data: data.map((t) => this.formatTaskResponse(t, actor)),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findOne(id: string, actor?: TaskActor) {
    const task = await this.repository.findById(id);
    if (!task) throw new NotFoundException('Task not found');
    return this.formatTaskResponse(task, actor);
  }

  async findListing() {
    const tasks = await this.repository.findListing();

    return tasks.map((t) => ({
      label: this.label(t),
      value: t.id,
    }));
  }

  // ---------------------------------------------------------------------------
  // Update
  // ---------------------------------------------------------------------------

  async update(
    id: string,
    dto: UpdateTaskDto,
    userId?: string,
    actor?: TaskActor,
  ) {
    const existing = await this.repository.findById(id);
    if (!existing) throw new NotFoundException('Task not found');

    // A status-only edit needs the status right; anything else needs edit.
    const fields = Object.keys(dto).filter(
      (k) => (dto as Record<string, unknown>)[k] !== undefined,
    );
    const statusOnly = fields.length > 0 && fields.every((k) => k === 'status');
    this.assertAccess(
      existing,
      actor,
      statusOnly ? 'canChangeStatus' : 'canEdit',
    );

    const {
      assigneeIds,
      milestoneId,
      departmentId,
      parentId,
      deadline,
      attachment,
      description,
      descriptionFormat,
      mentionedUserIds,
      ...rest
    } = dto;

    let finalDescription = existing.description;
    let finalFormat = existing.descriptionFormat || 'plain';
    let finalMentionedUserIds = existing.mentionedUserIds || [];
    let newlyAddedMentions: string[] = [];

    if (description !== undefined) {
      finalFormat =
        descriptionFormat !== undefined
          ? descriptionFormat
          : existing.descriptionFormat || 'plain';

      if (finalFormat === 'html' && description) {
        finalDescription = sanitizeRichContent(description);
        const htmlMentions = extractMentionsFromHtml(finalDescription);
        finalMentionedUserIds = validateMentionCorrespondence(
          mentionedUserIds,
          htmlMentions,
        );

        if (finalMentionedUserIds.length > 0) {
          const count = await this.prisma.user.count({
            where: { id: { in: finalMentionedUserIds } },
          });
          if (count !== finalMentionedUserIds.length) {
            throw new BadRequestException('Invalid mention target');
          }
        }
      } else {
        finalDescription = description;
        finalFormat = 'plain';
        finalMentionedUserIds = [];
      }

      const previouslyStoredMentions = new Set(existing.mentionedUserIds || []);
      newlyAddedMentions = finalMentionedUserIds.filter(
        (uid) => !previouslyStoredMentions.has(uid),
      );
    } else if (mentionedUserIds !== undefined) {
      if (mentionedUserIds.length === 0) {
        finalMentionedUserIds = [];
      } else {
        const htmlMentions = extractMentionsFromHtml(
          existing.description || '',
        );
        finalMentionedUserIds = validateMentionCorrespondence(
          mentionedUserIds,
          htmlMentions,
        );
        const previouslyStoredMentions = new Set(
          existing.mentionedUserIds || [],
        );
        newlyAddedMentions = finalMentionedUserIds.filter(
          (uid) => !previouslyStoredMentions.has(uid),
        );
      }
    }

    const data: Prisma.TaskUpdateInput = {
      ...rest,
      ...(description !== undefined && { description: finalDescription }),
      ...(descriptionFormat !== undefined || description !== undefined
        ? { descriptionFormat: finalFormat }
        : {}),
      ...(mentionedUserIds !== undefined || description !== undefined
        ? { mentionedUserIds: finalMentionedUserIds }
        : {}),
      ...(deadline !== undefined && {
        deadline: deadline ? new Date(deadline) : null,
      }),
      ...(attachment !== undefined && {
        attachment: (attachment as Prisma.InputJsonValue) ?? Prisma.JsonNull,
      }),
      ...(milestoneId !== undefined && {
        milestone: milestoneId
          ? { connect: { id: milestoneId } }
          : { disconnect: true },
      }),
      ...(departmentId !== undefined && {
        department: departmentId
          ? { connect: { id: departmentId } }
          : { disconnect: true },
      }),
      ...(parentId !== undefined && {
        parent: parentId ? { connect: { id: parentId } } : { disconnect: true },
      }),
      ...(assigneeIds !== undefined && {
        assignees: {
          deleteMany: {},
          create: assigneeIds.map((uid) => ({
            user: { connect: { id: uid } },
          })),
        },
      }),
    };

    const updated = await this.repository.update(id, {
      ...data,
      ...completionPatch(existing.status, rest.status),
    });

    // Which fields really changed, for the notification text.
    const changed: string[] = [];
    if (rest.title !== undefined && rest.title !== existing.title)
      changed.push('title');
    if (
      description !== undefined &&
      (finalDescription ?? null) !== (existing.description ?? null)
    )
      changed.push('description');
    if (rest.priority !== undefined && rest.priority !== existing.priority)
      changed.push('priority');
    if (rest.status !== undefined && rest.status !== existing.status)
      changed.push('status');
    if (
      deadline !== undefined &&
      isoOrNull(deadline) !== isoOrNull(existing.deadline)
    )
      changed.push('deadline');
    if (
      attachment !== undefined &&
      JSON.stringify(attachment ?? null) !==
        JSON.stringify(existing.attachment ?? null)
    )
      changed.push('attachment');
    if (
      milestoneId !== undefined &&
      (milestoneId || null) !== existing.milestoneId
    )
      changed.push('milestoneId');
    if (
      departmentId !== undefined &&
      (departmentId || null) !== existing.departmentId
    )
      changed.push('departmentId');
    if (parentId !== undefined && (parentId || null) !== existing.parentId)
      changed.push('parentId');
    const before = new Set(existing.assignees.map((a) => a.user.id));
    if (
      assigneeIds !== undefined &&
      (assigneeIds.length !== before.size ||
        assigneeIds.some((a) => !before.has(a)))
    ) {
      changed.push('assignees');
    }

    // Log assignee change separately for clarity
    if (assigneeIds !== undefined) {
      this.activityService.log('ASSIGN', 'tasks', userId, {
        id: updated.id,
        name: updated.title,
        assigneeIds,
      });

      // Notify new assignees
      const existingAssigneeIds = new Set(
        existing.assignees.map((a) => a.user.id),
      );
      const newlyAssignedIds = assigneeIds.filter(
        (uid) => !existingAssigneeIds.has(uid),
      );
      if (newlyAssignedIds.length > 0) {
        this.emailAssignees(updated, newlyAssignedIds, userId);
        this.notificationsService
          .notifyTaskAssigned({
            taskId: updated.id,
            taskTitle: this.label(updated),
            assignerId: userId,
            assigneeIds: newlyAssignedIds,
          })
          .catch((err) =>
            console.error('[TasksService] Notification error:', err),
          );
      }
    } else {
      this.activityService.log('UPDATE', 'tasks', userId, {
        id: updated.id,
        name: updated.title,
      });
    }

    // Tell everyone involved (including anyone just removed) what changed.
    // Newly added assignees already got an "assigned" notification.
    const currentAssigneeIds = updated.assignees.map((a) => a.user.id);
    if (changed.length > 0) {
      const newlyAssigned = new Set(
        currentAssigneeIds.filter((uid) => !before.has(uid)),
      );
      const statusOnlyChange = changed.length === 1 && changed[0] === 'status';
      this.involvedUserIds(updated, [...before])
        .then((ids) =>
          this.notificationsService.notifyTaskActivity({
            taskId: updated.id,
            taskCode: taskCode(updated.number),
            taskTitle: updated.title,
            actorId: userId,
            recipientIds: [...ids].filter((uid) => !newlyAssigned.has(uid)),
            type: statusOnlyChange
              ? NotificationType.TASK_STATUS_CHANGED
              : NotificationType.TASK_UPDATED,
            title: statusOnlyChange ? 'Task status changed' : 'Task updated',
            message: (actor, task) =>
              statusOnlyChange
                ? `${actor} moved ${task} to ${STATUS_LABELS[updated.status] ?? updated.status}`
                : `${actor} changed the ${listOf(changed.map((c) => FIELD_LABELS[c] ?? c))} of ${task}`,
            metadata: {
              event: 'TASK_UPDATED',
              changedFields: changed,
              statusFrom: existing.status,
              statusTo: updated.status,
            },
          }),
        )
        .catch((err) =>
          console.error('[TasksService] Notification error:', err),
        );
    }

    // Trigger mention notifications ONLY for newly added mention IDs
    if (newlyAddedMentions.length > 0 && userId) {
      this.notificationsService
        .notifyTaskMention({
          taskId: updated.id,
          taskTitle: this.label(updated),
          actorId: userId,
          commentId: null,
          mentionedUserIds: newlyAddedMentions,
          creatorId: existing.addedBy?.id,
          assigneeIds: currentAssigneeIds,
        })
        .catch((err) =>
          console.error('[TasksService] Mention notification error:', err),
        );
    }

    return this.formatTaskResponse(updated, actor);
  }

  // ---------------------------------------------------------------------------
  // Status change (dedicated — produces a targeted activity log)
  // ---------------------------------------------------------------------------

  async updateStatus(
    id: string,
    dto: UpdateTaskStatusDto,
    userId?: string,
    actor?: TaskActor,
  ) {
    const existing = await this.repository.findById(id);
    if (!existing) throw new NotFoundException('Task not found');
    this.assertAccess(existing, actor, 'canChangeStatus');
    if (existing.status === dto.status)
      return this.formatTaskResponse(existing, actor);

    const updated = await this.repository.update(id, {
      status: dto.status,
      ...completionPatch(existing.status, dto.status),
    });

    this.activityService.log('UPDATE', 'tasks', userId, {
      id: updated.id,
      name: updated.title,
      event: 'STATUS_CHANGE',
      statusFrom: existing.status,
      statusTo: dto.status,
    });

    const statusLabel = STATUS_LABELS[dto.status] ?? dto.status;
    this.involvedUserIds(updated)
      .then((ids) =>
        this.notificationsService.notifyTaskActivity({
          taskId: updated.id,
          taskCode: taskCode(updated.number),
          taskTitle: updated.title,
          actorId: userId,
          recipientIds: ids,
          type: NotificationType.TASK_STATUS_CHANGED,
          title:
            dto.status === 'DONE' ? 'Task completed' : 'Task status changed',
          message: (actor, task) =>
            dto.status === 'DONE'
              ? `${actor} marked ${task} as done`
              : `${actor} moved ${task} to ${statusLabel}`,
          metadata: {
            event: 'STATUS_CHANGE',
            statusFrom: existing.status,
            statusTo: dto.status,
          },
        }),
      )
      .catch((err) => console.error('[TasksService] Notification error:', err));

    return this.formatTaskResponse(updated, actor);
  }

  // ---------------------------------------------------------------------------
  // Delete
  // ---------------------------------------------------------------------------

  async remove(id: string, userId?: string, actor?: TaskActor) {
    const existing = await this.repository.findById(id);
    if (!existing) throw new NotFoundException('Task not found');
    this.assertAccess(existing, actor, 'canDelete');
    // Collect recipients before the comments are deleted with the task.
    const involved = await this.involvedUserIds(existing);

    this.activityService.log('DELETE', 'tasks', userId, {
      id: existing.id,
      name: existing.title,
    });

    this.notificationsService
      .notifyTaskActivity({
        taskId: existing.id,
        taskCode: taskCode(existing.number),
        taskTitle: existing.title,
        actorId: userId,
        recipientIds: involved,
        type: NotificationType.TASK_DELETED,
        title: 'Task deleted',
        message: (actor, task) => `${actor} deleted ${task}`,
        metadata: { event: 'TASK_DELETED' },
      })
      .catch((err) => console.error('[TasksService] Notification error:', err));

    return this.repository.delete(id);
  }

  // ---------------------------------------------------------------------------
  // Task Comments
  // ---------------------------------------------------------------------------

  async createComment(
    taskId: string,
    dto: CreateTaskCommentDto,
    userId: string,
  ) {
    const task = await this.repository.findById(taskId);
    if (!task) throw new NotFoundException('Task not found');

    // Reject empty visible content (e.g. <p><br></p>)
    if (!hasVisibleContent(dto.content)) {
      throw new BadRequestException('Comment content cannot be empty');
    }

    const sanitized = sanitizeRichContent(dto.content);
    if (!hasVisibleContent(sanitized)) {
      throw new BadRequestException('Comment content cannot be empty');
    }

    const htmlMentions = extractMentionsFromHtml(sanitized);
    const verifiedMentionIds = validateMentionCorrespondence(
      dto.mentionedUserIds,
      htmlMentions,
    );

    // Verify mentioned users exist in current account / DB
    if (verifiedMentionIds.length > 0) {
      const count = await this.prisma.user.count({
        where: { id: { in: verifiedMentionIds } },
      });
      if (count !== verifiedMentionIds.length) {
        throw new BadRequestException('Invalid mention target');
      }
    }

    const comment = await this.repository.createComment({
      content: sanitized,
      contentFormat: dto.contentFormat || 'html',
      mentions: htmlMentions as unknown as Prisma.InputJsonValue,
      mentionedUserIds: verifiedMentionIds,
      task: { connect: { id: taskId } },
      author: { connect: { id: userId } },
    });

    this.activityService.log('CREATE', 'task_comments', userId, {
      id: comment.id,
      name: `Comment on ${task.title}`,
      taskId,
    });

    // People mentioned get a "mentioned you" notification; everyone else
    // involved in the task gets a "new comment" one. Never the author.
    const mentioned = new Set(verifiedMentionIds);
    if (verifiedMentionIds.length > 0) {
      this.notificationsService
        .notifyTaskMention({
          taskId: task.id,
          taskTitle: this.label(task),
          actorId: userId,
          commentId: comment.id,
          mentionedUserIds: verifiedMentionIds,
          // Involved people are told about the comment below instead.
          creatorId: null,
          assigneeIds: [],
        })
        .catch((err) =>
          console.error(
            '[TasksService] Comment mention notification error:',
            err,
          ),
        );
    }
    this.involvedUserIds(task)
      .then((ids) =>
        this.notificationsService.notifyTaskActivity({
          taskId: task.id,
          taskCode: taskCode(task.number),
          taskTitle: task.title,
          actorId: userId,
          recipientIds: [...ids].filter((uid) => !mentioned.has(uid)),
          type: NotificationType.TASK_COMMENTED,
          title: 'New comment',
          message: (actor, label) => `${actor} commented on ${label}`,
          metadata: { event: 'TASK_COMMENT', commentId: comment.id },
        }),
      )
      .catch((err) =>
        console.error('[TasksService] Comment notification error:', err),
      );

    return {
      id: comment.id,
      taskId: comment.taskId,
      content: comment.content,
      contentFormat: comment.contentFormat,
      mentions: (comment.mentions as any) || [],
      author: {
        id: comment.author.id,
        name: comment.author.name,
        email: comment.author.email,
      },
      createdAt: comment.createdAt.toISOString(),
      updatedAt: comment.updatedAt.toISOString(),
    };
  }

  async findComments(taskId: string, query: QueryTaskCommentsDto) {
    const task = await this.repository.findById(taskId);
    if (!task) throw new NotFoundException('Task not found');

    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 10, 100);
    const skip = (page - 1) * limit;

    const { items, total } = await this.repository.findComments(
      taskId,
      skip,
      limit,
    );

    const formattedItems = items.map((c) => ({
      id: c.id,
      taskId: c.taskId,
      content: c.content,
      contentFormat: c.contentFormat,
      mentions: (c.mentions as any) || [],
      author: {
        id: c.author.id,
        name: c.author.name,
        email: c.author.email,
      },
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));

    const totalPages = total === 0 ? 1 : Math.ceil(total / limit);

    return {
      items: formattedItems,
      total,
      page,
      limit,
      totalPages,
    };
  }
}
