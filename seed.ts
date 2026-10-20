import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
const db = new PrismaClient();
try {
  await db.role.upsert({
    where: { name: 'user' },
    create: { name: 'user', description: 'Зарегистрированный пользователь' },
    update: {},
  });
  for (const [name, description] of [
    ['Обсуждение Minecraft', 'Всё о любимой игре: новости, обновления и ваши истории.'],
    ['Выживание', 'Первый дом, фермы ресурсов и приключения в обычном мире.'],
    ['Строительство', 'Делимся постройками, идеями и секретами архитектуры.'],
    ['Редстоун и механизмы', 'Автоматизация, схемы и инженерные открытия.'],
    ['Моды и ресурспаки', 'Новые возможности и другой взгляд на знакомый мир.'],
    ['Помощь игрокам', 'Задайте вопрос — сообщество поможет разобраться.'],
  ]) {
    await db.category.upsert({ where: { name }, create: { name, description }, update: {} });
  }
  for (const [name, color] of [
    ['Вопрос', '#42755a'],
    ['Гайд', '#547cb0'],
    ['Обсуждение', '#8765a0'],
    ['Постройка', '#b57d38'],
    ['Решено', '#43785a'],
  ])
    await db.tag.upsert({ where: { name }, create: { name, color }, update: {} });
  console.log('Категории и теги созданы. Демонстрационных аккаунтов и паролей нет.');
} finally {
  await db.$disconnect();
}
