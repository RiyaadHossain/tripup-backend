import { Injectable } from '@nestjs/common';
import { Prisma } from 'generated/src/prisma/client';
import { PrismaService } from 'src/database/prisma/prisma.service';
import { WEBSITE_CONTENT } from './website-content.data';
import { SERVICE_CATEGORIES, TRAVEL_SERVICES } from './travel-services.data';
import { WEBSITE_DATASETS, WebsiteDataset } from './website-content.types';

export interface DatasetResult {
  created: string[];
  skipped: string[];
}

export type WebsiteSeedResult = Partial<
  Record<WebsiteDataset, DatasetResult>
> & {
  imageBaseUrl: string;
};

const json = (v: unknown) =>
  v === null || v === undefined ? Prisma.DbNull : (v as Prisma.InputJsonValue);

/**
 * Creates the website's built-in content (the same content the public site
 * shows when the API has none) as real records the admin can edit.
 *
 * Non-destructive: an item whose slug (or, for team members, name) already
 * exists is skipped, so seeding never overwrites edits.
 */
@Injectable()
export class WebsiteContentSeeder {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Seed images ship with the website in /public/seed. WEBSITE_URL makes the
   * stored URLs absolute so they also load in the admin panel.
   */
  private imageBase() {
    const site = (process.env.WEBSITE_URL ?? '').replace(/\/$/, '');
    return `${site}/seed/`;
  }

  private image(value: string | null) {
    if (!value) return null;
    return value.startsWith('asset:')
      ? this.imageBase() + value.slice(6)
      : value;
  }

  async seed(
    actorId: string,
    datasets: WebsiteDataset[] = [...WEBSITE_DATASETS],
  ) {
    const result: WebsiteSeedResult = { imageBaseUrl: this.imageBase() };
    // Services first: travel insights link to them.
    if (datasets.includes('services'))
      result.services = await this.services(actorId);
    if (datasets.includes('designs')) result.designs = await this.designs();
    if (datasets.includes('caseStudies'))
      result.caseStudies = await this.caseStudies(actorId);
    if (datasets.includes('playbooks'))
      result.playbooks = await this.playbooks(actorId);
    if (datasets.includes('travelInsights'))
      result.travelInsights = await this.travelInsights(actorId);
    if (datasets.includes('teamMembers'))
      result.teamMembers = await this.teamMembers(actorId);
    return result;
  }

  private async services(actorId: string): Promise<DatasetResult> {
    const out: DatasetResult = { created: [], skipped: [] };
    const categoryIds = new Map<string, string>();
    for (const c of SERVICE_CATEGORIES) {
      const row = await this.prisma.serviceCategory.upsert({
        where: { name: c.name },
        update: {},
        create: { name: c.name, addedById: actorId },
      });
      categoryIds.set(row.name, row.id);
    }
    for (const s of TRAVEL_SERVICES) {
      const exists = await this.prisma.travelService.findUnique({
        where: { slug: s.slug },
        select: { id: true },
      });
      if (exists) {
        out.skipped.push(s.title);
        continue;
      }
      const categoryId = s.category ? categoryIds.get(s.category) : undefined;
      await this.prisma.travelService.create({
        data: {
          ...s,
          addedBy: { connect: { id: actorId } },
          ...(categoryId && {
            serviceCategory: { connect: { id: categoryId } },
          }),
        },
      });
      out.created.push(s.title);
    }
    return out;
  }

  private async designs(): Promise<DatasetResult> {
    const out: DatasetResult = { created: [], skipped: [] };
    for (const d of WEBSITE_CONTENT.designs) {
      const exists = await this.prisma.design.findUnique({
        where: { slug: d.slug },
        select: { id: true },
      });
      if (exists) {
        out.skipped.push(d.title);
        continue;
      }
      await this.prisma.design.create({
        data: {
          title: d.title,
          slug: d.slug,
          clientName: d.clientName,
          deliveryDate: d.deliveryDate ? new Date(d.deliveryDate) : null,
          images: d.images
            .map((i) => ({ ...i, url: this.image(i.url) }))
            .filter((i) => i.url),
          isPublished: true,
        },
      });
      out.created.push(d.title);
    }
    return out;
  }

  private async caseStudies(actorId: string): Promise<DatasetResult> {
    const out: DatasetResult = { created: [], skipped: [] };
    for (const c of WEBSITE_CONTENT.caseStudies) {
      if (
        await this.prisma.caseStudy.findUnique({
          where: { slug: c.slug },
          select: { id: true },
        })
      ) {
        out.skipped.push(c.title);
        continue;
      }
      const category =
        (await this.prisma.caseStudyCategory.findFirst({
          where: { name: c.category },
        })) ??
        (await this.prisma.caseStudyCategory.create({
          data: { name: c.category, addedById: actorId },
        }));
      await this.prisma.caseStudy.create({
        data: {
          title: c.title,
          excerpt: c.excerpt,
          readingTime: c.readingTime,
          ctaLabel: c.ctaLabel,
          isFeatured: c.isFeatured,
          isPublished: true,
          slug: c.slug,
          industryTag: c.industryTag,
          coverImage: this.image(c.coverImage),
          metrics: json(c.metrics),
          snapshot: json(c.snapshot),
          challenge: json(c.challenge),
          approachSteps: c.approachSteps ?? [],
          deliverables: c.deliverables,
          transformation: json(c.transformation),
          results: json(c.results),
          keyTakeaways: c.keyTakeaways,
          testimonial: json(c.testimonial),
          categoryId: category.id,
          addedById: actorId,
        },
      });
      out.created.push(c.title);
    }
    return out;
  }

  private async playbooks(actorId: string): Promise<DatasetResult> {
    const out: DatasetResult = { created: [], skipped: [] };
    for (const p of WEBSITE_CONTENT.playbooks) {
      if (
        await this.prisma.playbook.findUnique({
          where: { slug: p.slug },
          select: { id: true },
        })
      ) {
        out.skipped.push(p.title);
        continue;
      }
      const category = await this.prisma.playbookCategory.upsert({
        where: { name: p.category },
        update: {},
        create: { name: p.category, addedById: actorId },
      });
      const type = await this.prisma.playbookType.upsert({
        where: { name: p.type },
        update: {},
        create: { name: p.type, addedById: actorId },
      });
      await this.prisma.playbook.create({
        data: {
          title: p.title,
          excerpt: p.excerpt,
          readingTime: p.readingTime,
          author: p.author,
          bestFor: p.bestFor,
          ctaLabel: p.ctaLabel,
          isFeatured: p.isFeatured,
          isPublished: true,
          slug: p.slug,
          keyTakeaways: p.keyTakeaways,
          whoIsItFor: p.whoIsItFor,
          outcomes: p.outcomes,
          frameworkSteps: json(p.frameworkSteps),
          samplePreviews: json(p.samplePreviews),
          relatedServices: json(p.relatedServices),
          categoryId: category.id,
          typeId: type.id,
          addedById: actorId,
        },
      });
      out.created.push(p.title);
    }
    return out;
  }

  private async travelInsights(actorId: string): Promise<DatasetResult> {
    const out: DatasetResult = { created: [], skipped: [] };
    for (const t of WEBSITE_CONTENT.travelInsights) {
      if (
        await this.prisma.travelInsight.findUnique({
          where: { slug: t.slug },
          select: { id: true },
        })
      ) {
        out.skipped.push(t.title);
        continue;
      }
      const category =
        (await this.prisma.travelInsightCategory.findFirst({
          where: { name: t.category },
        })) ??
        (await this.prisma.travelInsightCategory.create({
          data: { name: t.category, addedById: actorId },
        }));
      // Link related services that exist; missing ones are simply left out.
      const services = await this.prisma.travelService.findMany({
        where: { slug: { in: t.relatedServiceSlugs } },
        select: { id: true },
      });
      await this.prisma.travelInsight.create({
        data: {
          title: t.title,
          slug: t.slug,
          description: t.description,
          timeReadMin: t.timeReadMin,
          author: t.author,
          coverImgUrl: this.image(t.coverImgUrl) ?? '',
          content: t.content,
          insights: t.insights,
          takeAway: t.takeAway,
          tags: t.tags,
          isFeatured: t.isFeatured,
          isPublished: true,
          categoryId: category.id,
          addedById: actorId,
          relatedServices: { connect: services },
        },
      });
      out.created.push(t.title);
    }
    return out;
  }

  private async teamMembers(actorId: string): Promise<DatasetResult> {
    const out: DatasetResult = { created: [], skipped: [] };
    for (const m of WEBSITE_CONTENT.teamMembers) {
      const exists = await this.prisma.teamMember.findFirst({
        where: { name: { equals: m.name, mode: 'insensitive' } },
        select: { id: true },
      });
      if (exists) {
        out.skipped.push(m.name);
        continue;
      }
      await this.prisma.teamMember.create({
        data: {
          name: m.name,
          designation: m.designation,
          bio: m.bio,
          profileImg: this.image(m.profileImg),
          displayOrder: m.displayOrder,
          isPublished: true,
          addedById: actorId,
        },
      });
      out.created.push(m.name);
    }
    return out;
  }
}
