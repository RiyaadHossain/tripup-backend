import 'dotenv/config';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from 'generated/src/prisma/client';
import {
  SERVICE_CATEGORIES as serviceCategories,
  TRAVEL_SERVICES as travelServices,
} from '../src/modules/data-management/travel-services.data';

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env.DATABASE_URL,
  }),
});

async function upsertServiceCategories() {
  const categories = new Map<string, string>();

  for (const category of serviceCategories) {
    const data = await prisma.serviceCategory.upsert({
      where: {
        name: category.name,
      },
      update: {},
      create: category,
    });

    categories.set(data.name, data.id);
  }

  return categories;
}

async function seedTravelServices(categoryIds: Map<string, string>) {
  for (const service of travelServices) {
    const serviceCategoryId = categoryIds.get(service.category ?? '');

    if (!serviceCategoryId) {
      throw new Error(`Missing service category for "${service.title}"`);
    }

    await prisma.travelService.upsert({
      where: {
        slug: service.slug,
      },
      update: {
        ...service,
        serviceCategory: {
          connect: {
            id: serviceCategoryId,
          },
        },
      },
      create: {
        ...service,
        serviceCategory: {
          connect: {
            id: serviceCategoryId,
          },
        },
      },
    });
  }
}

async function main() {
  const categoryIds = await upsertServiceCategories();
  await seedTravelServices(categoryIds);
}

main()
  .then(async () => {
    console.log('Travel service seed completed.');
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
